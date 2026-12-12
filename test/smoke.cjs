// Only run assertions against the local fixture in an isolated temporary profile.
const { app, BaseWindow } = require('electron');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { createChatView, createProfile } = require('../dist/web');
const { HOME, openPage } = require('../dist/policy');
const dir = mkdtempSync(join(tmpdir(), 'dotsfloat-smoke-'));
app.setPath('userData', dir);
app.enableSandbox();
app.on('quit', () => rmSync(dir, { recursive: true, force: true }));
setTimeout(() => app.exit(2), 30000);

async function run() {
  const profile = createProfile();
  assert(profile.isPersistent());
  let blocked = 0;
  const win = new BaseWindow({ width: 360, height: 480, alwaysOnTop: true });
  const view = createChatView(profile, () => blocked++);
  win.contentView.addChildView(view);
  view.setBounds({ ...win.getContentBounds(), x: 0, y: 0 });
  const web = view.webContents;
  if (process.argv.includes('--online')) {
    let status;
    web.on('did-navigate', (_event, _url, code) => {
      status = code;
    });
    await openPage(web, HOME);
    assert.ok(status >= 200 && status < 300, 'HTTP error');
    assert.equal(new URL(web.getURL()).hostname, 'chatgpt.com');
    console.log('ChatGPT document loaded. Login and Park not tested.');
  } else {
    await web.loadFile(join(__dirname, 'fixture.html'));
    assert.equal(
      await web.executeJavaScript('typeof require + "/" + typeof process'),
      'undefined/undefined',
    );
    await web.executeJavaScript('document.querySelector("textarea").value="retained"');
    win.hide();
    win.show();
    assert.equal(
      await web.executeJavaScript('document.querySelector("textarea").value'),
      'retained',
    );
    await web.executeJavaScript('window.open("https://example.invalid/") === null');
    await web.executeJavaScript('document.querySelector("a").click()');
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(blocked, 2);
    assert.equal(new URL(web.getURL()).protocol, 'file:');
    console.log('WebContentsView isolation, hide/show, popup and navigation checks passed.');
  }
  web.close();
  win.destroy();
  await profile.clearData();
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((error) => {
    console.error(process.argv.includes('--online') ? (error.code ?? 'Load failed') : error);
    app.exit(1);
  });
