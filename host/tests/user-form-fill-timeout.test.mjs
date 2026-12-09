// Secure-form fill guard and browser-driver upload cache.
// The guard (installLocalUserFormPortGuard) must stay above the kernel's own 120s driver timeout,
// report a timed-out fill as "result unknown" instead of driver_unavailable ("nothing was written"),
// and log each fill's timing without any submitted value. The upload cache keeps the kernel from
// re-sending its browser driver to the box on every fill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  DEFAULT_USER_FORM_FILL_TIMEOUT_MS,
  installLocalUserFormPortGuard,
  installLocalUserFormResume,
  resolveUserFormFillTimeoutMs,
  rewriteTimedOutUserFormReceipt,
} from '../runtime/local-harness-bridge.mjs';
import { installBrowserDriverUploadCache } from '../runtime/remote-box.mjs';

const HOST_DIR = resolve(import.meta.dirname, '..');
const SECRET = 'hunter2-do-not-log';
const KERNEL_UNCLASSIFIED = 'FILL FAILED (the target was gone, unresolvable, or the fill errored)';
const KERNEL_SUBMIT_NOT_ATTEMPTED = 'You asked for submitAfterFill, but the host did not attempt it. The Enter press runs only after a fully successful one-shot fill, one where every targeted field filled and the form has a single text code field to press Enter in (a failed fill, a non-one-shot form shape, or a field Enter cannot submit from all skip it). Nothing was submitted and the site\'s own submit button was never clicked.]';

const targetedValues = () => [
  { field: { id: 'password', type: 'password', target: { kind: 'ref', value: 's12' } }, value: SECRET },
  { field: { id: 'note', type: 'text' }, value: 'plain-note-value' },
];

// The guard's timer is unref'd (it must not hold the Host open); keep the test's loop alive.
function keepAlive(t) {
  const timer = setInterval(() => {}, 1_000);
  t.after(() => clearInterval(timer));
}

function guardedTm(fill) {
  const lines = [];
  const tm = {
    hostLog: (line, level) => lines.push({ line, level }),
    userFormPort: { fill, holdForRemap: () => true },
  };
  const runtimeCtx = { extensions: () => ({ resolveSandBoxForBot: () => ({ mode: 'box' }) }) };
  return { tm, runtimeCtx, lines };
}

test('fill guard defaults to 130s, above the kernel driver timeout, and reads the env override', () => {
  assert.equal(DEFAULT_USER_FORM_FILL_TIMEOUT_MS, 130_000);
  assert.ok(DEFAULT_USER_FORM_FILL_TIMEOUT_MS > 120_000);
  assert.equal(resolveUserFormFillTimeoutMs(undefined, {}), 130_000);
  // Compose passes `${ROKBOT_USER_FORM_FILL_TIMEOUT_MS:-}`: an empty value means unset.
  for (const raw of ['', '   ', '0', '-5', 'abc']) {
    assert.equal(resolveUserFormFillTimeoutMs(undefined, { ROKBOT_USER_FORM_FILL_TIMEOUT_MS: raw }), 130_000, raw);
  }
  assert.equal(resolveUserFormFillTimeoutMs(undefined, { ROKBOT_USER_FORM_FILL_TIMEOUT_MS: '45000' }), 45_000);
  assert.equal(resolveUserFormFillTimeoutMs(25, { ROKBOT_USER_FORM_FILL_TIMEOUT_MS: '45000' }), 25);
});

test('compose passes ROKBOT_USER_FORM_FILL_TIMEOUT_MS to the Host, empty by default', () => {
  for (const file of ['compose.yaml', 'compose.host.yaml']) {
    const text = readFileSync(resolve(HOST_DIR, 'release', file), 'utf8');
    assert.match(text, /^ {6}ROKBOT_USER_FORM_FILL_TIMEOUT_MS: \$\{ROKBOT_USER_FORM_FILL_TIMEOUT_MS:-\}$/m, file);
  }
});

test('the guard reads the env timeout when no option is given', async (t) => {
  const previous = process.env.ROKBOT_USER_FORM_FILL_TIMEOUT_MS;
  process.env.ROKBOT_USER_FORM_FILL_TIMEOUT_MS = '30';
  t.after(() => {
    if (previous === undefined) delete process.env.ROKBOT_USER_FORM_FILL_TIMEOUT_MS;
    else process.env.ROKBOT_USER_FORM_FILL_TIMEOUT_MS = previous;
  });
  keepAlive(t);
  const { tm, runtimeCtx, lines } = guardedTm(() => new Promise(() => {}));
  installLocalUserFormPortGuard(tm, runtimeCtx);
  const started = Date.now();
  await tm.userFormPort.fill('bot-1', targetedValues(), 'example.com', false);
  assert.ok(Date.now() - started < 5_000);
  assert.ok(lines.some(({ line }) => line.includes('fill timed out after 30ms')));
});

