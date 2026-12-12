import { packager } from '@electron/packager';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

const electronVersion = JSON.parse(
  readFileSync('node_modules/electron/package.json', 'utf8'),
).version;
const checksums = JSON.parse(readFileSync('node_modules/electron/checksums.json', 'utf8'));
const electronZipDir = process.env.ELECTRON_ZIP_DIR;
if (electronZipDir) {
  const file = 'electron-v' + electronVersion + '-darwin-arm64.zip';
  const hash = createHash('sha256')
    .update(readFileSync(join(electronZipDir, file)))
    .digest('hex');
  if (hash !== checksums[file]) throw new Error('Electron checksum mismatch');
}

function chunk(type, bytes) {
  const header = Buffer.alloc(8);
  header.write(type);
  header.writeUInt32BE(bytes.length + 8, 4);
  return Buffer.concat([header, bytes]);
}
// A Retina representation and a standard one can use the same PNG bytes.
const representations = [
  ['icp4'], // 16
  ['icp5', 'ic11'], // 32, 16@2x
  ['icp6', 'ic12'], // 64, 32@2x
  ['ic07'], // 128
  ['ic08', 'ic13'], // 256, 128@2x
  ['ic09', 'ic14'], // 512, 256@2x
  ['ic10'], // 512@2x
];
const icons = await Promise.all(
  representations.map(async (types, i) => {
    const png = await sharp('dist/app-icon.png')
      .resize(16 * 2 ** i)
      .png()
      .toBuffer();
    return types.map((type) => chunk(type, png));
  }),
);
mkdirSync('release', { recursive: true });
const icon = resolve('release/DotsFloat.icns');
writeFileSync(icon, chunk('icns', Buffer.concat(icons.flat())));
const [output] = await packager({
  dir: '.',
  name: 'DotsFloat',
  appBundleId: 'io.github.okuda1506.DotsFloat',
  icon,
  platform: 'darwin',
  arch: 'arm64',
  asar: true,
  overwrite: true,
  out: 'release',
  darwinDarkModeSupport: true,
  extendInfo: { LSUIElement: false, CFBundleIconFile: 'DotsFloat.icns' },
  electronVersion,
  electronZipDir,
  download: { checksums },
  prune: false,
  ignore: (path) =>
    !!path && path !== '/package.json' && path !== '/dist' && !path.startsWith('/dist/'),
});
const bundle = join(output, 'DotsFloat.app');
if (process.platform === 'darwin') {
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
  symlinkSync('/Applications', join(output, 'Applications'));
  execFileSync(
    'hdiutil',
    [
      'create',
      '-ov',
      '-format',
      'UDZO',
      '-volname',
      'DotsFloat',
      '-srcfolder',
      output,
      'release/DotsFloat-arm64.dmg',
    ],
    { stdio: 'inherit' },
  );
  execFileSync('hdiutil', ['verify', 'release/DotsFloat-arm64.dmg'], { stdio: 'inherit' });
} else {
  console.log('Unsigned cross-build only. Build on macOS to sign locally and generate the DMG.');
}
