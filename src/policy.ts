export const HOME = 'https://chatgpt.com/dots/';
const loginOrigins = new Set([
  'https://auth.openai.com',
  'https://auth0.openai.com',
  'https://accounts.google.com',
  'https://appleid.apple.com',
  'https://login.live.com',
  'https://login.microsoftonline.com',
]);

export function allowedPage(input: string): boolean {
  const url = URL.parse(input);
  return (
    !!url &&
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    (url.origin === 'https://chatgpt.com' || loginOrigins.has(url.origin))
  );
}

// Only bookmark a path the user explicitly selected on the official site.
// Never persist callback, share, credential, query or fragment URLs.
export function bookmark(input: string): string | undefined {
  const url = URL.parse(input);
  if (
    !url ||
    !allowedPage(input) ||
    url.hostname !== 'chatgpt.com' ||
    url.search ||
    url.hash ||
    input.length > 2048
  )
    return;
  const path = url.pathname;
  if (!/^\/dots\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\/?$/.test(path)) return;
  if (
    /\/(?:auth|oauth|api|backend-api|share|login|logout|callback|invite|verify|reset|settings|token|sso)(?:\/|$)/i.test(
      path,
    )
  )
    return;
  return url.origin + path;
}

// Electron does not emit will-navigate for programmatic navigations.
export function openPage(web: Electron.WebContents, destination: string) {
  if (destination !== HOME && bookmark(destination) !== destination)
    throw new Error('Invalid destination');
  return web.loadURL(destination);
}
