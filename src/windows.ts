import { join } from 'node:path';
import { BrowserWindow, ipcMain } from 'electron';

export function panel(
  page: 'pet' | 'chat' | 'notice',
  options: Electron.BrowserWindowConstructorOptions,
  act: (action: string) => void,
) {
  const win = new BrowserWindow({
    frame: false,
    show: false,
    skipTaskbar: process.platform !== 'darwin',
    alwaysOnTop: true,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    ...options,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: false,
      preload: join(__dirname, 'preload.js'),
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  const local = win.webContents;
  local.setWindowOpenHandler(() => ({ action: 'deny' }));
  local.on('will-navigate', (event) => event.preventDefault());
  const handler = (event: Electron.IpcMainEvent, action: unknown) => {
    if (
      !win.isDestroyed() &&
      event.sender === local &&
      event.senderFrame === local.mainFrame &&
      typeof action === 'string'
    )
      act(action);
  };
  ipcMain.on('control', handler);
  win.once('closed', () => ipcMain.off('control', handler));
  void win.loadFile(join(__dirname, page + '.html'));
  return win;
}
