import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelSession } from '../runtime/model-session.mjs';
import { convertAnthropicMessages } from '../runtime/anthropic-messages.mjs';
import { messageCacheForScenario, scenarioForSessionOptions } from '../runtime/host-extensions.mjs';
import { currentRunScenario, runScenarioFromOptions, withRunScenario } from '../runtime/run-scenario.mjs';

function okSse() {
  const events = [
    { type: 'message_start', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'ok' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ];
  return new Response(events.map(value => `data: ${JSON.stringify(value)}\n\n`).join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const conversation = [
  { role: 'system', content: 'You are a Bot.' },
  ...Array.from({ length: 6 }, (_, i) => [
    { role: 'user', content: `question ${i}` },
    { role: 'assistant', content: `answer ${i}` },
  ]).flat(),
  { role: 'user', content: 'wake up' },
];
const tool = { name: 'send_message', description: 'send', parameters: { type: 'object', properties: {} } };
const marked = body => body.messages.flatMap(message => message.content).filter(block => block.cache_control).length;

test('the Harness requestSource and the recorded run give proactive and routine sessions their scenario', () => {
  // The Harness drops isProactiveCheckIn and keeps requestSource (2026-12-19: check-ins ran on the chat route).
  assert.equal(scenarioForSessionOptions({ requestSource: 'proactive' }, null), 'proactive');
  assert.equal(scenarioForSessionOptions({ requestSource: 'automation' }, null), 'automation');
  assert.equal(scenarioForSessionOptions({ requestSource: 'turn' }, null), null);
  assert.equal(scenarioForSessionOptions({ requestSource: 'event' }, null), null);
  // A summary, memory or subagent session inside a check-in keeps its own scenario.
  assert.equal(scenarioForSessionOptions({ requestSource: 'proactive', isSummarizationSession: true }), 'summarization');
  assert.equal(scenarioForSessionOptions({ requestSource: 'automation', isSubagent: true }), 'subagent');

  assert.equal(runScenarioFromOptions({ hidden: true, isProactiveCheckIn: true, requestSource: 'proactive' }), 'proactive');
  assert.equal(runScenarioFromOptions({ inAutomationRun: true, requestSource: 'event' }), 'automation');
  assert.equal(runScenarioFromOptions({ requestSource: 'turn' }), null);

  // A webhook routine says only 'event' to the session; the recorded run supplies 'automation'.
  withRunScenario({ inAutomationRun: true, requestSource: 'event' }, () => {
    assert.equal(scenarioForSessionOptions({ requestSource: 'event' }), 'automation');
    // A session of another run that inherited the context is not taken for the routine.
    assert.equal(currentRunScenario({ requestSource: 'turn' }), null);
    assert.equal(scenarioForSessionOptions({ requestSource: 'turn' }), null);
    // A plain run started inside clears it.
    withRunScenario({ requestSource: 'event' }, () => assert.equal(scenarioForSessionOptions({ requestSource: 'event' }), null));
  });
  assert.equal(scenarioForSessionOptions({ requestSource: 'event' }), null);
});

test('message caching is kept where a later request reads it back', () => {
  assert.equal(messageCacheForScenario(null), 'always');
  assert.equal(messageCacheForScenario('subagent'), 'always');
  assert.equal(messageCacheForScenario('automation'), 'always');
  assert.equal(messageCacheForScenario('proactive'), 'after-first');
  assert.equal(messageCacheForScenario('memoryExtraction'), 'after-first');
  assert.equal(messageCacheForScenario('summarization', { sameModelAsChat: true }), 'always');
  assert.equal(messageCacheForScenario('summarization', { sameModelAsChat: false }), 'after-first');
});

test('an uncached conversation still marks the system prompt', () => {
  const cached = convertAnthropicMessages(conversation, { hasTools: true });
  assert.ok(cached.messageBreakpoints > 0);
  const uncached = convertAnthropicMessages(conversation, { hasTools: true, cacheMessages: false });
  assert.equal(uncached.messageBreakpoints, 0);
  assert.equal(uncached.messages.flatMap(message => message.content).filter(block => block.cache_control).length, 0);
  assert.deepEqual(uncached.system.at(-1).cache_control, { type: 'ephemeral' });
});

test("messageCache 'after-first' leaves the first request of a session uncached, and only that one", async () => {
  const bodies = [];
  const session = createModelSession({ apiFormat: 'anthropic', baseUrl: 'https://api.example.com/v1', apiKey: 'k',
    model: 'claude-opus-5-5', messageCache: 'after-first',
    fetchImpl: async (_url, options) => { bodies.push(JSON.parse(options.body)); return okSse(); } });
  const executor = session.getExecutor(conversation);
  for (let i = 0; i < 2; i++) {
    const res = executor.stream({}, `inv-${i}`, [tool]);
    for await (const _ of res.fullStream) void _;
    await res.response;
  }
  assert.equal(bodies.length, 2);
  assert.equal(marked(bodies[0]), 0);
  assert.deepEqual(bodies[0].system.at(-1).cache_control, { type: 'ephemeral' });
  assert.deepEqual(bodies[0].tools.at(-1).cache_control, { type: 'ephemeral' });
  assert.ok(marked(bodies[1]) > 0);

  const always = [];
  const chat = createModelSession({ apiFormat: 'anthropic', baseUrl: 'https://api.example.com/v1', apiKey: 'k',
    model: 'claude-opus-5-5', fetchImpl: async (_url, options) => { always.push(JSON.parse(options.body)); return okSse(); } });
  const res = chat.getExecutor(conversation).stream({}, 'inv', [tool]);
  for await (const _ of res.fullStream) void _;
  assert.ok(marked(always[0]) > 0);

  assert.throws(() => createModelSession({ apiFormat: 'anthropic', model: 'm', messageCache: 'never' }), /messageCache/);
});
