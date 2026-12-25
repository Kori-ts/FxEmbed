// node --test self-host/x-account.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, mock, test } from 'node:test';

import { getXAccount } from './x-account.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'x-account-'));
const file = path.join(folder, 'login.json');
const post = 'https://api.x.com/graphql/abc/TweetResultByRestId';
const save = authToken => writeFileSync(file, JSON.stringify({ authToken, csrfToken: 'csrf' }));
const answer = (status, headers = {}, body = {}) =>
  mock.method(globalThis, 'fetch', async () => Response.json(body, { status, headers }));

after(() => rmSync(folder, { recursive: true }));

beforeEach(() => {
  mock.restoreAll();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  mock.method(console, 'error', () => undefined);
  process.env.X_LOGIN_FILE = file;
});

test('without a login, the API asks as a visitor', () => {
  delete process.env.X_LOGIN_FILE;
  assert.equal(getXAccount(), undefined);

  process.env.X_LOGIN_FILE = path.join(folder, 'missing.json');
  assert.equal(getXAccount(), undefined);
  assert.equal(console.error.mock.callCount(), 0);

  writeFileSync(file, '{');
  process.env.X_LOGIN_FILE = file;
  assert.equal(getXAccount(), undefined);
  assert.equal(console.error.mock.callCount(), 1);
});

test("a request has the account's cookies, and none of the visitor's", async () => {
  save('first');
  const sent = answer(200);

  await getXAccount().fetch(post, {
    method: 'POST',
    body: '{}',
    headers: {
      'Authorization': 'Bearer x',
      'Cookie': 'guest_id=1; ct0=guest',
      'x-guest-token': '1',
      'x-csrf-token': 'guest'
    }
  });

  const [url, init] = sent.mock.calls[0].arguments;
  assert.equal(url, post);
  assert.deepEqual([init.method, init.body], ['POST', '{}']);
  assert.deepEqual(Object.fromEntries(init.headers), {
    'authorization': 'Bearer x',
    'cookie': 'auth_token=first; ct0=csrf',
    'x-csrf-token': 'csrf'
  });
  assert.ok(getXAccount());
});

for (const status of [401, 403]) {
  test(`an account that X refuses with ${status} is asked once, and again an hour later or with another login`, async () => {
    save(`refused ${status}`);
    const sent = answer(status, {}, { errors: [{ code: 326, message: 'Locked' }] });
    const response = await getXAccount().fetch(post, {});

    assert.deepEqual(await response.json(), { errors: [{ code: 326, message: 'Locked' }] });
    assert.equal(sent.mock.callCount(), 1);
    assert.equal(getXAccount(), undefined);
    assert.match(console.error.mock.calls[0].arguments[0], new RegExp(`${status} 326 Locked$`));

    save(`renewed ${status}`);
    assert.ok(getXAccount());

    save(`refused ${status}`);
    mock.timers.tick(59 * 60_000);
    assert.equal(getXAccount(), undefined);
    mock.timers.tick(60_000);
    assert.ok(getXAccount());
  });
}

test('an account at its limit rests until X says, or for 15 minutes', async () => {
  save('limited');
  answer(429, { 'x-rate-limit-reset': String(1_800_000_000 + 120) });
  await getXAccount().fetch(post, {});
  assert.equal(getXAccount(), undefined);
  mock.timers.tick(120_000);
  assert.ok(getXAccount());

  mock.restoreAll();
  mock.method(console, 'error', () => undefined);
  answer(429);
  await getXAccount().fetch(post, {});
  mock.timers.tick(14 * 60_000);
  assert.equal(getXAccount(), undefined);
  mock.timers.tick(60_000);
  assert.ok(getXAccount());
});
