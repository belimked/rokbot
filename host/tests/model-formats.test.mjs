import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelSession } from '../runtime/model-session.mjs';
import { rejectedOption, deletePath, reasoningOrigin, reasoningProviderOptions } from '../runtime/model-common.mjs';
import { anthropicCacheControl, anthropicEndpoint, anthropicOptions, anthropicUsage, convertAnthropicMessages, convertAnthropicTools } from '../runtime/anthropic-messages.mjs';
import { convertResponsesInput, responsesOptions } from '../runtime/openai-responses.mjs';
import { chatReasoning, convertChatMessages, maxTokensParameter } from '../runtime/openai-chat.mjs';
import { effortLevels, MAX_CATALOG_MODELS, MAX_POLICY_MODELS, validatePolicy } from '../runtime/model-policy.mjs';

const anthropicTag = model => ({ providerOptions: reasoningProviderOptions({ format: 'anthropic', model }) });
const responsesTag = (model, itemId) => ({ providerOptions: reasoningProviderOptions({ format: 'openai-responses', model, summarized: true, itemId }) });
const chatTag = model => ({ providerOptions: reasoningProviderOptions({ format: 'openai', model }) });

function sse(events, { done = false } = {}) {
  const text = events.map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + (done ? 'data: [DONE]\n\n' : '');
  return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream', 'x-request-id': 'req_1' } });
}
const failure = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } });

/** Run one session turn with scripted HTTP responses; returns stream parts, response and requests. */
async function turn(apiFormat, replies, { model = 'm', effort, messages, tools = [], efforts } = {}) {
  const requests = [];
  const session = createModelSession({ apiFormat, baseUrl: 'https://api.example.com/v1', apiKey: 'k', model,
    policy: efforts ? { models: [{ id: model, efforts }] } : undefined,
    fetchImpl: async (url, options) => { requests.push({ url, headers: options.headers, body: JSON.parse(options.body) }); return replies.shift()(); },
    selectRequest: async () => ({ model, effort }) });
  const result = session.getExecutor(messages ?? [{ role: 'user', content: 'Weather in Paris?' }]).stream({}, 'inv', tools);
  const parts = [];
  for await (const part of result.fullStream) parts.push(part);
  return { parts, response: await result.response, usage: await result.usage, requests };
}
const weatherTool = [{ name: 'get_weather', description: 'Weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } }];

// ---- Shared ---------------------------------------------------------------------------

test('rejected optional parameters are recognized from param or message', () => {
  assert.equal(rejectedOption({ status: 400, message: "Unsupported parameter: 'max_tokens' is not supported with this model." }, ['max_tokens', 'stream_options']), 'max_tokens');
  assert.equal(rejectedOption({ status: 400, message: 'bad', param: 'reasoning.summary' }, ['reasoning.summary', 'include']), 'reasoning.summary');
  assert.equal(rejectedOption({ status: 400, message: 'fallbacks: Extra inputs are not permitted' }, ['fallbacks']), 'fallbacks');
  assert.equal(rejectedOption({ status: 429, message: 'max_tokens' }, ['max_tokens']), undefined);
  const body = { reasoning: { summary: 'auto' }, include: [] };
  deletePath(body, 'reasoning.summary');
  assert.deepEqual(body, { include: [] });
});

test('effort reference levels include minimal and follow Claude generations', () => {
  assert.deepEqual(effortLevels('gpt-5'), ['minimal', 'low', 'medium', 'high']);
  assert.deepEqual(effortLevels('claude-opus-5-5'), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(effortLevels('claude-sonnet-5-5'), ['none', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(effortLevels('claude-opus-4-6'), ['none', 'low', 'medium', 'high', 'max']);
});

// ---- Anthropic Messages ---------------------------------------------------------------

test('anthropic endpoint accepts host, /v1 root and full messages URL', () => {
  assert.equal(anthropicEndpoint('https://llm.example.com'), 'https://llm.example.com/v1/messages');
  assert.equal(anthropicEndpoint('https://llm.example.com/v1/'), 'https://llm.example.com/v1/messages');
  assert.equal(anthropicEndpoint('https://llm.example.com/v1/messages'), 'https://llm.example.com/v1/messages');
  assert.equal(anthropicEndpoint('https://llm.example.com/v1', 'models'), 'https://llm.example.com/v1/models');
});

test('anthropic effort maps to each Claude generation', () => {
  assert.deepEqual(anthropicOptions('claude-opus-5-5', { effort: 'high' }), { max_tokens: 64000,
    thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: 'high' }, fallbacks: 'default' });
  assert.deepEqual(anthropicOptions('claude-opus-5-5', { effort: 'none' }).output_config, { effort: 'low' });
  assert.deepEqual(anthropicOptions('claude-sonnet-5-5', { effort: 'none' }).thinking, { type: 'between_tools' });
  assert.deepEqual(anthropicOptions('claude-opus-4-7', { effort: 'none' }).thinking, { type: 'disabled' });
  assert.deepEqual(anthropicOptions('claude-opus-4-6', { effort: 'xhigh' }).output_config, { effort: 'high' });
  assert.deepEqual(anthropicOptions('claude-opus-4-8', { effort: 'minimal' }).output_config, { effort: 'low' });
  const legacy = anthropicOptions('claude-sonnet-4-5-20250929', { effort: 'high' });
  assert.equal(legacy.thinking.type, 'enabled');
  assert.ok(legacy.thinking.budget_tokens < legacy.max_tokens);
  assert.equal(anthropicOptions('claude-haiku-4-5', {}).thinking, undefined);
  assert.equal(anthropicOptions('claude-opus-5-5', { maxTokens: 500_000 }).max_tokens, 128000);
});

test('anthropic history keeps tool results, screenshots, documents and only Anthropic thinking', () => {
  const { system, messages, replayedThinking } = convertAnthropicMessages([
    { role: 'system', content: 'Be helpful.' },
    { role: 'user', content: [{ type: 'text', text: 'Read this' }, { type: 'file', data: 'JVBERg==', mimeType: 'application/pdf', filename: 'a.pdf' }] },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'Need a screenshot.', signature: 'sig-1', ...anthropicTag('claude-opus-5-5') },
      { type: 'reasoning', text: 'GPT summary', signature: 'enc', ...responsesTag('gpt-5.5', 'rs_1') },
      { type: 'text', text: 'Checking.' },
      { type: 'tool-call', toolCallId: 'toolu_1', toolName: 'screenshot', args: {} },
    ] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'toolu_1', toolName: 'screenshot', result: undefined,
      experimental_content: [{ type: 'text', text: 'captured' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }] }] },
    { role: 'user', content: 'Thanks' },
  ]);
  assert.deepEqual(system, [{ type: 'text', text: 'Be helpful.', cache_control: { type: 'ephemeral' } }]);
  assert.equal(replayedThinking, true);
  assert.deepEqual(messages[0].content[1], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' }, title: 'a.pdf' });
  assert.deepEqual(messages[1].content.map(block => block.type), ['thinking', 'text', 'tool_use']);
  assert.equal(messages[2].content[0].type, 'tool_result');
  assert.deepEqual(messages[2].content[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } });
});

