import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import test from 'node:test';
import { registerAccounts } from '../adapters/opencode/account-gate.mjs';

const root = realpathSync(process.cwd()), agent = 'tester', sessionID = 'ses_fixture';
const account = { environment: 'lab', alias: 'sample', origin: 'https://example.invalid:8443' };

async function fixture(overrides = {}) {
  const tools = new Map(), calls = [], requests = [];
  const session = { id: sessionID, agent, location: { directory: root } };
  const context = { sessionID, agent, signal: new AbortController().signal };
  let evaluate;
  const permission = {
    hook(type, callback) { assert.equal(type, 'evaluate'); evaluate = callback; },
    async assert(request) {
      const event = { ...request, effect: 'allow' };
      await evaluate(event);
      requests.push(event);
    },
  };
  await registerAccounts({
    permission, location: { directory: root }, session: { get: async () => session },
    tool: { transform: fn => fn({ add: tool => tools.set(tool.name, tool) }) },
  }, {
    agent, root, project: 'synthetic', operations: ['login'], catalog: [account],
    runApproved: async (...args) => { calls.push(args); return 'submitted'; }, ...overrides,
  });
  const run = async (input = { alias: 'sample' }, op = 'login') =>
    (await tools.get('qa-account-' + op).execute(input, context)).content;
  return { tools, calls, requests, session, context, permission, evaluate, run };
}

test('explicit bindings only; no ambiguous catalog, private fields or free destinations', async () => {
  for (const overrides of [{ agent: '' }, { project: '' }, { root: '..' }, { operations: [] },
    { operations: ['extract'] }, { catalog: [] }, { catalog: [account, account] },
    { catalog: [{ ...account, user: 'not-allowed' }] }]) await assert.rejects(fixture(overrides));
  for (const origin of ['http://example.invalid', 'https://example.invalid/path', 'https://sample@example.invalid',
    'https://example.invalid:443', 'https://example.invalid?', 'https://example.invalid#', 'http://127.0.0.1:0']) {
    await assert.rejects(fixture({ catalog: [{ ...account, origin }] }));
  }
  const f = await fixture();
  assert.deepEqual([...f.tools.keys()], ['qa-account-login']);
  assert.equal(f.tools.get('qa-account-login').options.codemode, false);
  for (const input of [{}, { alias: 'other' }, { alias: 'sample', url: account.origin },
    { alias: 'sample', user: 'fake' }, { alias: 'sample', op: 'register' }]) assert.equal(await f.run(input), 'blocked');
  assert.equal(f.requests.length, 0);
  assert.equal(f.calls.length, 0);
});

test('always allow still escalates each action once, with a unique resource and no save', async () => {
  const f = await fixture({ operations: ['register', 'forget', 'login'] });
  for (const op of ['login', 'login', 'forget', 'register']) {
    assert.equal(await f.run(undefined, op), op === 'login' ? 'submitted' : 'unconfirmed');
    const event = f.requests.at(-1);
    assert.equal(event.action, `qa-account-${op}`);
    assert.equal(event.effect, 'ask');
    assert.deepEqual(event.save, []);
    assert(event.message.includes('synthetic/lab') && event.message.includes(account.origin));
    const [action, ref, owner] = f.calls.at(-1);
    assert.equal(action, op);
    assert.deepEqual(ref, { project: 'synthetic', ...account });
    assert(Object.isFrozen(ref));
    assert.equal(owner.sessionID, sessionID);
  }
  assert.equal(new Set(f.requests.map(r => r.resources[0])).size, 4);
});

test('no worker on deny, reject, missing hook, mismatched approval or stale session', async () => {
  for (const change of [{ effect: 'deny' }, { agent: 'another' }, { sessionID: 'ses_else' },
    { action: 'other' }, { resources: ['other'] }, null]) {
    const f = await fixture();
    f.permission.assert = async req => {
      if (change) {
        const event = { ...req, effect: 'allow', ...change };
        await f.evaluate(event);
        assert.notEqual(event.effect, 'ask');
      }
    };
    assert.equal(await f.run(), 'blocked');
    assert.equal(f.calls.length, 0);
  }
  const f = await fixture();
  const approve = f.permission.assert;
  f.permission.assert = async req => { await approve(req); throw new Error('rejected'); };
  assert.equal(await f.run(), 'blocked');
  f.permission.assert = async req => { await approve(req); f.session.archived = true; };
  assert.equal(await f.run(), 'blocked');
  assert.equal(f.calls.length, 0);
});

test('only the selected direct session at this exact root is eligible', async () => {
  for (const change of [{ parentID: 'ses_main' }, { parentSessionID: 'ses_main' }, { time: { archived: 1 } },
    { agent: 'other' }, { id: 'ses_other' }, { location: { directory: root + '/child' } }]) {
    const f = await fixture();
    Object.assign(f.session, change);
    assert.equal(await f.run(), 'blocked');
    assert.equal(f.requests.length, 0);
  }
  const f = await fixture();
  f.context.signal = AbortSignal.abort();
  assert.equal(await f.run(), 'blocked');
  assert.equal(f.calls.length, 0);
});

test('serialize calls, suppress raw output and never retry ambiguous outcomes', async () => {
  let attempts = 0;
  const f = await fixture({ runApproved: async () => {
    if (++attempts === 1) return 'unexpected driver data';
    throw new Error('unexpected backend data');
  } });
  assert.deepEqual(await Promise.all([f.run(), f.run()]), ['unconfirmed', 'blocked']);
  assert.equal(await f.run(), 'unconfirmed');
  assert.equal(attempts, 2);
});

test('interactive continuation is opt-in, confirmed and projects only known action names', async () => {
  const steps = [{ name: 'review', action: 'click', target: 'details' }];
  const binding = { operations: ['login','step'], stepsByAlias: new Map([['sample', steps]]), close() {} };
  const input = { alias: 'sample', mode: 'visible' };
  assert.equal(await (await fixture()).run(input), 'blocked');
  await assert.rejects(fixture({ ...binding, operations: ['step'] }));
  await assert.rejects(fixture({ ...binding, stepsByAlias: new Map([['sample', [{ ...steps[0], action: 'evaluate' }]]]) }));
  const f = await fixture(binding);
  assert.equal(await f.run(input), 'submitted');
  assert(f.requests[0].message.includes('visible'));
  for (const args of [{ step: 'other' }, { step: 'review', target: 'else' }, { step: 'close', mode: 'headless' }])
    assert.equal(await f.run({ alias: 'sample', ...args }, 'step'), 'blocked');
  assert.equal(f.requests.length, 1);
  const accepted = await fixture({ ...binding, runApproved: async () => ['review'] });
  assert.equal(await accepted.run({ alias: 'sample', step: 'snapshot' }, 'step'), 'visible: review');
  const invalid = await fixture({ ...binding, runApproved: async () => ['unknown page content'] });
  assert.equal(await invalid.run({ alias: 'sample', step: 'snapshot' }, 'step'), 'unconfirmed');
});
