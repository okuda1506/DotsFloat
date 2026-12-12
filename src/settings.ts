import { existsSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { bookmark } from './policy';
import { limits, sizes } from './layout';

export const shortcuts = [
  'CommandOrControl+Shift+Space',
  'Alt+Shift+D',
  'CommandOrControl+Shift+J',
  '',
] as const;
export const themes = ['system', 'light', 'dark'] as const;
export const sides = [72, 104, 140] as const;
function pick<T>(options: readonly T[], value: unknown, fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}
export function readSettings() {
  let data: Record<string, unknown> = {};
  try {
    const file: unknown = JSON.parse(readFileSync(location('options.json'), 'utf8'));
    if (file && typeof file === 'object') data = { ...file };
  } catch {
    /* First launch or invalid file. */
  }
  const { x, y, width, height } = data;
  return {
    position:
      typeof x === 'number' &&
      typeof y === 'number' &&
      Number.isSafeInteger(x) &&
      Number.isSafeInteger(y)
        ? { x, y }
        : undefined,
    size:
      typeof width === 'number' &&
      typeof height === 'number' &&
      Number.isInteger(width) &&
      Number.isInteger(height)
        ? { width: limits(width, 320, 4096), height: limits(height, 360, 4096) }
        : { ...sizes.compact },
    theme: pick(themes, data.theme, 'system'),
    side: pick(sides, data.side, 104),
    shortcut: pick(shortcuts, data.shortcut, shortcuts[0]),
    visible: data.visible !== false,
    motion: data.motion !== false,
    notices: data.notices !== false,
    previews: data.previews !== false,
  };
}
export type Settings = ReturnType<typeof readSettings>;
const location = (name: string) => join(app.getPath('userData'), name);
function save(name: string, data: string | Buffer) {
  const target = location(name);
  writeFileSync(target + '.tmp', data, { mode: 0o600 });
  renameSync(target + '.tmp', target);
}
export function saveSettings(p: Settings) {
  const { position, size, ...rest } = p;
  save('options.json', JSON.stringify({ ...rest, ...position, ...size }));
}
export async function readBookmark() {
  const path = location('park.enc');
  if (!existsSync(path)) return;
  const { result } = await safeStorage.decryptStringAsync(readFileSync(path));
  const page = bookmark(result);
  if (!page) throw new Error('Invalid bookmark');
  return page;
}
export async function saveBookmark(page: string) {
  if (
    !bookmark(page) ||
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Error('Secure storage unavailable');
  save('park.enc', await safeStorage.encryptStringAsync(page));
}
export function forgetBookmark() {
  rmSync(location('park.enc'), { force: true });
}