test('anthropic thinking without its signature strips every thinking block', () => {
  const { messages, replayedThinking } = convertAnthropicMessages([
    { role: 'user', content: 'a' },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'x', signature: 's', ...anthropicTag('claude-opus-5-5') }, { type: 'text', text: 'b' }] },
    { role: 'user', content: 'c' },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'y', ...anthropicTag('claude-opus-5-5') }, { type: 'text', text: 'd' }] },
    { role: 'user', content: 'e' },
  ]);
  assert.equal(replayedThinking, false);
  assert.ok(messages.every(item => item.content.every(block => block.type !== 'thinking')));
});

test('anthropic stream yields tagged reasoning, its signature, text, tool call and usage', async () => {
  const { parts, response, usage, requests } = await turn('anthropic', [() => sse([
    { type: 'message_start', message: { id: 'msg_1', model: 'claude-opus-5-5', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Use the tool.' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Checking.' } },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"city":"Paris"}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 42 } },
    { type: 'message_stop' },
  ])], { model: 'claude-opus-5-5', effort: 'high', tools: weatherTool });
  assert.equal(requests[0].url, 'https://api.example.com/v1/messages');
  assert.equal(requests[0].headers.get('x-api-key'), 'k');
  assert.equal(requests[0].body.output_config.effort, 'high');
  assert.deepEqual(parts.filter(part => part.type === 'reasoning').map(part => part.textDelta), ['Use the tool.']);
  assert.equal(parts.find(part => part.type === 'reasoning').providerOptions.cursor.modelName, 'claude-opus-5-5');
  assert.deepEqual(parts.find(part => part.type === 'reasoning-signature'), { type: 'reasoning-signature', signature: 'sig' });
  assert.deepEqual(parts.find(part => part.type === 'tool-call'), { type: 'tool-call', toolCallId: 'toolu_1', toolName: 'get_weather', args: { city: 'Paris' } });
  assert.equal(parts.at(-1).finishReason, 'tool-calls');
  const reasoning = response.messages[0].content[0];
  assert.equal(reasoning.signature, 'sig');
  assert.equal(reasoning.providerOptions.rokbot.format, 'anthropic');
  assert.deepEqual(usage, { promptTokens: 15, completionTokens: 42, totalTokens: 57 });
});

test('anthropic retries without rejected fallbacks and without stale thinking', async () => {
  const done = () => sse([{ type: 'message_start', message: { id: 'm', usage: {} } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'ok' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }]);
  const history = [{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'reasoning', text: 'x', signature: 's', ...anthropicTag('claude-opus-5-5') }, { type: 'text', text: 'b' }] }, { role: 'user', content: 'c' }];
  const { requests } = await turn('anthropic', [
    () => failure(400, { type: 'invalid_request_error', message: 'fallbacks: Extra inputs are not permitted' }),
    () => failure(400, { type: 'invalid_request_error', message: 'messages.1.content.0: Invalid `signature` in `thinking` block.' }),
    done,
  ], { model: 'claude-opus-5-5', messages: history });
  assert.equal(requests.length, 3);
  assert.equal(requests[1].body.fallbacks, undefined);
  assert.equal(requests[1].headers.get('anthropic-beta'), null);
  assert.ok(requests[1].body.messages[1].content.some(block => block.type === 'thinking'));
  assert.ok(requests[2].body.messages[1].content.every(block => block.type !== 'thinking'));
});

test('anthropic refusal and truncation surface as model errors', async () => {
  const end = reason => () => sse([{ type: 'message_start', message: { id: 'm', usage: {} } },
    { type: 'message_delta', delta: { stop_reason: reason, ...(reason === 'refusal' ? { stop_details: { category: 'cyber' } } : {}) }, usage: { output_tokens: 0 } }, { type: 'message_stop' }]);
  await assert.rejects(turn('anthropic', [end('refusal')]), /declined this request \(cyber\)/);
  await assert.rejects(turn('anthropic', [end('max_tokens')]), /max_tokens/);
});

// ---- OpenAI Responses -----------------------------------------------------------------

