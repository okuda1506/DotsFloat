// Integration test. Only local test HTML in memory, no ChatGPT requests or account.
const { app, BaseWindow, BrowserWindow, nativeTheme, session } = require('electron');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { createChatView } = require('../dist/web');
const { bindActivity, notices } = require('../dist/activity');
const { createPet } = require('../dist/pet');
const { readSettings } = require('../dist/settings');

const dir = mkdtempSync(join(tmpdir(), 'dotsfloat-events-'));
app.setPath('userData', dir);
app.enableSandbox();
app.on('quit', () => rmSync(dir, { recursive: true, force: true }));
setTimeout(() => app.exit(2), 50000);

async function until(check, message) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await wait(40);
  }
  assert.fail(message);
}
async function run() {
  const profile = session.fromPartition('test-events');
  profile.protocol.handle(
    'https',
    () =>
      new Response(
        `<!doctype html><main>
    <div data-message-id="user" data-message-author-role="user"><div class="user-message-bubble-color"></div></div>
    <form><textarea id="prompt-textarea"></textarea><button data-testid="send-button"></button></form>
    <div data-message-id="first"  data-message-author-role="assistant"></div>
    <div id="task" data-testid="task-status" data-status="completed"></div>
  </main>`,
        {
          headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'none'" },
        },
      ),
  );
  const win = new BaseWindow({ width: 360, height: 480 });
  const view = createChatView(profile, () => assert.fail('Unexpected navigation'));
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 360, height: 480 });
  const web = view.webContents;
  const prefs = readSettings();
  const pet = createPet(
    prefs,
    () => {},
    () => win.show(),
    () => {},
  );
  await once(pet.win, 'ready-to-show');
  const page = 'https://chatgpt.com/dots/test-only';
  const events = [];
  const previews = [];
  const watch = bindActivity(
    web,
    (state, event, preview) => {
      if (event) events.push(event);
      if (preview) previews.push(preview);
      pet.updateActivity(state, event, !win.isVisible(), preview);
    },
    () => !win.isVisible() && pet.isShown() && prefs.notices && prefs.previews,
  );
  watch(page);
  await web.loadURL(page);
  const fixture = (code) => web.executeJavaScript(code);
  assert.equal(
    await fixture('typeof process + "/" + typeof require + "/" + typeof ipcRenderer'),
    'undefined/undefined/undefined',
  );
  const radius = () =>
    fixture('getComputedStyle(document.querySelector(".user-message-bubble-color")).borderRadius');
  await until(async () => (await radius()) === '16px', 'missing conversation theme');
  assert.equal(
    await fixture('getComputedStyle(document.querySelector("form button")).borderRadius'),
    '50%',
  );
  const petState = (name) =>
    pet.win.webContents.executeJavaScript('document.querySelector("#pet").dataset.' + name);
  const activity = (state) =>
    until(async () => (await petState('activity')) === state, 'missing activity: ' + state);
  const checkAnimation = async (name) => {
    await until(
      () =>
        pet.win.webContents.executeJavaScript(
          'matchMedia("(prefers-reduced-motion: reduce)").matches || getComputedStyle(document.getElementById("body")).animationName === ' +
            JSON.stringify(name),
        ),
      'missing animation: ' + name,
    );
  };
  const notice = () => BrowserWindow.getAllWindows().find((w) => w !== pet.win);
  const reaction = (event) =>
    until(async () => (await petState('reaction')) === event, 'missing reaction: ' + event);
  await wait(250);
  await fixture(
    `document.querySelector('main').insertAdjacentHTML('afterbegin','<div data-message-id="older" data-message-author-role="assistant"></div><button data-testid="stop-button" hidden></button>')`,
  );
  await wait(250);
  assert.deepEqual(events, []);
  await activity('idle');
  await fixture('document.querySelector("button").hidden=false');
  await activity('thinking');
  await checkAnimation('ponder');
  await fixture('document.querySelector("button").remove()');
  await activity('idle');
  assert.deepEqual(events, []);
  await fixture('document.querySelector("#task").dataset.status="running"');
  await activity('working');
  await checkAnimation('nod');
  await fixture('document.querySelector("#task").hidden=true');
  await activity('idle');
  assert.deepEqual(events, []);
  await fixture('document.querySelector("#task").hidden=false');
  await activity('working');
  await fixture('document.querySelector("#task").dataset.status="awaiting_approval"');
  await activity('approval');
  await reaction('approval');
  assert.equal(notice(), undefined);
  await fixture('document.querySelector("#task").dataset.status="running"');
  await activity('working');
  await fixture('document.querySelector("#task").dataset.status="completed"');
  await reaction('done');
  await checkAnimation('cheer');
  await activity('idle');
  await fixture('document.querySelector("#task").dataset.status="running"');
  await activity('working');
  await fixture('document.querySelector("#task").dataset.status="failed"');
  await reaction('failed');
  await checkAnimation('worry');
  await fixture(`document.querySelector('main').insertAdjacentHTML('beforeend',
    '<button data-testid="stop-button"></button><div data-message-id="next" data-message-author-role="assistant"></div>')`);
  await activity('thinking');
  win.hide();
  await fixture(`document.querySelector('[data-message-id="next"]').innerHTML =
    '<div class="markdown"><p>途中</p></div>'`);
  await wait(1200);
  assert.equal(notice(), undefined);
  await fixture(`document.querySelector('[data-message-id="next"]').innerHTML =
    '<button>Copy</button><div class="markdown"><p>こんにちは！<span hidden>hidden</span></p><p>今日の予定を<strong>まとめました。</strong><span aria-hidden="true">ignore</span><button>Copy</button></p></div>';
    document.querySelector('[data-testid="stop-button"]').remove()`);
  await reaction('reply');
  await checkAnimation('peek');
  await until(() => notice()?.isVisible(), 'reply notification did not appear');
  const hasBadge = () =>
    pet.win.webContents.executeJavaScript(
      'document.getElementById("pet").classList.contains("badge")',
    );
  assert.ok(!(await hasBadge()));
  const bubble = notice();
  const label = () =>
    notice().webContents.executeJavaScript('document.querySelector("#notice-label").textContent');
  const expected = 'こんにちは！\n今日の予定をまとめました。';
  assert.equal(await label(), expected);
  assert.deepEqual(previews, [expected]);
  assert.equal(
    await bubble.webContents.executeJavaScript('document.body.innerText.trim()'),
    expected,
  );
  assert.equal(await bubble.webContents.executeJavaScript('document.querySelector("img")'), null);
  assert.equal(bubble.getBounds().y + bubble.getBounds().height, pet.win.getBounds().y);
  assert.equal(win.isVisible(), false);
  if (process.env.DOTSFLOAT_TEST_SCREENSHOTS) {
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      await wait(200);
      const image = await bubble.webContents.capturePage();
      writeFileSync(
        join(process.env.DOTSFLOAT_TEST_SCREENSHOTS, 'reply-' + theme + '.png'),
        image.toPNG(),
      );
    }
  }
  await fixture(
    `document.querySelector('[data-message-id="next"]').replaceChildren(document.createElement("span"))`,
  );
  await wait(1150);
  assert.deepEqual(events, ['approval', 'done', 'failed', 'reply']);
  for (const type of ['mouseDown', 'mouseUp'])
    bubble.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: 60, y: 22 });
  await until(() => win.isVisible() && !notice(), 'notification click did not reopen window');
  await until(async () => !(await hasBadge()), 'stale badge');
  assert.equal(web.getURL(), page);
  const append = (id, text) =>
    fixture(`{
    const node = document.createElement("div");
    node.dataset.messageId = ${JSON.stringify(id)};
    node.dataset.messageAuthorRole = "assistant";
    node.textContent = ${JSON.stringify(text)};
    document.querySelector("main").append(node);
  }`);
  await append('open', 'Already visible');
  await until(() => events.length === 5, 'missing visible reply reaction');
  assert.equal(notice(), undefined);
  assert.deepEqual(previews, [expected]);
  win.hide();
  await append('late', '');
  await wait(2200);
  assert.equal(notice(), undefined);
  const long = '<img src=x>\n' + '改行と長い文章の確認です。\n'.repeat(400);
  await fixture(
    `document.querySelector('[data-message-id="late"]').textContent=${JSON.stringify(long)}`,
  );
  await until(() => notice()?.isVisible(), 'delayed text not displayed');
  assert.equal(await label(), long.slice(0, 4095) + '…');
  assert.equal(
    await notice().webContents.executeJavaScript('document.querySelector("#notice-label img")'),
    null,
  );
  assert.equal(
    await notice().webContents.executeJavaScript(`{
    const body = document.querySelector("#notice-label");
    body.scrollTop = 50;
    body.scrollTop > 0 && body.scrollWidth === body.clientWidth
  }`),
    true,
  );
  assert.ok(notice().getBounds().height <= 218);
  pet.clear();
  prefs.previews = false;
  await append('private', 'private');
  await until(() => notice()?.isVisible(), 'missing private notification');
  await until(async () => (await label()) === notices.reply, 'private notification leaked text');
  assert.ok(await hasBadge());
  pet.clear();
  prefs.notices = false;
  prefs.previews = true;
  await append('more', 'muted');
  await until(() => events.length === 8, 'missing muted reaction');
  assert.equal(notice(), undefined);
  prefs.notices = true;
  pet.setVisible(false);
  await append('hidden', 'not shown');
  await until(() => events.length === 9, 'missing message while mascot is hidden');
  assert.equal(notice(), undefined);
  assert.equal(previews.length, 2);
  pet.setVisible(true);
  win.show();
  await fixture('document.querySelector("#task").dataset.status="working"');
  await activity('working');
  await append('stale', 'do not display after leaving');
  await wait(180);
  await fixture('history.pushState({}, "", "/dots/other")');
  await activity('idle');
  await fixture('document.querySelector("#task").dataset.status="completed"');
  await until(
    async () => (await radius()) !== '16px',
    'conversation theme leaked to another route',
  );
  await wait(750);
  assert.deepEqual(events, ['approval', 'done', 'failed', ...Array(6).fill('reply')]);
  web.close();
  win.destroy();
  console.log(
    'Activity, explicit completion, approval, failure, hidden replies, deduplication, mute, click and navigation passed.',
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
