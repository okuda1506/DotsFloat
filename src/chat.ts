import { activityLabels, bindActivity, type Activity, type Update } from './activity';
import { Menu, dialog, screen, type WebContentsView } from 'electron';
import { chatBounds, fit } from './layout';
import { forgetBookmark, readBookmark, saveBookmark, type Settings } from './settings';
import { HOME, bookmark, allowedPage, openPage } from './policy';
import { createChatView, createProfile } from './web';
import { panel } from './windows';

const headerHeight = 66;

export async function createChat(
  prefs: Settings,
  anchor: () => Electron.Rectangle,
  save: () => void,
  update: Update,
  clearNotice: () => void,
) {
  const profile = createProfile();
  let pinned: string | undefined;
  let view: WebContentsView | undefined;
  let busy = false;
  let quitting = false;
  let error = '';
  let httpError = 0;
  let blocked = false;
  let pending = false;
  let activity: Activity = 'idle';
  let watch: ReturnType<typeof bindActivity> | undefined;
  function reset() {
    watch?.();
    activity = 'idle';
    update('idle');
    clearNotice();
  }

  const win = panel(
    'chat',
    {
      ...prefs.size,
      minWidth: 320,
      minHeight: 360,
      resizable: true,
      hasShadow: true,
      roundedCorners: true,
      title: 'DotsFloat',
    },
    (action) => {
      switch (action) {
        case 'close':
          hide();
          break;
        case 'menu':
          conversationMenu().popup({ window: win, x: 14, y: headerHeight - 4 });
          break;
        case 'return':
          navigate(pinned ?? HOME);
          break;
      }
    },
  );

  try {
    pinned = await readBookmark();
  } catch {
    dialog.showErrorBox(
      'DotsFloat',
      '保存した会話の場所を復号できません。Park を開いて再登録してください。',
    );
  }
  function conversationMenu() {
    const current = bookmark(view?.webContents.getURL() ?? '');
    return Menu.buildFromTemplate([
      { label: 'Dots 一覧', click: () => navigate(HOME) },
      {
        label: 'Park に戻る',
        enabled: !!pinned && current !== pinned,
        click: () => {
          if (pinned) navigate(pinned);
        },
      },
      { type: 'separator' },
      {
        label: 'この会話を Park として登録…',
        enabled: !!current && current !== pinned && !pending && !error && !httpError && !busy,
        click: () => void pin(),
      },
    ]);
  }
  function status() {
    if (win.isDestroyed()) return;
    const url = view?.webContents.getURL() ?? '';
    const current = bookmark(url);
    const match = !!pinned && current === pinned && !error && !httpError && !pending;
    const domain = allowedPage(url) ? new URL(url).hostname : '';
    const label = error
      ? '接続エラー'
      : blocked
        ? '外部への移動をブロック'
        : pending
          ? '読み込み中…'
          : httpError
            ? domain + ' · HTTP ' + httpError
            : match && activity !== 'idle'
              ? activityLabels[activity] + ' · ' + domain
              : domain;
    win.webContents.send('status', {
      match,
      label,
      error,
      state:
        error || httpError
          ? 'error'
          : match && !blocked && activity === 'idle'
            ? 'loaded'
            : 'neutral',
    });
  }
  function layout() {
    if (!view) return;
    const { width, height } = win.getContentBounds();
    view.setBounds({ x: 0, y: headerHeight, width, height: Math.max(1, height - headerHeight) });
    view.setVisible(!error);
  }
  function fail(text: string) {
    pending = false;
    error = text;
    status();
    layout();
    reset();
    update('idle', 'offline');
  }
  function attach() {
    const next = createChatView(profile, () => {
      blocked = true;
      pending = false;
      status();
    });
    view = next;
    win.contentView.addChildView(next);
    const web = next.webContents;
    watch = bindActivity(web, (next, notice) => {
      activity = next;
      update(next, notice);
      status();
    });
    web.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && key.key === 'Escape' && !key.isComposing) {
        event.preventDefault();
        hide();
      }
    });
    web.on('did-start-navigation', (event) => {
      if (!event.isMainFrame || event.isSameDocument) return;
      reset();
      blocked = false;
      pending = true;
      status();
    });
    web.on('did-navigate', (_event, _url, code) => {
      // The server may return an interactive verification page even with HTTP 403.
      httpError = code >= 400 ? code : 0;
      if (httpError) update('idle', 'offline');
      else watch?.(pinned);
      error = '';
      pending = false;
      status();
      layout();
    });
    web.on('did-navigate-in-page', (_event, _url, main) => {
      if (!main) return;
      if (!pinned || web.getURL() !== pinned) clearNotice();
      status();
    });
    web.on('did-fail-load', (_event, code, _reason, _url, main) => {
      if (main && code !== -3)
        fail('ChatGPT に接続できません。ネットワークとログイン方法をご確認ください。');
    });
    web.on('render-process-gone', () =>
      fail('ページの表示が停止しました。再読み込みしてください。'),
    );
    layout();
    return web;
  }
  function navigate(target: string) {
    if (busy) return;
    if (view?.webContents.isCrashed()) detach();
    const web = view?.webContents ?? attach();
    blocked = false;
    pending = true;
    status();
    void openPage(web, target).catch((e: unknown) => {
      if (web !== view?.webContents || (e as { code?: string }).code === 'ERR_ABORTED') return;
      if (!error) fail('ChatGPT の読み込みに失敗しました。');
    });
  }
  function detach() {
    if (!view) return;
    reset();
    watch = undefined;
    const prior = view;
    view = undefined;
    win.contentView.removeChildView(prior);
    prior.webContents.close();
  }
  async function pin() {
    if (busy || !view || error || httpError || pending) return;
    const page = bookmark(view.webContents.getURL());
    if (!page) return;
    busy = true;
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['キャンセル', '登録'],
        defaultId: 1,
        cancelId: 0,
        message: 'このページを Park として登録しますか？',
        detail:
          '公式画面で Park の名前と過去の会話を確認してください。会話の場所だけを暗号化してこの Mac に保存します。',
      });
      if (response !== 1 || page !== bookmark(view.webContents.getURL())) return;
      await saveBookmark(page);
      pinned = page;
      watch?.(pinned);
      status();
    } catch {
      dialog.showErrorBox(
        'DotsFloat',
        '会話の場所を暗号化して保存できませんでした。キーチェーンの状態を確認してください。',
      );
    } finally {
      busy = false;
    }
  }
  async function clear() {
    if (busy) return;
    busy = true;
    try {
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        message: 'このアプリのログイン情報と登録先を消去しますか？',
        detail:
          'ChatGPT の会話は削除しません。サーバー側でログアウトするには、先に公式画面でログアウトしてください。',
        buttons: ['キャンセル', '消去'],
        cancelId: 0,
      });
      if (response !== 1) return;
      hide();
      detach();
      pinned = undefined;
      error = '';
      httpError = 0;
      await Promise.all([
        profile.clearData(),
        profile.clearAuthCache(),
        profile.closeAllConnections(),
      ]);
      forgetBookmark();
    } catch {
      dialog.showErrorBox('DotsFloat', 'データの消去が完了しませんでした。再試行してください。');
    } finally {
      busy = false;
    }
  }
  function place() {
    const pet = anchor();
    win.setBounds(chatBounds(screen.getDisplayMatching(pet).workArea, pet, prefs.size));
    layout();
  }
  function show(target?: string) {
    if (busy) return;
    clearNotice();
    if (!win.isVisible()) place();
    win.show();
    win.focus();
    if (target || !view) navigate(target ?? pinned ?? HOME);
    if (!error) view?.webContents.focus();
    status();
  }
  function hide() {
    win.hide();
  }
  win.on('resize', layout);
  win.on('resized', () => {
    const rect = win.getBounds();
    const { width, height } = rect;
    prefs.size = { width, height };
    win.setBounds(fit(screen.getDisplayMatching(rect).workArea, rect));
    save();
  });
  win.webContents.on('did-finish-load', status);
  win.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      hide();
    }
  });
  return {
    win,
    conversationMenu,
    show,
    hide,
    place,
    clear,
    toggle: () => (win.isVisible() ? hide() : show()),
    openSaved: () => show(pinned ?? HOME),
    dispose: () => {
      quitting = true;
      detach();
    },
  };
}