test('responses options request summaries and encrypted reasoning statelessly', () => {
  assert.deepEqual(responsesOptions('gpt-5.5', { effort: 'high' }), { store: false, parallel_tool_calls: true,
    reasoning: { effort: 'high', summary: 'auto' }, include: ['reasoning.encrypted_content'] });
  assert.deepEqual(responsesOptions('gpt-5.5', { effort: 'none' }).reasoning, { effort: 'none' });
  assert.equal(responsesOptions('gpt-4.1-mini', { efforts: ['none'] }).reasoning, undefined);
  assert.equal(responsesOptions('grok-4.7', { effort: 'minimal', maxTokens: 900 }).max_output_tokens, 900);
});

test('responses input keeps instructions, media, phase and own encrypted reasoning in order', () => {
  const { instructions, input, replayed } = convertResponsesInput([
    { role: 'system', content: 'Be helpful.' },
    { role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image', image: 'QUJD', mimeType: 'image/png' }] },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'Plan', signature: 'enc-1', ...responsesTag('gpt-5.5', 'rs_1') },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'screenshot', args: {} },
      { type: 'reasoning', text: 'Claude', signature: 'sig', ...anthropicTag('claude-opus-5-5') },
      { type: 'reasoning', text: 'Other model', signature: 'enc-2', ...responsesTag('gpt-6-sol', 'rs_2') },
      { type: 'text', text: 'Done', providerOptions: { rokbot: { phase: 'final_answer' } } },
    ] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: 'screenshot', result: 'ok',
      experimental_content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] }] },
    { role: 'system', content: 'Mid-conversation note' },
  ], { model: 'gpt-5.5' });
  assert.equal(instructions, 'Be helpful.');
  assert.equal(replayed, 1);
  assert.deepEqual(input[0].content[1], { type: 'input_image', image_url: 'data:image/png;base64,QUJD', detail: 'auto' });
  assert.deepEqual(input.slice(1, 4).map(item => item.type), ['reasoning', 'function_call', 'message']);
  assert.deepEqual(input[1], { type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: 'Plan' }], encrypted_content: 'enc-1' });
  assert.deepEqual(input[3], { type: 'message', role: 'assistant', content: 'Done', phase: 'final_answer' });
  assert.deepEqual(input[4].output, [{ type: 'input_text', text: 'ok' }, { type: 'input_image', image_url: 'data:image/png;base64,AAAA', detail: 'auto' }]);
  assert.deepEqual(input[5], { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'Mid-conversation note' }] });
  const legacy = convertResponsesInput([{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c', toolName: 't', result: 'ok',
    experimental_content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] }] }], { inlineToolImages: false });
  assert.deepEqual(legacy.input.map(item => item.type), ['function_call_output', 'message']);
});

test('responses skips malformed historical tool calls and their results', () => {
  const overLimitName = 'x'.repeat(129);
  const { input } = convertResponsesInput([
    { role: 'assistant', content: [
      { type: 'tool-call', toolCallId: 'empty_call', toolName: '', args: {} },
      { type: 'tool-call', toolCallId: 'bad_call', toolName: overLimitName, args: {} },
      { type: 'tool-call', toolCallId: 'good_call', toolName: 'get_weather', args: {} },
    ] },
    { role: 'tool', content: [
      { type: 'tool-result', toolCallId: 'empty_call', toolName: '', result: 'discarded' },
      { type: 'tool-result', toolCallId: 'bad_call', toolName: overLimitName, result: 'discarded' },
      { type: 'tool-result', toolCallId: 'good_call', toolName: 'get_weather', result: 'kept' },
    ] },
  ]);
  assert.deepEqual(input, [
    { type: 'function_call', call_id: 'good_call', name: 'get_weather', arguments: '{}' },
    { type: 'function_call_output', call_id: 'good_call', output: 'kept' },
  ]);
});

test('responses stream yields summarized reasoning, signature, text and tool calls in output order', async () => {
  const { parts, response, usage, requests } = await turn('openai-responses', [() => sse([
    { type: 'response.created', response: { id: 'resp_1', model: 'gpt-5.5' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'rs_1' } },
    { type: 'response.reasoning_summary_text.delta', output_index: 0, summary_index: 0, delta: 'Need weather.' },
    { type: 'response.reasoning_summary_text.delta', output_index: 0, summary_index: 1, delta: 'Call tool.' },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: 'Need weather.' }, { type: 'summary_text', text: 'Call tool.' }], encrypted_content: 'enc' } },
    { type: 'response.output_item.added', output_index: 1, item: { type: 'message', id: 'msg_1', phase: 'commentary' } },
    { type: 'response.output_text.delta', output_index: 1, delta: 'Checking.' },
    { type: 'response.output_item.done', output_index: 1, item: { type: 'message', id: 'msg_1', phase: 'commentary', content: [{ type: 'output_text', text: 'Checking.' }] } },
    { type: 'response.output_item.added', output_index: 2, item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'get_weather' } },
    { type: 'response.function_call_arguments.delta', output_index: 2, delta: '{"city":' },
    { type: 'response.function_call_arguments.delta', output_index: 2, delta: '"Paris"}' },
    { type: 'response.output_item.done', output_index: 2, item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'get_weather', arguments: '{"city":"Paris"}' } },
    { type: 'response.completed', response: { id: 'resp_1', model: 'gpt-5.5', status: 'completed',
      usage: { input_tokens: 20, input_tokens_details: { cached_tokens: 8 }, output_tokens: 30, output_tokens_details: { reasoning_tokens: 12 }, total_tokens: 50 } } },
  ])], { model: 'gpt-5.5', effort: 'xhigh', tools: weatherTool });
  assert.equal(requests[0].url, 'https://api.example.com/v1/responses');
  assert.equal(requests[0].headers.get('authorization'), 'Bearer k');
  assert.deepEqual(requests[0].body.reasoning, { effort: 'xhigh', summary: 'auto' });
  assert.equal(requests[0].body.store, false);
  assert.deepEqual(requests[0].body.tools[0], { type: 'function', name: 'get_weather', description: 'Weather', parameters: weatherTool[0].parameters, strict: false });
  assert.deepEqual(parts.filter(part => part.type === 'reasoning').map(part => part.textDelta), ['Need weather.', '\n\nCall tool.']);
  assert.equal(parts.find(part => part.type === 'reasoning').providerOptions.cursor.isAlreadySummarizedThinking, true);
  assert.deepEqual(parts.find(part => part.type === 'reasoning-signature'), { type: 'reasoning-signature', signature: 'enc' });
  const content = response.messages[0].content;
  assert.deepEqual(content.map(part => part.type), ['reasoning', 'text', 'tool-call']);
  assert.equal(content[0].text, 'Need weather.\n\nCall tool.');
  assert.equal(content[0].providerOptions.rokbot.itemId, 'rs_1');
  assert.equal(content[1].providerOptions.rokbot.phase, 'commentary');
  assert.deepEqual(content[2].args, { city: 'Paris' });
  assert.deepEqual(usage, { promptTokens: 20, completionTokens: 30, totalTokens: 50 });
});