test('a timed-out fill reports an unknown result and logs timing without values', async (t) => {
  keepAlive(t);
  let settleLate;
  const { tm, runtimeCtx, lines } = guardedTm(() => new Promise((done) => { settleLate = done; }));
  installLocalUserFormPortGuard(tm, runtimeCtx, { timeoutMs: 30 });
  const result = await tm.userFormPort.fill('bot-1', targetedValues(), 'example.com', true);
  assert.deepEqual(result.outcomes, [
    { id: 'password', filled: false, fillFailed: true },
    { id: 'note', filled: false },
  ]);
  // No kind: driver_unavailable would claim nothing was written, an unknown kind renders "undefined".
  assert.equal(result.fillFailureKinds, undefined);
  assert.equal(result.driverFailureStage, undefined);
  assert.deepEqual(result.submit, { attempted: false });

  const timing = lines.find(({ line }) => line.includes('timedOut=true'));
  assert.ok(timing, JSON.stringify(lines));
  assert.match(timing.line, /^\[rokbot:user-form\] fill bot-1: fields=2 targeted=1 \d+ms timedOut=true outcome=timed_out/);

  // The abandoned fill keeps running; when it lands, that is logged too.
  settleLate({ outcomes: [{ id: 'password', filled: true }, { id: 'note', filled: false }] });
  await new Promise((done) => setImmediate(done));
  assert.ok(lines.some(({ line }) => /outcome=late_settled filled=1 failed=0/.test(line)));
  for (const { line } of lines) {
    assert.ok(!line.includes(SECRET) && !line.includes('plain-note-value'), line);
  }
});

test('a fill that finishes in time logs its timing and passes the result through', async () => {
  const kernelResult = {
    outcomes: [{ id: 'password', filled: true }, { id: 'note', filled: false }],
  };
  const { tm, runtimeCtx, lines } = guardedTm(async () => kernelResult);
  installLocalUserFormPortGuard(tm, runtimeCtx, { timeoutMs: 1_000 });
  assert.equal(await tm.userFormPort.fill('bot-2', targetedValues(), 'example.com', false), kernelResult);
  assert.equal(lines.length, 1);
  assert.match(lines[0].line, /^\[rokbot:user-form\] fill bot-2: fields=2 targeted=1 \d+ms timedOut=false outcome=settled filled=1 failed=0$/);
  assert.ok(!lines[0].line.includes(SECRET));
});

function kernelReceipt({ submitAfterFill }) {
  return [
    '[The user submitted the form "Sign in" for example.com. Host fill result:',
    `- password (password): ${KERNEL_UNCLASSIFIED}`,
    '- note (text): not filled (no usable browser target)',
    'Submitted values are write-only for EVERY field. ...',
    submitAfterFill ? KERNEL_SUBMIT_NOT_ATTEMPTED : 'The host only filled values; it did NOT click the site\'s own submit button and did not navigate. ...]',
  ].join('\n');
}

