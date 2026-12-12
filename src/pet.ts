import { notices, type Notice, type Activity } from './activity';
import { Menu, screen, type BrowserWindow, type Point } from 'electron';
import { beside, chatBounds, fit, initial } from './layout';
import type { Settings } from './settings';
import { panel } from './windows';

export function createPet(
  prefs: Settings,
  save: () => void,
  toggle: () => void,
  moved: () => void,
  onDismiss?: () => void,
) {
  // A menu dismissal is temporary and does not change the launch preference.
  let dismissed = false;
  const isShown = () => prefs.visible && !dismissed;
  let drag: { start: Point; origin: Point; active: boolean } | undefined;
  let activity: Activity = 'idle';
  let notice: BrowserWindow | undefined;
  let timeout: NodeJS.Timeout | undefined;
  let reactionTimer: NodeJS.Timeout | undefined;

  function bounds() {
    const area = prefs.position
      ? screen.getDisplayMatching({ ...prefs.position, width: prefs.side, height: prefs.side })
          .workArea
      : screen.getPrimaryDisplay().workArea;
    return initial(area, prefs.side, prefs.position);
  }
  const win = panel(
    'pet',
    {
      ...bounds(),
      transparent: true,
      hasShadow: false,
      resizable: false,
      focusable: false,
      acceptFirstMouse: true,
      roundedCorners: false,
    },
    (action) => {
      switch (action) {
        case 'pet-menu':
          if (!drag && isShown()) contextMenu.popup({ window: win });
          break;
        case 'enter':
          win.setIgnoreMouseEvents(false);
          break;
        case 'leave':
          if (!drag) passThrough();
          break;
        case 'down': {
          const { x, y } = win.getBounds();
          drag = { start: screen.getCursorScreenPoint(), origin: { x, y }, active: false };
          clear();
          break;
        }
        case 'move': {
          if (!drag) return;
          const cursor = screen.getCursorScreenPoint();
          const dx = cursor.x - drag.start.x,
            dy = cursor.y - drag.start.y;
          if (!drag.active && Math.hypot(dx, dy) < 4) return;
          if (!drag.active) win.webContents.send('drag', true);
          drag.active = true;
          const target = fit(screen.getDisplayNearestPoint(cursor).workArea, {
            ...win.getBounds(),
            x: drag.origin.x + dx,
            y: drag.origin.y + dy,
          });
          win.setPosition(target.x, target.y);
          break;
        }
        case 'cancel':
        case 'up': {
          if (!drag) return;
          if (drag.active) {
            const { x, y } = win.getBounds();
            prefs.position = { x, y };
            save();
            moved();
          } else if (action === 'up') toggle();
          drag = undefined;
          win.webContents.send('drag', false);
          break;
        }
      }
    },
  );
  const contextMenu = Menu.buildFromTemplate([
    {
      label: '非表示にする',
      click: () => {
        if (!isShown() || win.isDestroyed()) return;
        dismissed = true;
        clear();
        passThrough();
        win.hide();
        onDismiss?.();
      },
    },
  ]);
  function passThrough() {
    win.setIgnoreMouseEvents(true, { forward: true });
  }
  function clear() {
    clearTimeout(timeout);
    clearTimeout(reactionTimer);
    notice?.destroy();
    notice = undefined;
    if (!win.isDestroyed()) {
      win.webContents.send('reaction', '');
      win.webContents.send('badge', false);
    }
  }
  function updateActivity(
    state: Activity,
    event?: Notice,
    bubbleWhenHidden = true,
    preview?: string,
  ) {
    if (win.isDestroyed()) return;
    activity = state;
    win.webContents.send('activity', activity);
    if (!isShown() || !event) return;
    clear();
    win.webContents.send('reaction', event);
    reactionTimer = setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.send('reaction', '');
    }, 1250);
    if (!bubbleWhenHidden || !prefs.notices) return;
    const text = event === 'reply' && prefs.previews ? preview : undefined;
    const lifetime = text ? 15000 : 7000;
    if (!text && (event === 'reply' || event === 'done')) win.webContents.send('badge', true);
    const expire = () => {
      clearTimeout(timeout);
      timeout = setTimeout(clear, lifetime);
    };
    const pet = win.getBounds();
    const area = screen.getDisplayMatching(pet).workArea;
    const rect = text
      ? chatBounds(area, pet, { width: 336, height: 218 })
      : beside(area, pet, { width: 238, height: 46 });
    const bubble = panel(
      'notice',
      {
        ...rect,
        resizable: false,
        focusable: false,
        acceptFirstMouse: true,
        transparent: !!text,
        roundedCorners: !text,
        hasShadow: !text,
      },
      (action) => {
        if (bubble !== notice) return;
        if (action === 'show') {
          clear();
          toggle();
        } else if (action === 'enter') clearTimeout(timeout);
        else if (action === 'leave') expire();
      },
    );
    notice = bubble;
    // Also release an invisible window if loading or measuring fails.
    expire();
    if (text) {
      // Measure with the local renderer's font before showing the transparent panel.
      bubble.webContents.ipc.once('notice-size', (e, width: unknown, height: unknown) => {
        if (
          notice !== bubble ||
          e.senderFrame !== bubble.webContents.mainFrame ||
          typeof width !== 'number' ||
          typeof height !== 'number' ||
          !Number.isInteger(width) ||
          !Number.isInteger(height) ||
          width < 1 ||
          height < 1 ||
          width > rect.width ||
          height > rect.height
        )
          return;
        const bounds = chatBounds(area, pet, { width, height });
        bubble.setBounds(bounds);
        bubble.webContents.send(
          'notice-anchor',
          pet.x + pet.width / 2 - bounds.x,
          bounds.y >= pet.y + pet.height,
        );
        bubble.showInactive();
        expire();
      });
    }
    bubble.once('ready-to-show', () => {
      if (bubble.isDestroyed()) return;
      bubble.webContents.send('notice', text || notices[event], !!text);
      if (!text) {
        bubble.showInactive();
        expire();
      }
    });
  }
  function update() {
    clear();
    win.setBounds(bounds());
    win.webContents.send('motion', prefs.motion);
    win.webContents.send('activity', activity);
    if (isShown()) win.showInactive();
    else {
      passThrough();
      win.hide();
    }
    moved();
  }
  passThrough();
  win.once('ready-to-show', update);
  function setVisible(visible: boolean) {
    dismissed = false;
    prefs.visible = visible;
    update();
  }
  return { win, contextMenu, update, updateActivity, clear, isShown, setVisible };
}