test('responses incomplete and failed turns surface as model errors', async () => {
  await assert.rejects(turn('openai-responses', [() => sse([{ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }])]), /max_output_tokens/);
  await assert.rejects(turn('openai-responses', [() => sse([{ type: 'response.failed', response: { error: { code: 'context_length_exceeded', message: 'Your input exceeds the context window' } } }])]),
    error => error.code === 'context_length_exceeded');
});

test('responses rejects malformed model function names before persisting them', async () => {
  const invalidName = 'x'.repeat(129);
  await assert.rejects(turn('openai-responses', [() => sse([
    { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', call_id: 'call_1', name: invalidName } },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'function_call', call_id: 'call_1', name: invalidName, arguments: '{}' } },
    { type: 'response.completed', response: { id: 'r', usage: {} } },
  ])], { tools: weatherTool }), /invalid function name/);
});

test('responses retries without rejected summaries and stale encrypted reasoning', async () => {
  const done = () => sse([{ type: 'response.created', response: { id: 'r' } }, { type: 'response.output_text.delta', output_index: 0, delta: 'ok' },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'message', content: [{ type: 'output_text', text: 'ok' }] } },
    { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 1, output_tokens: 1 } } }]);
  const history = [{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'reasoning', text: 'x', signature: 'enc', ...responsesTag('gpt-5.5', 'rs') }, { type: 'text', text: 'b' }] }, { role: 'user', content: 'c' }];
  const { requests } = await turn('openai-responses', [
    () => failure(400, { message: 'The encrypted content for item rs could not be verified.', type: 'invalid_request_error' }),
    () => failure(400, { message: "Unsupported parameter: 'reasoning.summary'", param: 'reasoning.summary', type: 'invalid_request_error' }),
    done,
  ], { model: 'gpt-5.5', effort: 'high', messages: history });
  assert.equal(requests[0].body.input.filter(item => item.type === 'reasoning').length, 1);
  assert.equal(requests[1].body.input.filter(item => item.type === 'reasoning').length, 0);
  assert.deepEqual(requests[2].body.reasoning, { effort: 'high' });
});

// ---- OpenAI Chat Completions ----------------------------------------------------------

test('chat uses max_completion_tokens for OpenAI reasoning models and replays only its own reasoning', () => {
  assert.equal(maxTokensParameter('gpt-5.5'), 'max_completion_tokens');
  assert.equal(maxTokensParameter('deepseek-v4.1-flash'), 'max_tokens');
  assert.equal(maxTokensParameter('deepseek-v4.1-flash', new Set(['max_tokens'])), 'max_completion_tokens');
  const messages = convertChatMessages([
    { role: 'user', content: 'a' },
    { role: 'assistant', content: [{ type: 'reasoning', text: 'own', ...chatTag('deepseek-v4.1-flash') },
      { type: 'reasoning', text: 'claude', signature: 's', ...anthropicTag('claude-opus-5-5') }, { type: 'text', text: 'b' }] },
  ], { model: 'deepseek-v4.1-flash' });
  assert.equal(messages[1].reasoning_content, 'own');
});

