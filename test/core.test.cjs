const test = require('node:test');
const assert = require('node:assert/strict');
const { allowedPage, bookmark, HOME } = require('../dist/policy');
const { initial, beside, fit, chatBounds, sizes } = require('../dist/layout');
const { openPage } = require('../dist/policy');

test('only allow HTTPS on exact ChatGPT or sign-in origins', () => {
  assert.equal(HOME, 'https://chatgpt.com/dots/');
  for (const value of [HOME, 'https://auth.openai.com/login', 'https://accounts.google.com/'])
    assert.ok(allowedPage(value));
  for (const value of [
    'http://chatgpt.com',
    'https://chatgpt.com:82/',
    'https://chatgpt.com.attacker.example',
    'https://chatgpt.com@attacker.example',
    'https://a@chatgpt.com',
    'blob:https://chatgpt.com/x',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,ok',
    'not a url',
  ])
    assert.equal(allowedPage(value), false, value);
});
test('pin only explicit Dots subpaths', () => {
  for (const path of ['name-abc_123', 'id/thread/id-2/'])
    assert.equal(bookmark(HOME + path), HOME + path);
  for (const value of [
    HOME,
    HOME + 'x?code=123',
    HOME + 'x#secret',
    HOME + 'login/code',
    HOME + 'a%2Fb',
    HOME + 'a/../../other',
    HOME + 'share/id',
    'https://accounts.google.com/dots/id',
    'https://chatgpt.com/c/123',
    'https://chatgpt.com/share/id',
    'https://evil.com/dots/id',
  ])
    assert.equal(bookmark(value), undefined, value);
});
test('programmatic loads reject unsupported destinations before using Electron', () => {
  const target = { loadURL: (url) => url };
  assert.equal(openPage(target, HOME), HOME);
  assert.equal(openPage(target, HOME + 'id'), HOME + 'id');
  assert.throws(() => openPage(target, 'https://auth.openai.com/login'));
  assert.throws(() => openPage(target, 'file:///local'));
});
const area = { x: -1440, y: 25, width: 1440, height: 840 };
test('place mascot at lower right of a negative-coordinate work area', () => {
  assert.deepEqual(initial(area, 104), { x: -128, y: 741, width: 104, height: 104 });
});
test('recover from disconnected displays and oversize windows', () => {
  assert.deepEqual(initial(area, 104, { x: 2000, y: -1300 }), {
    x: -104,
    y: 25,
    width: 104,
    height: 104,
  });
  assert.deepEqual(fit(area, { x: 40, y: 40, width: 2400, height: 1600 }), area);
});
test('chat remains on screen alongside mascot on all edges', () => {
  for (const x of [-1440, -790, -104])
    for (const y of [25, 300, 761]) {
      const pet = initial(area, 104, { x, y });
      const rect = beside(area, pet, { width: 360, height: 480 });
      assert.deepEqual(fit(area, rect), rect);
      assert.ok(rect.x + rect.width <= x || rect.x >= x + 104);
    }
});
test('use vertical placement when there is no horizontal room', () => {
  const narrow = { x: 0, y: 0, width: 420, height: 900 };
  const bottom = initial(narrow, 104);
  const top = initial(narrow, 104, { x: 100, y: 2 });
  const size = { width: 360, height: 480 };
  assert.ok(beside(narrow, bottom, size).y + 480 < bottom.y);
  assert.ok(beside(narrow, top, size).y > top.y + 104);
});

test('chat opens above Park and keeps its nearest edge aligned', () => {
  const pet = initial(area, 104);
  const chat = chatBounds(area, pet, sizes.compact);
  assert.equal(chat.y + chat.height, pet.y);
  assert.equal(chat.x + chat.width, pet.x + pet.width / 2 + 50);
  const other = initial(area, 104, { x: -1430, y: 100 });
  const below = chatBounds(area, other, sizes.compact);
  assert.equal(below.y, other.y + other.height);
  assert.deepEqual(below, fit(area, below));
});
