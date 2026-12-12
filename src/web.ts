import { join } from 'node:path';
import { session, WebContentsView } from 'electron';
import { allowedPage } from './policy';

// Electron includes the entire URL in Node warnings on failed navigations.
// Keep the default handlers for other warnings, never print failed login URLs.
for (const handler of process.listeners('warning')) {
  process.removeListener('warning', handler);
  process.on('warning', (warning) => {
    if (!warning.message.includes('Failed to load URL:')) handler.call(process, warning);
  });
}

export function createProfile() {
  const profile = session.fromPartition('persist:dotsfloat-chatgpt');
  profile.setPermissionCheckHandler(() => false);
  profile.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  profile.setDevicePermissionHandler(() => false);
  profile.on('will-download', (event) => event.preventDefault());
  return profile;
}

export function createChatView(profile: Electron.Session, blocked: () => void) {
  const view = new WebContentsView({
    webPreferences: {
      session: profile,
      preload: join(__dirname, 'observe.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: false,
      disableDialogs: true,
      navigateOnDragDrop: false,
    },
  });
  const web = view.webContents;
  web.setWindowOpenHandler(() => {
    blocked();
    return { action: 'deny' };
  });
  const guard = (event: Electron.Event<{ isMainFrame: boolean; url: string }>) => {
    if (event.isMainFrame && !allowedPage(event.url)) {
      event.preventDefault();
      blocked();
    }
  };
  web.on('will-frame-navigate', guard);
  web.on('will-redirect', guard);
  web.on('will-attach-webview', (event) => event.preventDefault());
  return view;
}