test('chat skips malformed historical tool calls and their results', () => {
  const overLimitName = 'x'.repeat(129);
  const messages = convertChatMessages([
    { role: 'assistant', content: [
      { type: 'tool-call', toolCallId: 'empty_call', toolName: '', args: {} },
      { type: 'tool-call', toolCallId: 'bad_call', toolName: overLimitName, args: {} },
      { type: 'tool-call', toolCallId: 'good_call', toolName: 'get_weather', args: {} },
    ] },
    { role: 'tool', content: [
      { type: 'tool-result', toolCallId: 'empty_call', toolName: '', result: 'discarded' },
      { type: 'tool-result', toolCallId: 'bad_call', toolName: overLimitName, result: 'discarded' },
      { type: 'tool-result', toolCallId: 'good_call', toolName: 'get_weather', result: 'kept' },
    ] },
  ]);
  assert.deepEqual(messages, [
    { role: 'assistant', content: null, tool_calls: [{ id: 'good_call', type: 'function', function: { name: 'get_weather', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'good_call', content: 'kept' },
  ]);
});

test('chat reasoning: DeepSeek turns thinking off without reasoning_effort "none"', () => {
  assert.deepEqual(chatReasoning('deepseek-v4-flash', 'none'), { thinking: { type: 'disabled' } });
  assert.deepEqual(chatReasoning('deepseek-v4-flash', 'low'), { reasoning_effort: 'low', thinking: { type: 'enabled' } });
  assert.deepEqual(chatReasoning('gpt-fast', 'none'), { reasoning_effort: 'none' });
  assert.deepEqual(chatReasoning('deepseek-v4-flash', 'default'), {});
});

test('chat stream reads reasoning_content, reasoning and refusal deltas', async () => {
  const { parts, response, requests } = await turn('openai', [() => sse([
    { id: 'c1', model: 'deepseek-v4.1-flash', choices: [{ index: 0, delta: { reasoning_content: 'Think. ' } }] },
    { id: 'c1', choices: [{ index: 0, delta: { reasoning: 'More.' } }] },
    { id: 'c1', choices: [{ index: 0, delta: { content: 'Answer' } }] },
    { id: 'c1', choices: [{ index: 0, delta: { refusal: ' (partly declined)' }, finish_reason: 'stop' }] },
    { id: 'c1', choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } },
  ], { done: true })], { model: 'deepseek-v4.1-flash', effort: 'high' });
  assert.equal(requests[0].body.reasoning_effort, 'high');
  assert.deepEqual(requests[0].body.thinking, { type: 'enabled' });
  assert.deepEqual(parts.filter(part => part.type === 'reasoning').map(part => part.textDelta), ['Think. ', 'More.']);
  const content = response.messages[0].content;
  assert.equal(content[0].providerOptions.rokbot.format, 'openai');
  assert.equal(content[1].text, 'Answer (partly declined)');
});

test('chat rejects malformed model function names before persisting them', async () => {
  const invalidName = 'x'.repeat(129);
  await assert.rejects(turn('openai', [() => sse([
    { id: 'c', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: invalidName, arguments: '{}' } }] }, finish_reason: 'tool_calls' }], usage: {} },
  ], { done: true })], { tools: weatherTool }), /invalid function name/);
});

test('chat swaps the output limit parameter when the service rejects it', async () => {
  const done = () => sse([{ id: 'c', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }], { done: true });
  const requests = [];
  const session = createModelSession({ apiFormat: 'openai', baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'gpt-5.5',
    fetchImpl: async (url, options) => { requests.push(JSON.parse(options.body)); return requests.length === 1
      ? failure(400, { message: "Unsupported parameter: 'max_completion_tokens'", param: 'max_completion_tokens' }) : done(); } });
  const result = session.getExecutor([{ role: 'user', content: 'x' }]).stream({}, 'i', [], { maxTokens: 500 });
  for await (const part of result.fullStream) void part;
  assert.equal(requests[0].max_completion_tokens, 500);
  assert.equal(requests[1].max_tokens, 500);
  assert.equal(requests[1].max_completion_tokens, undefined);
});

// ---- Reasoning without readable text --------------------------------------------------

test('signed thinking without text is kept as a redacted part and replayed as thinking', async () => {
  const { parts, response } = await turn('anthropic', [() => sse([
    { type: 'message_start', message: { id: 'm', model: 'claude-opus-5-5', usage: {} } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig-empty' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'ok' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' },
  ])], { model: 'claude-opus-5-5' });
  assert.equal(parts.filter(part => part.type === 'reasoning').length, 0);
  const redacted = response.messages[0].content[0];
  assert.equal(redacted.type, 'redacted-reasoning');
  assert.equal(redacted.data, 'sig-empty');
  const { messages } = convertAnthropicMessages([{ role: 'user', content: 'a' }, { role: 'assistant', content: [redacted, { type: 'text', text: 'ok' }] }, { role: 'user', content: 'b' }]);
  assert.deepEqual(messages[1].content[0], { type: 'thinking', thinking: '', signature: 'sig-empty' });
});

test('encrypted reasoning without a summary is kept as a redacted part and replayed', async () => {
  const { parts, response } = await turn('openai-responses', [() => sse([
    { type: 'response.created', response: { id: 'r', model: 'gpt-5.5' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'rs_9' } },
    { type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'rs_9', summary: [], encrypted_content: 'enc-9' } },
    { type: 'response.output_text.delta', output_index: 1, delta: 'ok' },
    { type: 'response.output_item.done', output_index: 1, item: { type: 'message', content: [{ type: 'output_text', text: 'ok' }] } },
    { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 1, output_tokens: 1 } } },
  ])], { model: 'gpt-5.5', effort: 'high' });
  assert.equal(parts.find(part => part.type === 'redacted-reasoning').data, 'enc-9');
  const redacted = response.messages[0].content[0];
  assert.equal(redacted.type, 'redacted-reasoning');
  const { input } = convertResponsesInput([{ role: 'user', content: 'a' }, { role: 'assistant', content: [redacted, { type: 'text', text: 'ok' }] }], { model: 'gpt-5.5' });
  assert.deepEqual(input[1], { type: 'reasoning', id: 'rs_9', summary: [], encrypted_content: 'enc-9' });
});

test('validatePolicy accepts full fetched catalog up to MAX_CATALOG_MODELS and rejects over MAX_POLICY_MODELS', () => {
  const catalogModels = Array.from({ length: MAX_CATALOG_MODELS }, (_, index) => ({ id: `model-${index}`, efforts: [] }));
  const primary = catalogModels[0].id;
  const routes = {
    routine: { model: primary, effort: 'auto' },
    reasoning: { model: primary, effort: 'auto' },
    expert: { model: primary, effort: 'auto' },
  };
  const policy = validatePolicy({ mode: 'manual', effort: 'default', models: catalogModels, routes }, primary);
  assert.equal(policy.models.length, MAX_CATALOG_MODELS);

  const oversized = Array.from({ length: MAX_POLICY_MODELS + 1 }, (_, index) => ({ id: `model-${index}`, efforts: [] }));
  assert.throws(() => validatePolicy({ mode: 'manual', effort: 'default', models: oversized, routes }, primary), /Invalid model catalog/);
});

