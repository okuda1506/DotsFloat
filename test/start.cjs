const { app, BrowserWindow, Menu } = require('electron');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const dir = mkdtempSync(join(tmpdir(), 'dotsfloat-start-'));
app.setPath('userData', dir);
writeFileSync(join(dir, 'options.json'), JSON.stringify({ shortcut: '' }));
app.on('quit', () => rmSync(dir, { recursive: true, force: true }));
setTimeout(() => app.exit(2), 15000);
app.on('browser-window-created', (_event, win) => {
  win.once('ready-to-show', () => {
    if (!win.webContents.getURL().endsWith('/pet.html')) return;
    setImmediate(async () => {
      const windows = BrowserWindow.getAllWindows();
      assert.equal(windows.length, 2);
      assert.equal(windows.filter((w) => w.isVisible()).length, 1);
      assert.ok(win.isVisible());
      assert.equal(windows.find((w) => w !== win).contentView.children.length, 0);
      // Capture the real popup request and select its native action programmatically.
      const originalPopup = Menu.prototype.popup;
      const requested = new Promise((resolve) => {
        Menu.prototype.popup = function (options) {
          Menu.prototype.popup = originalPopup;
          assert.equal(options.window, win);
          resolve(this);
        };
      });
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 52, y: 52 });
      for (const type of ['mouseDown', 'mouseUp']) {
        win.webContents.sendInputEvent({ type, button: 'right', clickCount: 1, x: 52, y: 52 });
      }
      const menu = await requested;
      assert.ok(win.isVisible());
      const item = menu.items.find((i) => i.label === '非表示にする');
      assert.ok(item);
      const hidden = once(win, 'hide');
      item.click(item, win, {});
      await hidden;
      assert.equal(win.isVisible(), false);
      const shown = once(win, 'show');
      app.emit('activate');
      await shown;
      assert.equal(win.isVisible(), true);
      assert.equal(windows.find((w) => w !== win).contentView.children.length, 0);
      console.log('App boot, mascot dismissal and reactivation without loading ChatGPT passed.');
      app.quit();
    });
  });
});
require('../dist/main');
