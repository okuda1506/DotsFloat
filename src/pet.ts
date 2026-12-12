import { notices, type Notice, type Activity } from './activity';
import { Menu, screen, type BrowserWindow, type Point } from 'electron';
import { beside, fit, initial } from './layout';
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
  function updateActivity(state: Activity, event?: Notice, bubbleWhenHidden = true) {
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
    if (event === 'reply' || event === 'done') win.webContents.send('badge', true);
    timeout = setTimeout(clear, 7000);
    const pet = win.getBounds();
    const rect = beside(screen.getDisplayMatching(pet).workArea, pet, { width: 238, height: 46 });
    const bubble = panel(
      'notice',
      { ...rect, resizable: false, focusable: false, acceptFirstMouse: true },
      (action) => {
        if (action === 'show') {
          clear();
          toggle();
        }
      },
    );
    notice = bubble;
    bubble.once('ready-to-show', () => {
      if (bubble.isDestroyed()) return;
      bubble.webContents.send('notice', notices[event]);
      bubble.showInactive();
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