test('reasoningOrigin prefers providerOptions.rokbot and falls back to legacy providerOptions.grokbot', () => {
  assert.equal(reasoningOrigin({ providerOptions: { rokbot: { format: 'anthropic', model: 'm1' }, grokbot: { format: 'openai', model: 'old' } } }).format, 'anthropic');
  assert.deepEqual(reasoningOrigin({ providerOptions: { grokbot: { format: 'openai-responses', model: 'legacy-m', phase: 'commentary' } } }), {
    format: 'openai-responses', model: 'legacy-m', providerId: undefined, itemId: undefined,
    summarized: false, phase: 'commentary', emptyThinking: false,
  });
});

test('anthropic cache breakpoints skip thinking and injected system-message blocks and place a fixed early anchor', () => {
  const buildTurn = (n, extra = []) => {
    const msgs = [{ role: 'system', content: 'System prompt.' }];
    for (let i = 0; i < n; i++) {
      msgs.push({ role: 'user', content: `user-${i}` });
      if (i < n - 1) {
        msgs.push({ role: 'assistant', content: [
          { type: 'reasoning', text: `think-${i}`, signature: `sig-${i}`, ...anthropicTag('claude-opus-5-5') },
          { type: 'text', text: `reply-${i}` },
          { type: 'tool-call', toolCallId: `tc-${i}`, toolName: 'get_weather', args: { city: 'Paris' } },
        ] });
        msgs.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: `tc-${i}`, toolName: 'get_weather', result: `res-${i}` }] });
      }
    }
    return [...msgs, ...extra];
  };

  // Turn 3 with trailing thinking/redacted_thinking + tool_use: never places cache_control on thinking/redacted_thinking/tool_use.
  const trailingThinking = convertAnthropicMessages([
    { role: 'system', content: 'System prompt.' },
    { role: 'user', content: 'u0' },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'plan', signature: 'sig-0', ...anthropicTag('claude-opus-5-5') },
      { type: 'redacted-reasoning', data: 'red-0', ...anthropicTag('claude-opus-5-5') },
    ] },
  ], { hasTools: true });
  assert.deepEqual(trailingThinking.messages[1].content.map(b => b.cache_control), [undefined, undefined]);
  assert.deepEqual(trailingThinking.messages[0].content[0].cache_control, { type: 'ephemeral' });

  // Trailing injected <system-message> is skipped in favor of the preceding tool_result / text block.
  const withInjected = convertAnthropicMessages([
    ...buildTurn(4),
    { role: 'system', content: 'volatile reminder' },
  ], { hasTools: true });
  const lastMsgBlocks = withInjected.messages.at(-1).content;
  assert.equal(lastMsgBlocks.at(-1).text, '<system-message>\nvolatile reminder\n</system-message>');
  assert.equal(lastMsgBlocks.at(-1).cache_control, undefined);
  assert.deepEqual(lastMsgBlocks.at(-2).cache_control, { type: 'ephemeral' });

  // Across turns 4, 5, 6, the early anchor stays at the 4th user block and only the tail advances on new content.
  const countBreakpoints = res => [
    ...res.system,
    ...res.messages.flatMap(m => m.content),
  ].filter(b => b.cache_control).length;

  const anchorPositions = [];
  const tailPositions = [];
  for (const turns of [3, 4, 5]) {
    const res = convertAnthropicMessages(buildTurn(turns), { hasTools: true });
    const flat = res.messages.flatMap((m, mi) => m.content.map((b, bi) => ({ mi, bi, b })));
    const marked = flat.filter(x => x.b.cache_control);
    // All message breakpoints must be strictly on text or tool_result.
    for (const item of marked) assert.ok(['text', 'tool_result'].includes(item.b.type));
    assert.ok(countBreakpoints(res) + 1 <= 4, 'tools(1) + system(1) + messages <= 4');
    anchorPositions.push(marked[0] ? `${marked[0].mi}:${marked[0].bi}:${marked[0].b.text}` : null);
    tailPositions.push(marked.at(-1) ? `${marked.at(-1).mi}:${marked.at(-1).bi}:${marked.at(-1).b.text}` : null);
  }
  assert.equal(anchorPositions[0], anchorPositions[1]);
  assert.equal(anchorPositions[1], anchorPositions[2]);
  assert.notEqual(tailPositions[0], tailPositions[1]);
  assert.notEqual(tailPositions[1], tailPositions[2]);
  // At turn 5, tools(1) + system(1) + anchor(1) + tail(1) = 4 total breakpoints used.
  const turn5 = convertAnthropicMessages(buildTurn(5), { hasTools: true });
  assert.equal(countBreakpoints(turn5) + 1, 4);
});

