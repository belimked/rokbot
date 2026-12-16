import assert from 'node:assert/strict';
import test from 'node:test';
import { installLocalHarnessBridge } from '../runtime/local-harness-bridge.mjs';
import { ModelRequestError } from '../runtime/model-common.mjs';
import { describeTurnFailure } from '../runtime/turn-failure-notice.mjs';

const agentId = '487ddb8b-a062-4bc0-b9b6-814f301db95f';

function setup(error, errorCode, notify) {
  class MockSendPipeline {}
  installLocalHarnessBridge({
    getHostFlowRecoveryBindings: () => ({ SendPipeline: MockSendPipeline }),
    getHostExecutionRecoveryBindings: () => ({ classifyAgentError: () => ({ code: errorCode }) }),
  });
  const entries = [];
  const kv = new Map();
  const notices = [];
  const summaries = [];
  const logs = [];
  const db = {
    appendTranscriptEntry: entry => entries.push(entry),
    getTranscriptEntries: () => entries,
    writeKv: (key, value) => kv.set(key, JSON.parse(value)),
  };
  let running = false;
  let turnEpoch = 0;
  let queuedRun;
  let failTurn;
  const runner = {
    run: () => new Promise((_, reject) => { failTurn = () => reject(error); }),
  };
  const pipeline = new MockSendPipeline();
  pipeline.nextTurnEpoch = () => ++turnEpoch;
  pipeline.currentTurnEpoch = () => turnEpoch;
  pipeline.tm = {
    sessions: {
      ensureActionTarget: async () => {},
      resolveBackgroundSession: async id => ({ id, db }),
    },
    ensureRunnerRegistry: () => ({ getRunner: () => runner }),
    runLifecycle: {
      enqueueExclusiveRun: (_id, run) => (queuedRun = run()),
      beginSessionRun: () => { running = true; },
      endSessionRun: () => { running = false; },
    },
    roster: {
      emitAgentUpdate: async id => summaries.push({ id, running, settlement: kv.get('lastTurnSettlement') }),
    },
    trayErrors: { pushError: notify ?? (notice => notices.push(notice)) },
    hostLog: message => logs.push(message),
  };
  return {
    send: options => pipeline.sendPrompt('What is the status?', { agentId, clientNonce: 'status-1', ...options }),
    fail: () => { failTurn(); return queuedRun; },
    supersede: () => { turnEpoch++; },
    notices,
    summaries,
    logs,
    entries,
    chat: () => entries.filter(entry => entry.kind === 'send-message').map(entry => entry.message.content),
  };
}

const timeout = new Error('The model provider did not start responding within 600s.');

test('an accepted async turn publishes one timeout notice and settles as idle', async () => {
  const turn = setup(timeout, 'SAND-E0402');
  await turn.send({ awaitTurn: false });
  assert.deepEqual(turn.notices, []);
  await assert.rejects(turn.fail(), timeout);
  assert.equal(turn.notices.length, 1);
  assert.equal(turn.notices[0].agentId, agentId);
  assert.equal(turn.notices[0].errorKind, 'first_token_stall');
  assert.equal(turn.notices[0].detail, 'The model took too long to respond. Send your message again.');
  const final = turn.summaries.at(-1);
  assert.equal(final.id, agentId);
  assert.equal(final.running, false);
  assert.equal(final.settlement.clientNonce, 'status-1');
  assert.equal(final.settlement.outcome, 'error');
  assert.equal(final.settlement.errorCode, 'SAND-E0402');
});

test('async failure notifications carry the provider error without credentials', async () => {
  const error = new Error('Provider refused Bearer abcdefghijklmnop for token=s3cr3tvalue');
  const turn = setup(error, 'SAND-E0499');
  await turn.send({ awaitTurn: false });
  await assert.rejects(turn.fail(), error);
  assert.equal(turn.notices.length, 1);
  assert.equal(turn.notices[0].titleKind, 'bot_failed_to_respond');
  assert.match(turn.notices[0].rawDetail, /Provider refused \[redacted\]/);
  assert.doesNotMatch(JSON.stringify([turn.notices, turn.entries]), /abcdefghijklmnop|s3cr3tvalue/);
});

