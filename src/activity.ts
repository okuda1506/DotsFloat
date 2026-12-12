import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
import { bookmark } from './policy';

export const activityLabels = {
  idle: '',
  thinking: '応答中',
  working: '作業中',
  approval: '確認待ち',
};
export const notices = {
  reply: 'Park から新着メッセージ',
  done: 'Park の作業が完了しました',
  approval: 'Park が確認を求めています',
  failed: '作業エラーを確認する',
  offline: '接続エラーを確認する',
};
export type Activity = keyof typeof activityLabels;
export type Notice = keyof typeof notices;
export type Update = (state: Activity, event?: Notice, preview?: string) => void;
const previewLimit = 4096;

// Tie each observer to one committed top-level document and one user-selected route.
// A late event from the previous document or SPA route must not drive the pet.
export function bindActivity(web: WebContents, update: Update, canPreview = () => false) {
  let page: string | undefined;
  let epoch = 0;
  let ready = false;
  let target: string | undefined;
  const css = readFileSync(join(__dirname, 'conversation.css'), 'utf8');
  let styleKey: string | undefined;
  function styleConversation(version: number) {
    if (styleKey && !web.isDestroyed() && !web.isCrashed()) {
      void web.removeInsertedCSS(styleKey).catch(() => {});
    }
    styleKey = undefined;
    if (!page) return;
    void web
      .insertCSS(css, { cssOrigin: 'user' })
      .then((key) => {
        if (web.isDestroyed()) return;
        if (version !== epoch) return web.removeInsertedCSS(key);
        styleKey = key;
      })
      .catch(() => {
        /* Navigation can dispose the previous frame. */
      });
  }
  function sync() {
    const next =
      ready && target && web.getURL() === target && bookmark(target) === target
        ? target
        : undefined;
    if (page === next) return;
    page = next;
    epoch++;
    styleConversation(epoch);
    update('idle');
    if (!web.isDestroyed() && !web.isCrashed()) web.send('dots:observe', page ? epoch : null);
  }
  web.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) {
      ready = false;
      sync();
    }
  });
  web.on('dom-ready', () => {
    ready = true;
    sync();
  });
  web.on('did-navigate-in-page', (_event, _url, main) => {
    if (main) sync();
  });
  web.on('render-process-gone', () => {
    ready = false;
    sync();
  });
  function current(e: IpcMainEvent | IpcMainInvokeEvent, version: unknown) {
    return (
      !!page &&
      version === epoch &&
      e.sender === web &&
      e.senderFrame === web.mainFrame &&
      web.getURL() === page &&
      e.senderFrame.url === page
    );
  }
  // The isolated observer asks before reading a new reply. Check again on delivery
  // in case the user reopened chat, muted previews or left the conversation.
  web.ipc.handle('dots:preview-limit', (e, version: unknown) =>
    current(e, version) && canPreview() ? previewLimit : 0,
  );
  web.ipc.on(
    'dots:activity',
    (e, version: unknown, state: unknown, notice: unknown, preview: unknown) => {
      if (!current(e, version)) return;
      if (typeof state !== 'string' || !Object.hasOwn(activityLabels, state)) return;
      if (
        notice !== undefined &&
        (typeof notice !== 'string' || notice === 'offline' || !Object.hasOwn(notices, notice))
      )
        return;
      const text =
        notice === 'reply' &&
        typeof preview === 'string' &&
        preview.length <= previewLimit &&
        canPreview()
          ? preview.trim()
          : undefined;
      update(state as Activity, notice as Notice | undefined, text || undefined);
    },
  );
  return (pinned?: string) => {
    target = pinned;
    sync();
  };
}