test('anthropic request serialization is byte-identical across tool and schema key reorderings', async () => {
  const toolA = { name: 'alpha', description: 'A', parameters: { type: 'object', required: ['x'], properties: { x: { type: 'string' }, y: { type: 'number' } } } };
  const toolB = { name: 'zeta', description: 'Z', parameters: { properties: { b: { type: 'boolean' }, a: { type: 'string' } }, type: 'object' } };
  const toolBReordered = { name: 'zeta', description: 'Z', parameters: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'boolean' } } } };
  const toolAReordered = { name: 'alpha', description: 'A', parameters: { properties: { y: { type: 'number' }, x: { type: 'string' } }, type: 'object', required: ['x'] } };

  const msgs1 = [
    { role: 'system', content: 'Sys' },
    { role: 'user', content: 'u1' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'alpha', args: { y: 2, x: 'hi' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'alpha', result: 'ok' }] },
  ];
  const msgs2 = [
    { role: 'system', content: 'Sys' },
    { role: 'user', content: 'u1' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'alpha', args: { x: 'hi', y: 2 } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'alpha', result: 'ok' }] },
  ];

  const okSse = () => sse([
    { type: 'message_start', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'ok' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ]);

  const rawBodies = [];
  for (const [tools, messages] of [[[toolA, toolB], msgs1], [[toolBReordered, toolAReordered], msgs2]]) {
    const session = createModelSession({
      apiFormat: 'anthropic',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'k',
      model: 'claude-opus-5-5',
      fetchImpl: async (_url, options) => { rawBodies.push(options.body); return okSse(); },
    });
    const res = session.getExecutor(messages).stream({}, 'inv', tools);
    for await (const _ of res.fullStream) void _;
  }
  assert.equal(rawBodies[0], rawBodies[1]);
  const parsed = JSON.parse(rawBodies[0]);
  assert.deepEqual(parsed.tools.map(t => t.name), ['alpha', 'zeta']);
  assert.deepEqual(parsed.tools[1].cache_control, { type: 'ephemeral' });
});

test('anthropic cache_ttl defaults to 5m, supports explicit 1h, rejects unverified 1m, and logs ttl', async () => {
  assert.deepEqual(anthropicCacheControl(), { type: 'ephemeral' });
  assert.deepEqual(anthropicCacheControl({ env: { ROKBOT_ANTHROPIC_CACHE_TTL: '1h' } }), { type: 'ephemeral', ttl: '1h' });
  assert.deepEqual(anthropicCacheControl({ env: { ROKBOT_ANTHROPIC_CACHE_TTL: '1m' } }), { type: 'ephemeral' });
  assert.deepEqual(convertAnthropicTools(weatherTool, { cacheTtl: '1h' })[0].cache_control, { type: 'ephemeral', ttl: '1h' });

  const logs = [];
  const originalInfo = console.info;
  console.info = (...args) => logs.push(args.join(' '));
  try {
    const reply = () => sse([
      { type: 'message_start', message: { id: 'm1', model: 'claude-opus-5-5', usage: {
        input_tokens: 10,
        cache_read_input_tokens: 500,
        cache_creation_input_tokens: 200,
        cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 0 },
        output_tokens: 1,
      } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'ok' } },
      // Simulate proxy emitting 0s in message_delta while keeping output_tokens
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: {
        input_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
        output_tokens: 9,
      } },
      { type: 'message_stop' },
    ]);

    const requests = [];
    let recordedUsage;
    const session = createModelSession({
      apiFormat: 'anthropic',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'k',
      model: 'claude-opus-5-5',
      fetchImpl: async (_url, options) => { requests.push(JSON.parse(options.body)); return reply(); },
      selectRequest: async () => ({ model: 'claude-opus-5-5', requestOptions: { cache_ttl: '1h' } }),
      onUsage: async u => { recordedUsage = u; },
    });
    const result = session.getExecutor([{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }]).stream({}, 'inv', weatherTool);
    for await (const _ of result.fullStream) void _;
    const ext = await result.extendedUsage;
    assert.deepEqual(requests[0].tools[0].cache_control, { type: 'ephemeral', ttl: '1h' });
    assert.deepEqual(requests[0].system[0].cache_control, { type: 'ephemeral', ttl: '1h' });
    assert.deepEqual(requests[0].messages[0].content[0].cache_control, { type: 'ephemeral', ttl: '1h' });
    assert.ok(logs.some(line => line.includes('[anthropic-messages]') && line.includes('ttl=1h') && line.includes('breakpoints=3')));
    assert.equal(ext.cacheWriteTokens, 200);
    assert.equal(ext.cacheReadTokens, 500);
    assert.equal(recordedUsage.raw.cache_creation_input_tokens, 200);
  } finally {
    console.info = originalInfo;
  }
});

test('chat session reports Magpie prompt_tokens_details.cache_write_tokens as cache write tokens', async () => {
  for (const [details, read, write] of [[{ cache_write_tokens: 11195, cached_tokens: 0 }, 0, 11195],
    [{ cache_write_tokens: 0, cached_tokens: 11195 }, 11195, 0]]) {
    const session = createModelSession({ apiFormat: 'openai', baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm',
      fetchImpl: async () => sse([
        { id: 'c1', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] },
        { id: 'c1', choices: [], usage: { prompt_tokens: 11199, completion_tokens: 2, total_tokens: 11201, prompt_tokens_details: details } },
      ], { done: true }) });
    const result = session.getExecutor([{ role: 'user', content: 'hi' }]).stream({}, 'inv', []);
    for await (const _ of result.fullStream) void _;
    const ext = await result.extendedUsage;
    assert.deepEqual({ input: ext.inputTokens, read: ext.cacheReadTokens, write: ext.cacheWriteTokens }, { input: 11199, read, write });
    assert.equal((await result.usage).promptTokens, 11199);
  }
});

test('chat replays reasoning_content only for the active turn after the last user message', () => {
  const messages = convertChatMessages([
    { role: 'user', content: 'first task' },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'old turn thought', ...chatTag('deepseek-v4.1-flash') },
      { type: 'tool-call', toolCallId: 'call_old', toolName: 'get_weather', args: { city: 'Paris' } },
    ] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_old', toolName: 'get_weather', result: 'sunny' }] },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'old final thought', ...chatTag('deepseek-v4.1-flash') },
      { type: 'text', text: 'Sunny in Paris.' },
    ] },
    { role: 'user', content: 'second task' },
    { role: 'assistant', content: [
      { type: 'reasoning', text: 'active loop thought', ...chatTag('deepseek-v4.1-flash') },
      { type: 'tool-call', toolCallId: 'call_new', toolName: 'get_weather', args: { city: 'Tokyo' } },
    ] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_new', toolName: 'get_weather', result: 'rainy' }] },
  ], { model: 'deepseek-v4.1-flash' });

  const assistants = messages.filter(m => m.role === 'assistant');
  assert.equal(assistants.length, 3);
  assert.equal(assistants[0].reasoning_content, undefined);
  assert.equal(assistants[1].reasoning_content, undefined);
  assert.equal(assistants[2].reasoning_content, 'active loop thought');
});