test('hidden, cancelled, and superseded async turns do not publish error notices', async () => {
  const hidden = setup(timeout, 'SAND-E0402');
  await hidden.send({ awaitTurn: false, hidden: true });
  await assert.rejects(hidden.fail(), timeout);
  assert.deepEqual(hidden.notices, []);
  assert.deepEqual(hidden.chat(), []);

  const cancelled = new DOMException('Aborted', 'AbortError');
  const cancellation = setup(cancelled);
  await cancellation.send({ awaitTurn: false });
  await assert.rejects(cancellation.fail(), cancelled);
  assert.deepEqual(cancellation.notices, []);
  assert.deepEqual(cancellation.chat(), []);

  const stale = setup(timeout, 'SAND-E0402');
  await stale.send({ awaitTurn: false });
  stale.supersede();
  await assert.rejects(stale.fail(), timeout);
  assert.deepEqual(stale.notices, []);
  assert.deepEqual(stale.chat(), []);
});

test('an awaited turn returns the original error through the RPC', async () => {
  const turn = setup(timeout, 'SAND-E0402');
  const pending = turn.send({ awaitTurn: true });
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(turn.fail(), timeout);
  await assert.rejects(pending, timeout);
  assert.deepEqual(turn.notices, []);
});

test('a throwing tray subscriber does not replace the original turn error', async () => {
  const turn = setup(timeout, 'SAND-E0402', () => { throw new Error('Subscriber failed'); });
  await turn.send({ awaitTurn: false });
  await assert.rejects(turn.fail(), error => error === timeout);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(turn.logs.includes(`async turn failed: ${timeout.message}`));
  assert.equal(turn.summaries.at(-1).settlement.errorCode, 'SAND-E0402');
  assert.equal(turn.summaries.at(-1).running, false);
});

test('a failed turn leaves one message with the reason in the chat', async () => {
  const error = new Error('wrapped', { cause: new ModelRequestError('bad key sk-secret-12345 at http://10.0.0.1', { status: 401 }) });
  const turn = setup(error, 'SAND-E0499');
  await turn.send({ awaitTurn: false });
  await assert.rejects(turn.fail(), error);
  assert.equal(turn.chat().length, 1);
  assert.ok(turn.chat()[0].startsWith("⚠️ I couldn't reply this time. The model service rejected the configured key."));
  assert.match(turn.chat()[0], /```\nTime: .*\nBot: .*\nError: HTTP 401 · bad key \[redacted\] at http:/);
  assert.match(turn.notices[0].detail, /rejected the configured key/);
  assert.doesNotMatch(JSON.stringify([turn.entries, turn.notices]), /sk-secret/);
});

test('failure reasons follow the model error, the language and what was already sent', () => {
  const reason = (message, options, extra) => describeTurnFailure(new ModelRequestError(message, options), extra).reason;
  assert.equal(reason('x', { status: 404 }), 'missing');
  assert.equal(reason('x', { status: 429 }), 'busy');
  assert.equal(reason('x', { status: 502 }), 'down');
  assert.equal(reason('x', { status: 402 }), 'quota');
  assert.equal(reason('x', { code: 'length' }), 'length');
  assert.equal(reason('Model context window exceeded', { code: 'context_length_exceeded' }), 'context');
  assert.equal(reason('Conflicting model output item identity'), 'garbled');
  assert.equal(describeTurnFailure(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) })).reason, 'network');
  assert.equal(describeTurnFailure(new Error('x')).reason, 'unknown');
  const attempts = [{ model: 'm1', provider: 'P', error: 'HTTP 404', detail: 'gone' }, { model: 'm1', provider: 'P', error: 'HTTP 404', detail: 'gone' }, { model: 'm2', error: 'HTTP 503', detail: 'down' }];
  assert.equal(describeTurnFailure(Object.assign(new ModelRequestError('x', { status: 503 }), { modelAttempts: attempts }),
    { userText: '你好', partial: true, agentId: 'b', now: 0 }).text,
  '⚠️ 这次没有做完就中断了。模型服务暂时出了故障，请稍后再发一次。\n\n错误详情（可复制给管理员）：\n```\n' +
    '时间: 1970-01-01T00:00:00.000Z\nBot: b\n错误: m1（P） · HTTP 404 · gone\n错误: m2 · HTTP 503 · down\n```');
});

test('the same failure again adds no second message until something else happened', async () => {
  const turn = setup(new ModelRequestError('x', { status: 401 }));
  const again = async nonce => { await turn.send({ awaitTurn: false, clientNonce: nonce }); await assert.rejects(turn.fail()); };
  await again('a'); await again('b');
  assert.equal(turn.chat().length, 1);
  assert.equal(turn.notices.length, 2, 'the tray still counts it');
  turn.entries.push({ kind: 'send-message', id: 'reply', message: { type: 'text', content: 'A real answer' } });
  await again('c');
  assert.equal(turn.chat().length, 3);
});
