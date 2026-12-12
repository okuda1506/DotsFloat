// Run the real startup path with a test bookmark and a local-only HTTPS handler.
const { app, BrowserWindow, session } = require('electron');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const assert = require('node:assert/strict');
const settings = require('../dist/settings');

const dir = mkdtempSync(join(tmpdir(), 'dotsfloat-saved-'));
app.setPath('userData', dir);
writeFileSync(join(dir, 'options.json'), JSON.stringify({ shortcut: '', x: 10, y: 10 }));
app.on('quit', () => rmSync(dir, { recursive: true, force: true }));
const page = 'https://chatgpt.com/dots/local-startup-test';
settings.readBookmark = async () => page;
let loads = 0;
async function until(check, message) {
  for (let n = 0; n < 150; n++) {
    const result = check();
    if (result) return result;
    await wait(50);
  }
  assert.fail(message);
}

async function run() {
  const profile = session.fromPartition('persist:dotsfloat-chatgpt');
  profile.protocol.handle('https', (request) => {
    if (request.url !== page) return new Response(null, { status: 404 });
    loads++;
    return new Response(
      '<!doctype html><main><div data-message-author-role="assistant" data-message-id="before">history</div></main>',
      { headers: { 'content-type': 'text/html; charset=utf-8' } },
    );
  });
  const panel = (name) =>
    BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith('/' + name + '.html'),
    );
  const view = await until(() => panel('chat')?.contentView.children[0], 'saved view not attached');
  const web = view.webContents;
  const chat = panel('chat');
  const pet = panel('pet');
  await until(() => web.getURL() === page && !web.isLoading(), 'saved page not loaded');
  assert.ok(pet.isVisible());
  assert.ok(!chat.isVisible());
  assert.ok(!panel('notice'));
  await web.executeJavaScript(`
    document.querySelector("main").insertAdjacentHTML("beforeend",
      '<div data-message-author-role="assistant" data-message-id="new">OK!</div>')`);
  const bubble = await until(() => {
    const win = panel('notice');
    return win?.isVisible() && win;
  }, 'no preview after restart');
  assert.ok(!chat.isVisible());
  assert.equal(await bubble.webContents.executeJavaScript('document.body.innerText.trim()'), 'OK!');
  assert.ok(bubble.getBounds().width < 150);
  assert.equal(bubble.getBounds().y, pet.getBounds().y + pet.getBounds().height);
  for (const type of ['mouseDown', 'mouseUp'])
    bubble.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: 42, y: 32 });
  await until(() => chat.isVisible() && !panel('notice'), 'click did not open saved chat');
  assert.equal(web, chat.contentView.children[0].webContents);
  assert.equal(loads, 1);
  console.log('Background startup, short reply below pet and click without reload passed.');
}
app
  .whenReady()
  .then(run)
  .then(() => app.quit())
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
require('../dist/main');
