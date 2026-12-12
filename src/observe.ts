// Isolated, sandboxed preload. No contextBridge, page scripts, or network access.
// Message IDs stay here. Only a new assistant reply can supply a plain-text preview.
import { ipcRenderer } from 'electron';
import type { Activity, Notice } from './activity';

const messages = '[data-message-author-role][data-message-id]';
const controls =
  '[role="status"],[role="alert"],[role="dialog"],[data-testid="task-status"],[data-testid="task-approval"]';
const stop =
  'button[data-testid="stop-button"],button[aria-label="Stop generating"],button[aria-label="生成を停止"],button[aria-label="応答を停止"]';
const tracked = [messages, controls, stop, 'main,[role="main"]'].join(',');
function containsIndicator(node: Node) {
  return node instanceof Element && (node.matches(tracked) || !!node.querySelector(tracked));
}

const ignored = 'nav,aside,[hidden],[aria-hidden="true"],[inert],pre,code,[contenteditable="true"]';

function visible(node: Element) {
  return (
    !node.closest(ignored) &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  );
}

function isGenerating(root: Element) {
  return Array.from(root.querySelectorAll(stop)).some(
    (button) => !button.closest('.markdown') && visible(button),
  );
}

// Read just the rendered answer. Do not copy control labels, hidden content,
// nested messages or attributes such as link targets into the desktop panel.
const excluded = [
  'nav,aside,button,form,input,textarea,select,svg,script,style,template,details:not([open])',
  '[hidden],[aria-hidden="true"],[inert],[contenteditable="true"],[role="button"],.sr-only',
  '[data-testid*="thinking"],[data-testid*="reasoning"]',
  controls,
].join(',');
const answerBody = '.markdown, [data-message-content]';
function replyText(message: Element, limit: number) {
  let text = '';
  const newline = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  function read(node: Node, inBody: boolean) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (inBody) text += (node.nodeValue ?? '').slice(0, limit + 1 - text.length);
      return;
    }
    if (
      !(node instanceof HTMLElement) ||
      node.matches(excluded) ||
      node.hasAttribute('data-message-author-role')
    )
      return;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility !== 'visible' || style.opacity === '0') return;
    const include = inBody || node.matches(answerBody);
    const line =
      include &&
      (node.tagName === 'BR' ||
        ['block', 'list-item', 'table-row', 'flex', 'grid'].includes(style.display));
    if (line) newline();
    for (const child of node.childNodes) {
      if (text.length > limit) break;
      read(child, include);
    }
    if (line) newline();
  }
  const plain = message.matches(answerBody) || !message.querySelector(answerBody);
  for (const node of message.childNodes) {
    if (text.length > limit) break;
    read(node, plain);
  }
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text.length > limit
    ? text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
    : text;
}

function taskSignal(node: Element) {
  const task = node.getAttribute('data-testid');
  if (task === 'task-approval') return 'approval';
  if (task === 'task-status') {
    switch (node.getAttribute('data-status')) {
      case 'working':
      case 'in_progress':
      case 'running':
        return 'working';
      case 'awaiting_approval':
      case 'requires_confirmation':
        return 'approval';
      case 'completed':
      case 'succeeded':
        return 'done';
      case 'failed':
        return 'failed';
    }
  }
  switch (node.getAttribute('aria-label')?.trim().toLowerCase()) {
    case 'task in progress':
    case 'working':
    case '作業中':
    case 'タスクを実行中':
      return 'working';
    case 'approval required':
    case 'confirmation required':
    case '承認が必要です':
    case '確認が必要です':
      return 'approval';
    case 'task completed':
    case '作業が完了しました':
    case 'タスクが完了しました':
      return 'done';
    case 'task failed':
    case 'タスクに失敗しました':
      return 'failed';
  }
}