test('chat session normalizes uncached-only prompt_tokens when cached_tokens exceeds prompt_tokens', async () => {
  const session = createModelSession({
    apiFormat: 'openai',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'k',
    model: 'deepseek-v4.1-flash',
    fetchImpl: async () => sse([
      { id: 'c1', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] },
      { id: 'c1', choices: [], usage: {
        prompt_tokens: 556,
        completion_tokens: 162,
        total_tokens: 718,
        prompt_tokens_details: { cached_tokens: 130_688 },
      } },
    ], { done: true }),
  });
  const result = session.getExecutor([{ role: 'user', content: 'hi' }]).stream({}, 'inv', []);
  for await (const _ of result.fullStream) void _;
  const usage = await result.usage;
  const ext = await result.extendedUsage;
  assert.equal(usage.promptTokens, 131_244);
  assert.equal(usage.totalTokens, 131_406);
  assert.equal(ext.inputTokens, 131_244);
  assert.equal(ext.cacheReadTokens, 130_688);
});

test('createModelSession records ttftMs and decode generationMs on multi-chunk text and tool streams, and omits generationMs for 1-chunk streams', async () => {
  const timedSse = chunks => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        for (const { delayMs, event } of chunks) {
          if (delayMs) await new Promise(r => setTimeout(r, delayMs));
          const line = event === '[DONE]' ? 'data: [DONE]\n\n' : `data: ${JSON.stringify(event)}\n\n`;
          controller.enqueue(encoder.encode(line));
        }
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream', 'x-request-id': 'req_ttft' } });
  };

  // Multi-chunk text stream: TTFT ~ 30ms, decode generationMs >= 20ms, total durationMs >= ttftMs + generationMs
  let usageMulti;
  const multiDone = new Promise(resolve => {
    const session = createModelSession({
      apiFormat: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'k',
      model: 'm-stream',
      fetchImpl: async () => timedSse([
        { delayMs: 30, event: { id: 'c1', choices: [{ index: 0, delta: { content: 'Hello ' } }] } },
        { delayMs: 30, event: { id: 'c1', choices: [{ index: 0, delta: { content: 'world' }, finish_reason: 'stop' }] } },
        { delayMs: 0, event: { id: 'c1', choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } } },
        { delayMs: 0, event: '[DONE]' },
      ]),
      onUsage: u => { usageMulti = u; resolve(); },
    });
    void (async () => {
      const res = session.getExecutor([{ role: 'user', content: 'hi' }]).stream({}, 'inv-m', []);
      for await (const _ of res.fullStream) void _;
    })();
  });
  await multiDone;
  assert.ok(Number.isFinite(usageMulti.ttftMs) && usageMulti.ttftMs >= 15, `expected ttftMs >= 15, got ${usageMulti.ttftMs}`);
  assert.ok(Number.isFinite(usageMulti.generationMs) && usageMulti.generationMs >= 15, `expected generationMs >= 15, got ${usageMulti.generationMs}`);
  assert.ok(usageMulti.durationMs >= usageMulti.ttftMs + usageMulti.generationMs - 2);

  // Pure tool-call stream with 2+ deltas also captures ttftMs & generationMs
  let usageTool;
  const toolDone = new Promise(resolve => {
    const session = createModelSession({
      apiFormat: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'k',
      model: 'm-tool',
      fetchImpl: async () => timedSse([
        { delayMs: 20, event: { id: 'c2', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'get_weather', arguments: '' } }] } }] } },
        { delayMs: 25, event: { id: 'c2', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"city":"Paris"}' } }] }, finish_reason: 'tool_calls' }] } },
        { delayMs: 0, event: { id: 'c2', choices: [], usage: { prompt_tokens: 50, completion_tokens: 10, total_tokens: 60 } } },
        { delayMs: 0, event: '[DONE]' },
      ]),
      onUsage: u => { usageTool = u; resolve(); },
    });
    void (async () => {
      const res = session.getExecutor([{ role: 'user', content: 'weather' }]).stream({}, 'inv-t', weatherTool);
      for await (const _ of res.fullStream) void _;
    })();
  });
  await toolDone;
  assert.ok(Number.isFinite(usageTool.ttftMs) && usageTool.ttftMs >= 10);
  assert.ok(Number.isFinite(usageTool.generationMs) && usageTool.generationMs >= 15);

  // Single-chunk stream: records ttftMs, omits generationMs so decode TPS isn't inflated by 1ms burst
  let usageSingle;
  const singleDone = new Promise(resolve => {
    const session = createModelSession({
      apiFormat: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'k',
      model: 'm-single',
      fetchImpl: async () => sse([
        { id: 'c3', choices: [{ index: 0, delta: { content: 'only one chunk' }, finish_reason: 'stop' }] },
        { id: 'c3', choices: [], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
      ], { done: true }),
      onUsage: u => { usageSingle = u; resolve(); },
    });
    void (async () => {
      const res = session.getExecutor([{ role: 'user', content: 'hi' }]).stream({}, 'inv-s', []);
      for await (const _ of res.fullStream) void _;
    })();
  });
  await singleDone;
  assert.ok(Number.isFinite(usageSingle.ttftMs));
  assert.equal(usageSingle.generationMs, undefined);
});
