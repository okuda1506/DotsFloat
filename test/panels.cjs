const { app, session, BrowserWindow, nativeTheme } = require('electron');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { createPet } = require('../dist/pet');
const { createChat } = require('../dist/chat');
const { readSettings, saveSettings } = require('../dist/settings');
const { once } = require('node:events');
const dir = mkdtempSync(join(tmpdir(), 'dotsfloat-ui-'));
app.setPath('userData', dir);
app.enableSandbox();
app.on('quit', () => rmSync(dir, { recursive: true, force: true }));
setTimeout(() => app.exit(2), 20000);
async function eventually(check, message) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await delay(50);
  }
  assert.fail(message);
}

async function run() {
  const settings = readSettings();
  settings.motion = false;
  const save = () => saveSettings(settings);
  save();
  assert.deepEqual(readSettings(), settings);
  const profile = session.fromPartition('persist:dotsfloat-chatgpt');
  profile.webRequest.onBeforeRequest((_request, respond) => respond({ cancel: true }));
  const pet = createPet(
    settings,
    save,
    () => chat.toggle(),
    () => {},
  );
  pet.win.webContents.on('preload-error', (_e, _p, err) => console.error(err));
  const ready = once(pet.win, 'ready-to-show');
  const chat = await createChat(
    settings,
    () => pet.win.getBounds(),
    save,
    (state, event) => pet.updateActivity(state, event, !chat.win.isVisible()),
    pet.clear,
  );
  await ready;
  const local = chat.win.webContents;
  const evaluate = (script) => local.executeJavaScript(script);
  assert.ok(pet.win.isVisible());
  assert.ok(!chat.win.isVisible());
  assert.equal(
    await pet.win.webContents.executeJavaScript(
      'document.elementFromPoint(1,1)?.closest("#pet")==null',
    ),
    true,
  );
  assert.equal(
    await pet.win.webContents.executeJavaScript(
      '!!document.elementFromPoint(52,52)?.closest("#pet")',
    ),
    true,
  );
  pet.win.webContents.sendInputEvent({ type: 'mouseMove', x: 52, y: 52 });
  pet.win.webContents.sendInputEvent({
    type: 'mouseDown',
    button: 'left',
    clickCount: 1,
    x: 52,
    y: 52,
  });
  pet.win.webContents.sendInputEvent({
    type: 'mouseUp',
    button: 'left',
    clickCount: 1,
    x: 52,
    y: 52,
  });
  await eventually(() => chat.win.isVisible(), 'mascot did not open chat');
  await eventually(
    () => evaluate('!document.querySelector("#failure").hidden'),
    'no offline notice',
  );
  assert.equal(chat.canPin(), false);
  assert.equal(
    await evaluate('document.querySelector("header, #name, #status, [data-action=close]")'),
    null,
  );
  assert.equal(await evaluate('document.querySelector("#failure").offsetTop'), 0);
  assert.ok(await evaluate('document.querySelector("#error").textContent.length > 0'));
  const view = chat.win.contentView.children.at(-1);
  assert.deepEqual(view.getBounds(), { x: 0, y: 0, ...settings.size });
  assert.equal(view.getVisible(), false);
  chat.win.setSize(440, 600);
  await eventually(() => view.getBounds().width === 440, 'resize did not reach view');
  assert.equal(view.getBounds().height, 600);
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    await eventually(
      () =>
        evaluate('matchMedia("(prefers-color-scheme: dark)").matches').then(
          (dark) => dark === (theme === 'dark'),
        ),
      'theme did not update',
    );
    if (process.env.DOTSFLOAT_TEST_SCREENSHOTS) {
      await delay(180);
      const img = await local.capturePage();
      writeFileSync(join(process.env.DOTSFLOAT_TEST_SCREENSHOTS, theme + '.png'), img.toPNG());
    }
  }
  async function openPetMenu(button, modifiers = []) {
    const shown = once(pet.contextMenu, 'menu-will-show');
    for (const type of ['mouseDown', 'mouseUp']) {
      pet.win.webContents.sendInputEvent({ type, button, modifiers, clickCount: 1, x: 52, y: 52 });
    }
    await shown;
    assert.ok(pet.win.isVisible());
    assert.ok(chat.win.isVisible());
    assert.deepEqual(
      pet.contextMenu.items.map((item) => item.label),
      ['非表示にする'],
    );
  }
  async function cancelPetMenu() {
    const closed = once(pet.contextMenu, 'menu-will-close');
    pet.contextMenu.closePopup(pet.win);
    await closed;
    assert.ok(pet.win.isVisible());
  }
  await openPetMenu('right');
  await cancelPetMenu();
  await openPetMenu('left', ['control']);
  await cancelPetMenu();
  const hideItem = pet.contextMenu.items[0];
  hideItem.click(hideItem, pet.win, {});
  await eventually(() => !pet.win.isVisible(), 'menu selection did not dismiss the pet');
  assert.ok(chat.win.isVisible());
  assert.equal(view.webContents.isDestroyed(), false);
  pet.update();
  assert.ok(!pet.win.isVisible());
  pet.setVisible(true);
  await eventually(() => pet.win.isVisible(), 'pet did not return');
  chat.win.close();
  await eventually(() => !chat.win.isVisible(), 'close did not hide panel');
  assert.equal(view.webContents.isDestroyed(), false);
  pet.updateActivity('idle', 'offline');
  await eventually(() => BrowserWindow.getAllWindows().length === 3, 'no error bubble');
  const bubble = BrowserWindow.getAllWindows().find((w) => w !== pet.win && w !== chat.win);
  await eventually(() => bubble.isVisible(), 'bubble hidden');
  for (const type of ['mouseDown', 'mouseUp']) {
    bubble.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: 75, y: 22 });
  }
  await eventually(() => chat.win.isVisible(), 'notice click did not show chat');
  assert.equal(chat.win.contentView.children.at(-1), view);
  await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  await eventually(() => !chat.win.isVisible(), 'Escape did not hide chat');
  chat.dispose();
  console.log(
    'Settings, mascot hit test, click, right-click, headerless offline UI, resize, themes, close, notice, reopen, Escape passed.',
  );
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