function observe(epoch: number) {
  const page = location.href;
  const seen = new Set<string>();
  let tail: string | undefined;
  let state: Activity = 'idle';
  let previous = new Set<ReturnType<typeof taskSignal>>();
  let initial = true;
  let candidate: Element | undefined;
  let settle: number | undefined;
  let revision = 0;
  const changes = new MutationObserver(queueReply);

  function follow(node?: Element) {
    if (node === candidate) return;
    changes.disconnect();
    candidate = node;
    if (node)
      changes.observe(node, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'aria-busy', 'hidden', 'aria-hidden'],
      });
    queueReply();
  }
  function queueReply() {
    const version = ++revision;
    window.clearTimeout(settle);
    if (candidate) settle = window.setTimeout(() => void deliver(version), 450);
  }
  async function deliver(version: number) {
    settle = undefined;
    const node = candidate;
    if (!node || version !== revision || location.href !== page) return;
    const root = node.closest('main,[role="main"]');
    if (
      !root ||
      root.matches('[aria-busy="true"]') ||
      node.matches('[aria-busy="true"], .result-streaming') ||
      node.querySelector('.result-streaming') ||
      isGenerating(root)
    )
      return;
    const limit: number = await ipcRenderer.invoke('dots:preview-limit', epoch).catch(() => 0);
    if (
      version !== revision ||
      location.href !== page ||
      !node.isConnected ||
      !visible(node) ||
      node.getAttribute('data-message-id') !== tail ||
      node.getAttribute('data-message-author-role') !== 'assistant' ||
      Array.from(root.querySelectorAll(messages)).filter(visible).at(-1) !== node
    )
      return;
    const preview = limit ? replyText(node, limit) : undefined;
    // An empty placeholder can precede the first token by several seconds.
    if (limit && !preview && !node.querySelector('img,video,audio')) return;
    follow();
    ipcRenderer.send('dots:activity', epoch, state, 'reply', preview || undefined);
  }

  function scan() {
    if (location.href !== page) return;
    const root = document.querySelector('main,[role="main"]');
    const signals = new Set<ReturnType<typeof taskSignal>>();
    let generating = false;
    if (root) {
      generating = isGenerating(root);
      const items = Array.from(root.querySelectorAll(messages)).filter(visible);
      const last = items.at(-1);
      const id = last?.getAttribute('data-message-id') || undefined;
      // Follow only a new tail or its replacement while it streams. History
      // hydration, paging backward and already delivered IDs are silent.
      const appended =
        id &&
        !seen.has(id) &&
        tail &&
        items.some((item) => item.getAttribute('data-message-id') === tail) &&
        (!root.matches('[aria-busy="true"]') || generating || state === 'thinking');
      if (
        id &&
        last?.getAttribute('data-message-author-role') === 'assistant' &&
        (appended || (candidate && (id === tail || candidate === last)))
      ) {
        if (last !== candidate) follow(last);
        else if (settle === undefined && !generating) queueReply();
      } else follow();
      for (const item of items) seen.add(item.getAttribute('data-message-id')!);
      tail = id;
      for (const node of document.querySelectorAll(controls)) {
        if (node.closest('.markdown') || !visible(node)) continue;
        const parent = node.closest(messages);
        if (parent && parent !== last) continue;
        if (!root.contains(node) && !node.matches('[role="dialog"],[role="alert"]')) continue;
        signals.add(taskSignal(node));
      }
    } else {
      tail = undefined;
      follow();
    }

    const next: Activity = signals.has('approval')
      ? 'approval'
      : signals.has('working')
        ? 'working'
        : generating
          ? 'thinking'
          : 'idle';
    let event: Notice | undefined;
    if (!initial) {
      // Do not announce completed tasks that appear during history hydration.
      const finished =
        (state === 'working' || state === 'approval') && next !== 'working' && next !== 'approval';
      if (next === 'approval' && state !== 'approval') event = 'approval';
      else if (finished && signals.has('failed') && !previous.has('failed')) event = 'failed';
      else if (finished && signals.has('done') && !previous.has('done')) event = 'done';
    }
    if (event || state !== next) ipcRenderer.send('dots:activity', epoch, next, event);
    initial = false;
    state = next;
    previous = signals;
  }
  // Only the pending reply observes text mutations. The global observer
  // coalesces structural changes without polling the conversation.
  let scheduled: number | undefined;
  const observer = new MutationObserver((records) => {
    if (scheduled !== undefined) return;
    if (
      !records.some(
        (r) =>
          r.type === 'attributes' || [...r.addedNodes, ...r.removedNodes].some(containsIndicator),
      )
    )
      return;
    scheduled = window.setTimeout(() => {
      scheduled = undefined;
      scan();
    }, 100);
  });
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'aria-label',
      'aria-hidden',
      'aria-busy',
      'hidden',
      'role',
      'data-testid',
      'data-status',
      'data-message-id',
      'data-message-author-role',
    ],
  });
  scan();
  return () => {
    observer.disconnect();
    follow();
    window.clearTimeout(scheduled);
  };
}

if (process.isMainFrame && location.origin === 'https://chatgpt.com') {
  let stopWatching: (() => void) | undefined;
  ipcRenderer.on('dots:observe', (_, epoch: number | null) => {
    stopWatching?.();
    stopWatching =
      epoch !== null && location.pathname.startsWith('/dots/') ? observe(epoch) : undefined;
  });
}
