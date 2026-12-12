// Isolated, sandboxed preload. No contextBridge, page scripts, or network access.
// Only finite event names leave this renderer. IDs are local deduplication keys.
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

const ignored =
  'nav,aside,[hidden],[aria-hidden="true"],[inert],pre,code,.markdown,[contenteditable="true"]';

function visible(node: Element) {
  return (
    !node.closest(ignored) &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  );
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

  function scan() {
    if (location.href !== page) return;
    const root = document.querySelector('main,[role="main"]');
    const signals = new Set<ReturnType<typeof taskSignal>>();
    let reply = false;
    let generating = false;
    if (root) {
      generating = Array.from(root.querySelectorAll(stop)).some(visible);
      const items = Array.from(root.querySelectorAll(messages)).filter(visible);
      const last = items.at(-1);
      const id = last?.getAttribute('data-message-id') || undefined;
      // Require the previous tail to remain in the conversation. Initial hydration,
      // paging backward, history replacement and streaming re-renders are silent.
      if (
        id &&
        last &&
        last.getAttribute('data-message-author-role') === 'assistant' &&
        !seen.has(id) &&
        tail &&
        items.some((item) => item.getAttribute('data-message-id') === tail) &&
        !root.matches('[aria-busy="true"]')
      )
        reply = true;
      for (const item of items) seen.add(item.getAttribute('data-message-id')!);
      tail = id;
      for (const node of document.querySelectorAll(controls)) {
        if (!visible(node)) continue;
        const parent = node.closest(messages);
        if (parent && parent !== last) continue;
        if (!root.contains(node) && !node.matches('[role="dialog"],[role="alert"]')) continue;
        signals.add(taskSignal(node));
      }
    } else tail = undefined;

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
      else if (reply) event = 'reply';
    }
    if (event || state !== next) ipcRenderer.send('dots:activity', epoch, next, event);
    initial = false;
    state = next;
    previous = signals;
  }
  // Coalesce structural changes. Text streaming alone never triggers a scan.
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
