import {
  app,
  dialog,
  globalShortcut,
  Menu,
  nativeImage,
  nativeTheme,
  screen,
  Tray,
  type MenuItemConstructorOptions,
} from 'electron';
import { join } from 'node:path';
import { createPet } from './pet';
import { createChat } from './chat';
import { readSettings, saveSettings, shortcuts, sides, themes, type Settings } from './settings';
import { sizes, type Size } from './layout';
import { HOME } from './policy';

app.enableSandbox();
app.commandLine.appendSwitch('disable-logging');
let tray: Tray;
async function start() {
  if (process.platform === 'darwin') {
    app.setActivationPolicy('regular');
    // npm start uses Electron's own app bundle, so set the running icon too.
    app.dock?.setIcon(join(__dirname, 'app-icon.png'));
  }
  const prefs = readSettings();
  nativeTheme.themeSource = prefs.theme;
  const save = () => {
    try {
      saveSettings(prefs);
    } catch {
      dialog.showErrorBox('DotsFloat', '設定を保存できませんでした。');
    }
  };
  let trayMenu: Menu | undefined;
  const panel: Awaited<ReturnType<typeof createChat>> = await createChat(
    prefs,
    () => pet.win.getBounds(),
    save,
    (state, event, preview) => pet.updateActivity(state, event, !panel.win.isVisible(), preview),
    () => pet.clear(),
    (label, canPin) => {
      if (!trayMenu) return;
      tray.setToolTip(label);
      const register = trayMenu.getMenuItemById('pin');
      if (register) register.enabled = canPin;
    },
    () => pet.isShown(),
  );
  const pet = createPet(
    prefs,
    save,
    panel.toggle,
    () => {
      if (panel.win.isVisible()) panel.place();
    },
    menu,
  );
  function pointAtPet() {
    if (pet.win.isDestroyed() || panel.win.isDestroyed()) return;
    const chat = panel.win.getBounds(),
      mascot = pet.win.getBounds();
    const center = mascot.x + mascot.width / 2;
    pet.win.webContents.send(
      'attached',
      panel.win.isVisible() &&
        chat.y + chat.height === mascot.y &&
        center > chat.x + 26 &&
        center < chat.x + chat.width - 26,
    );
  }
  panel.win.on('show', pointAtPet);
  panel.win.on('hide', pointAtPet);
  panel.win.on('move', pointAtPet);
  panel.win.on('resize', pointAtPet);
  pet.win.on('move', pointAtPet);
  const icon = nativeImage.createFromPath(join(__dirname, 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('DotsFloat');
  const report = (message: string) => dialog.showErrorBox('DotsFloat', message);
  const loginSupported = process.platform === 'darwin' && app.isPackaged;
  function register(next: Settings['shortcut']) {
    if (next === prefs.shortcut && next && globalShortcut.isRegistered(next)) return;
    if (next && !globalShortcut.register(next, panel.toggle)) {
      report('このショートカットは使用できません。別の組み合わせを選んでください。');
      return;
    }
    if (prefs.shortcut) globalShortcut.unregister(prefs.shortcut);
    prefs.shortcut = next;
  }
  if (prefs.shortcut && !globalShortcut.register(prefs.shortcut, panel.toggle)) {
    prefs.shortcut = '';
    report('ショートカットを登録できません。メニューバーで別の組み合わせを選んでください。');
  }
  type Item = MenuItemConstructorOptions;
  function item(label: string, run: () => void, checked?: boolean): Item {
    return {
      label,
      type: checked === undefined ? 'normal' : 'checkbox',
      checked,
      click: () => {
        run();
        save();
        menu();
      },
    };
  }
  function menu() {
    const auto = loginSupported && app.getLoginItemSettings().openAtLogin;
    const entries: Item[] = [
      { label: 'DotsFloat', enabled: false },
      { label: 'チャットを開く／閉じる', click: panel.toggle },
      {
        id: 'pin',
        label: 'この会話を Park として登録…',
        enabled: panel.canPin(),
        click: () => void panel.pin(),
      },
      { label: '登録した会話を開く', click: panel.openSaved },
      { label: 'ChatGPT にログイン・Dots 一覧', click: () => panel.show(HOME) },
      { label: 'このアプリからログアウト…', click: () => void panel.clear() },
      { type: 'separator' },
      item(
        'キャラクターを表示',
        () => {
          pet.setVisible(!pet.isShown());
        },
        pet.isShown(),
      ),
      {
        label: 'キャラクターのサイズ',
        submenu: sides.map((side, i) =>
          item(
            ['小', '標準', '大'][i] + '  ' + side,
            () => {
              prefs.side = side;
              pet.update();
            },
            prefs.side === side,
          ),
        ),
      },
      {
        label: 'チャットのサイズ',
        submenu: (Object.keys(sizes) as Size[]).map((k) => {
          const size = sizes[k];
          return item(
            size.width + ' × ' + size.height,
            () => {
              prefs.size = { ...size };
              panel.place();
            },
            prefs.size.width === size.width && prefs.size.height === size.height,
          );
        }),
      },
      {
        label: 'テーマ',
        submenu: themes.map((theme, i) =>
          item(
            ['システム', 'ライト', 'ダーク'][i]!,
            () => {
              prefs.theme = theme;
              nativeTheme.themeSource = theme;
            },
            prefs.theme === theme,
          ),
        ),
      },
      item(
        'アニメーション',
        () => {
          prefs.motion = !prefs.motion;
          pet.update();
        },
        prefs.motion,
      ),
      item(
        '新着・タスク・エラーの通知',
        () => {
          prefs.notices = !prefs.notices;
          pet.clear();
          if (prefs.notices) panel.watchSaved();
        },
        prefs.notices,
      ),
      {
        ...item(
          '吹き出しに返信本文を表示',
          () => {
            prefs.previews = !prefs.previews;
            pet.clear();
          },
          prefs.previews,
        ),
        enabled: prefs.notices,
      },
      {
        ...item(
          'ログイン時に起動',
          () => {
            app.setLoginItemSettings({ openAtLogin: !auto });
          },
          auto,
        ),
        enabled: loginSupported,
      },
      {
        label: 'グローバルショートカット',
        submenu: shortcuts.map((key, i) =>
          item(
            ['⌘ ⇧ Space', '⌥ ⇧ D', '⌘ ⇧ J', 'オフ'][i]!,
            () => register(key),
            key === prefs.shortcut,
          ),
        ),
      },
      { type: 'separator' },
      { label: 'DotsFloat を終了', click: () => app.quit() },
    ];
    trayMenu = Menu.buildFromTemplate(entries);
    tray.setContextMenu(trayMenu);
    if (process.platform === 'darwin') {
      app.dock?.setMenu(
        Menu.buildFromTemplate([
          { label: 'チャットを開く', click: () => panel.show() },
          {
            label: pet.isShown() ? 'キャラクターを隠す' : 'キャラクターを表示',
            click: () => {
              pet.setVisible(!pet.isShown());
              save();
              menu();
            },
          },
        ]),
      );
    }
  }
  menu();
  pet.win.on('show', panel.watchSaved);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      {
        label: 'チャット',
        submenu: [
          { label: '閉じる', accelerator: 'CmdOrCtrl+W', click: panel.hide },
          { label: '登録先に戻る', accelerator: 'CmdOrCtrl+R', click: panel.openSaved },
        ],
      },
    ]),
  );
  panel.win.on('resized', menu);
  screen.on('display-metrics-changed', pet.update);
  screen.on('display-added', pet.update);
  screen.on('display-removed', pet.update);
  function reopen() {
    if (!pet.isShown()) {
      pet.setVisible(true);
      save();
      menu();
    } else panel.show();
  }
  app.on('activate', reopen);
  app.on('second-instance', reopen);
  app.on('before-quit', () => {
    panel.dispose();
    globalShortcut.unregisterAll();
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  void app
    .whenReady()
    .then(start)
    .catch(() => {
      dialog.showErrorBox(
        'DotsFloat',
        '起動できませんでした。依存関係とアプリの権限を確認してください。',
      );
      app.exit(1);
    });
