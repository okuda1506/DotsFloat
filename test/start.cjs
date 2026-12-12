const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const dir = mkdtempSync(join(tmpdir(), 'dotsfloat-start-'));
app.setPath('userData', dir);
writeFileSync(join(dir, 'options.json'), JSON.stringify({ shortcut: '' }));
app.on('quit', () => rmSync(dir, { recursive: true, force: true }));
setTimeout(() => app.exit(2), 15000);
app.on('browser-window-created', (_event, win) => {
  win.once('ready-to-show', () => {
    if (!win.webContents.getURL().endsWith('/pet.html')) return;
    setImmediate(() => {
      const windows = BrowserWindow.getAllWindows();
      assert.equal(windows.length, 2);
      assert.equal(windows.filter((w) => w.isVisible()).length, 1);
      assert.ok(win.isVisible());
      assert.equal(windows.find((w) => w !== win).contentView.children.length, 0);
      console.log('App booted with mascot visible and no ChatGPT renderer.');
      app.quit();
    });
  });
});
require('../dist/main');