test('the receipt for a timed-out fill says the result is unknown and asks for a fresh snapshot', () => {
  const out = rewriteTimedOutUserFormReceipt(kernelReceipt({ submitAfterFill: true }),
    { fieldIds: ['password'], limitMs: 130_000, submitAfterFill: true });
  const lines = out.split('\n');
  assert.match(lines[1], /^FILL RESULT UNKNOWN: .*browser_snapshot \(NOT a screenshot.*request_box_help/);
  assert.match(lines[2], /^- password \(password\): RESULT UNKNOWN: .*after 130s.*may or may not have been written/);
  assert.equal(lines[3], '- note (text): not filled (no usable browser target)');
  assert.ok(!out.includes(KERNEL_UNCLASSIFIED));
  assert.ok(!out.includes('Nothing was submitted'));
  assert.match(lines.at(-1), /Whether the host pressed Enter is UNKNOWN/);
  assert.ok(!out.includes('nothing was written'));
});

test('the wake after a timed-out fill carries the rewritten receipt once', async (t) => {
  keepAlive(t);
  const { tm, runtimeCtx } = guardedTm(() => new Promise(() => {}));
  const woken = [];
  tm.userFormResponses = { async wakeFormAuthor(_located, prompt) { woken.push(prompt); } };
  installLocalUserFormPortGuard(tm, runtimeCtx, { timeoutMs: 20 });
  assert.equal(installLocalUserFormResume(tm, runtimeCtx), true);
  await tm.userFormPort.fill('member-1', targetedValues(), 'example.com', false);
  const located = { memberAgentId: 'member-1', session: { id: 'group-1' } };
  await tm.userFormResponses.wakeFormAuthor(located, kernelReceipt({ submitAfterFill: false }));
  await tm.userFormResponses.wakeFormAuthor(located, kernelReceipt({ submitAfterFill: false }));
  assert.match(woken[0], /RESULT UNKNOWN/);
  assert.ok(!woken[1].includes('RESULT UNKNOWN'), 'the note is consumed by the first receipt');
  for (const prompt of woken) assert.ok(!prompt.includes(SECRET));
});

// --- Browser driver upload cache -------------------------------------------------------------

const DRIVER = Buffer.from('export const driver = "fake";\n'.repeat(50), 'utf8');
const DRIVER_SHA = createHash('sha256').update(DRIVER).digest('hex');
const DRIVER_PATH = `/tmp/.sand-browser/driver-${DRIVER_SHA.slice(0, 16)}.mjs`;

function driverBox({ onBox, shellFails = false } = {}) {
  const shellResource = Symbol('shell');
  const calls = { uploads: [], shell: [] };
  class LoopbackSandBox {
    async ensureReady() {
      return {
        remoteAccessor: {
          get: (resource) => (resource === shellResource ? {
            async execute(_ctx, args) {
              calls.shell.push(args.command);
              if (shellFails) return { result: { case: 'error', value: {} } };
              const stdout = onBox === undefined ? '' : `${onBox}  ${DRIVER_PATH}\n`;
              return { result: { case: 'success', value: { exitCode: 0, stdout, stderr: '' } } };
            },
          } : undefined),
        },
      };
    }
    async uploadFile(_ctx, agentId, boxPath, data) { calls.uploads.push({ agentId, boxPath, bytes: data.length }); }
  }
  class SubBox extends LoopbackSandBox {}
  const logs = [];
  const patched = installBrowserDriverUploadCache([LoopbackSandBox, SubBox, LoopbackSandBox], {
    buildHostShellArgs: (args) => args,
    shellExecutorResource: shellResource,
    log: (line) => logs.push(line),
  });
  return { box: new SubBox(), calls, logs, patched };
}

test('the driver upload is skipped when the box already has the same file', async () => {
  const { box, calls, logs, patched } = driverBox({ onBox: DRIVER_SHA });
  assert.equal(patched, 1, 'the method is wrapped once, on the class that defines it');
  await box.uploadFile({}, 'bot-1', DRIVER_PATH, DRIVER);
  assert.equal(calls.uploads.length, 0);
  assert.equal(calls.shell.length, 1);
  assert.match(calls.shell[0], /sha256sum -- '\/tmp\/\.sand-browser\/driver-[0-9a-f]{16}\.mjs'/);
  assert.match(logs[0], /^\[rokbot:box-driver\] driver [0-9a-f]{16} already on box, upload skipped \(\d+ms\)$/);
});

test('the driver is uploaded when the box copy is missing, different, or cannot be checked', async () => {
  for (const [options, reason] of [
    [{}, 'absent'],
    [{ onBox: 'f'.repeat(64) }, 'differs'],
    [{ shellFails: true }, 'check_failed'],
  ]) {
    const { box, calls, logs } = driverBox(options);
    await box.uploadFile({}, 'bot-1', DRIVER_PATH, DRIVER);
    assert.deepEqual(calls.uploads, [{ agentId: 'bot-1', boxPath: DRIVER_PATH, bytes: DRIVER.length }], reason);
    assert.match(logs[0], new RegExp(`uploaded \\(${reason}`), reason);
  }
});

test('the driver is uploaded without a check when its name does not match its content', async () => {
  const { box, calls, logs } = driverBox({ onBox: DRIVER_SHA });
  const wrongName = '/tmp/.sand-browser/driver-0000000000000000.mjs';
  await box.uploadFile({}, 'bot-1', wrongName, DRIVER);
  assert.equal(calls.shell.length, 0);
  assert.equal(calls.uploads.length, 1);
  assert.match(logs[0], /uploaded \(name_mismatch/);
});

test('other uploads pass straight through', async () => {
  const { box, calls, logs } = driverBox({ onBox: DRIVER_SHA });
  await box.uploadFile({}, 'bot-1', '/workspace/notes.txt', Buffer.from('x'));
  await box.uploadFile({}, 'bot-1', '/tmp/.sand-browser/driver-abc.mjs', Buffer.from('x'));
  assert.equal(calls.shell.length, 0);
  assert.equal(calls.uploads.length, 2);
  assert.equal(logs.length, 0);
});
