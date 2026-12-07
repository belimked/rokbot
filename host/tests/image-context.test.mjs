import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OMITTED_IMAGE_NOTE,
  estimateImageTokens,
  optimizeMessageImages,
  pruneHistoricalImages,
  readImageDimensions,
  resetImageCache,
} from '../runtime/image-context.mjs';
import { createModelSession } from '../runtime/model-session.mjs';
import { catalogContextPolicy } from '../runtime/model-policy.mjs';

function makeImageConversation(count, { tailOnly = false } = {}) {
  const messages = [];
  if (tailOnly) {
    messages.push({ role: 'user', content: 'start' });
    messages.push({ role: 'assistant', content: [{ type: 'text', text: 'ready' }] });
    messages.push({
      role: 'user',
      content: Array.from({ length: count }, (_, idx) => ({
        type: 'image',
        image: Buffer.from(`img-${idx}`).toString('base64'),
        mimeType: 'image/png',
      })),
    });
    return messages;
  }

  for (let i = 0; i < count; i++) {
    if (i % 3 === 0) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: `turn ${i}` },
          { type: 'image', image: Buffer.from(`img-${i}`).toString('base64'), mimeType: 'image/png' },
        ],
      });
    } else if (i % 3 === 1) {
      messages.push({
        role: 'user',
        content: [
          { type: 'file', data: `data:image/png;base64,${Buffer.from(`img-${i}`).toString('base64')}`, mimeType: 'image/png' },
        ],
      });
    } else {
      messages.push({
        role: 'tool',
        content: [{
          type: 'tool-result',
          toolCallId: `call_${i}`,
          toolName: 'Screenshot',
          result: 'ok',
          experimental_content: [
            { type: 'image', data: Buffer.from(`img-${i}`).toString('base64'), mimeType: 'image/png' },
          ],
        }],
      });
    }
    if (i < count - 1) {
      messages.push({ role: 'assistant', content: [{ type: 'text', text: `ack ${i}` }] });
    }
  }
  return messages;
}

function makeUserImageConversation(count) {
  const messages = [];
  for (let i = 0; i < count; i++) {
    if (i % 2 === 0) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: `turn ${i}` },
          { type: 'image', image: Buffer.from(`img-${i}`).toString('base64'), mimeType: 'image/png' },
        ],
      });
    } else {
      messages.push({
        role: 'user',
        content: [
          { type: 'file', data: `data:image/png;base64,${Buffer.from(`img-${i}`).toString('base64')}`, mimeType: 'image/png' },
        ],
      });
    }
    if (i < count - 1) {
      messages.push({ role: 'assistant', content: [{ type: 'text', text: `ack ${i}` }] });
    }
  }
  return messages;
}

function makeToolImageConversation(count) {
  const messages = [{ role: 'user', content: 'start browsing' }];
  for (let i = 0; i < count; i++) {
    messages.push({
      role: 'assistant',
      content: [{ type: 'tool-call', toolCallId: `call_${i}`, toolName: 'Screenshot', args: {} }],
    });
    messages.push({
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: `call_${i}`,
        toolName: 'Screenshot',
        result: 'ok',
        experimental_content: [
          { type: 'image', data: Buffer.from(`shot-${i}`).toString('base64'), mimeType: 'image/png' },
        ],
      }],
    });
  }
  return messages;
}

function countImages(messages) {
  let kept = 0, omitted = 0;
  for (const m of messages) {
    if (!Array.isArray(m.content)) continue;
    for (const p of m.content) {
      if (p.type === 'image' || p.type === 'file') kept++;
      if (p.type === 'text' && p.text === OMITTED_IMAGE_NOTE) omitted++;
      if (p.type === 'tool-result' && Array.isArray(p.experimental_content)) {
        for (const e of p.experimental_content) {
          if (e.type === 'image') kept++;
          if (e.type === 'text' && e.text === OMITTED_IMAGE_NOTE) omitted++;
        }
      }
    }
  }
  return { kept, omitted };
}

test('pruneHistoricalImages uses separate step-function batches for user images vs tool screenshots', () => {
  // User-only conversation: minKeep = 2, batchSize = 2
  for (let n = 1; n <= 4; n++) {
    const msgs = makeUserImageConversation(n);
    const pruned = pruneHistoricalImages(msgs);
    assert.equal(pruned, msgs, `user n=${n} should not evict`);
    assert.deepEqual(countImages(pruned), { kept: n, omitted: 0 });
  }

  const orig5 = makeUserImageConversation(5);
  const snapshot = structuredClone(orig5);
  const pruned5 = pruneHistoricalImages(orig5);
  assert.deepEqual(orig5, snapshot, 'input must not be mutated');
  assert.deepEqual(countImages(pruned5), { kept: 3, omitted: 2 });

  const pruned6 = pruneHistoricalImages(makeUserImageConversation(6));
  const pruned7 = pruneHistoricalImages(makeUserImageConversation(7));
  assert.deepEqual(countImages(pruned6), { kept: 2, omitted: 4 });
  assert.deepEqual(countImages(pruned7), { kept: 3, omitted: 4 });
  assert.deepEqual(
    pruned7.slice(0, pruned6.length),
    pruned6,
    'user prefix must stay identical from 6 to 7 images to preserve KV cache',
  );

  // Tool-only screenshot conversation: toolKeepMin = 1, toolBatchSize = 2
  for (let n = 1; n <= 3; n++) {
    const msgs = makeToolImageConversation(n);
    assert.equal(pruneHistoricalImages(msgs), msgs, `tool n=${n} should not evict`);
  }
  const tool4 = pruneHistoricalImages(makeToolImageConversation(4));
  const tool5 = pruneHistoricalImages(makeToolImageConversation(5));
  const tool6 = pruneHistoricalImages(makeToolImageConversation(6));
  assert.deepEqual(countImages(tool4), { kept: 2, omitted: 2 });
  assert.deepEqual(countImages(tool5), { kept: 1, omitted: 4 });
  assert.deepEqual(countImages(tool6), { kept: 2, omitted: 4 });
  assert.deepEqual(tool6.slice(0, tool5.length), tool5, 'tool prefix must stay identical from 5 to 6 screenshots');

  // Mixed conversation: tool screenshots drop independently without prematurely dropping user images
  const mixed = [
    ...makeUserImageConversation(2),
    { role: 'assistant', content: [{ type: 'text', text: 'checking screen' }] },
    ...makeToolImageConversation(4).slice(1),
  ];
  const prunedMixed = pruneHistoricalImages(mixed, { staleTurns: 0 });
  // 2 user images stay kept (no user stale sweep because staleTurns=0), 2 of 4 tool screenshots evicted
  assert.deepEqual(countImages(prunedMixed), { kept: 4, omitted: 2 });
});

test('pruneHistoricalImages atomically sweeps stale user images (3 turns) and tool screenshots (2 turns)', () => {
  const withTrailingTurns = (baseMessages, assistantTurns) => {
    const msgs = [...baseMessages, { role: 'assistant', content: [{ type: 'text', text: 'ack last image' }] }];
    for (let i = 0; i < assistantTurns - 1; i++) {
      msgs.push({ role: 'user', content: `follow-up ${i}` });
      msgs.push({ role: 'assistant', content: [{ type: 'text', text: `reply ${i}` }] });
    }
    return msgs;
  };

  // User images: 2 assistant turns (< 3) kept; 3 assistant turns (>= 3) swept
  const userTwoTurns = withTrailingTurns(makeUserImageConversation(2), 2);
  assert.equal(pruneHistoricalImages(userTwoTurns), userTwoTurns);
  assert.deepEqual(countImages(userTwoTurns), { kept: 2, omitted: 0 });

  const userThreeTurns = withTrailingTurns(makeUserImageConversation(2), 3);
  const sweptUser = pruneHistoricalImages(userThreeTurns);
  assert.deepEqual(countImages(sweptUser), { kept: 0, omitted: 2 });

  // staleTurns: 0 disables stale-turn eviction
  assert.equal(pruneHistoricalImages(userThreeTurns, { staleTurns: 0 }), userThreeTurns);

  // Tool screenshots: 1 assistant turn (< 2) kept; 2 assistant turns (>= 2) swept
  const toolOneTurn = withTrailingTurns(makeToolImageConversation(1), 1);
  assert.equal(pruneHistoricalImages(toolOneTurn), toolOneTurn);
  const toolTwoTurns = withTrailingTurns(makeToolImageConversation(1), 2);
  assert.deepEqual(countImages(pruneHistoricalImages(toolTwoTurns)), { kept: 0, omitted: 1 });

  // An image in the current turn after lastAssistantIndex is never evicted,
  // and previously swept historical images stay evicted to preserve the KV cache prefix.
  const withCurrentTurnImage = [
    ...userThreeTurns,
    { role: 'user', content: [{ type: 'image', image: Buffer.from('new').toString('base64'), mimeType: 'image/png' }] },
  ];
  const prunedWithCurrent = pruneHistoricalImages(withCurrentTurnImage);
  assert.deepEqual(countImages(prunedWithCurrent), { kept: 1, omitted: 2 });
  assert.deepEqual(prunedWithCurrent.slice(0, sweptUser.length), sweptUser);

  const afterNextReply = [
    ...withCurrentTurnImage,
    { role: 'assistant', content: [{ type: 'text', text: 'saw new image' }] },
  ];
  assert.deepEqual(countImages(pruneHistoricalImages(afterNextReply)), { kept: 1, omitted: 2 });
});

test('pruneHistoricalImages never evicts images from the current turn after the last assistant message', () => {
  const msgs = makeImageConversation(10, { tailOnly: true });
  const pruned = pruneHistoricalImages(msgs);
  assert.deepEqual(countImages(pruned), { kept: 10, omitted: 0 });
});

test('readImageDimensions and estimateImageTokens handle PNG, GIF, JPEG, WebP, and invalid inputs', () => {
  // PNG 2000x1500
  const png = Buffer.alloc(24, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.write('IHDR', 12, 'ascii');
  png.writeUInt32BE(2000, 16);
  png.writeUInt32BE(1500, 20);
  assert.deepEqual(readImageDimensions(png), { width: 2000, height: 1500 });
  assert.equal(estimateImageTokens(png), Math.ceil((2000 * 1500) / 750));

  // GIF 800x600
  const gif = Buffer.alloc(10, 0);
  gif.write('GIF89a', 0, 'ascii');
  gif.writeUInt16LE(800, 6);
  gif.writeUInt16LE(600, 8);
  assert.deepEqual(readImageDimensions(gif), { width: 800, height: 600 });
  assert.equal(estimateImageTokens(gif), 1024);

  // JPEG SOF0 1600x900
  const jpeg = Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    0x03, 0x84, // height 900
    0x06, 0x40, // width 1600
    0x03, 0x01, 0x11, 0x00,
  ]);
  assert.deepEqual(readImageDimensions(jpeg), { width: 1600, height: 900 });

  // WebP VP8X 1280x720
  const webp = Buffer.alloc(30, 0);
  webp.write('RIFF', 0, 'ascii');
  webp.write('WEBP', 8, 'ascii');
  webp.write('VP8X', 12, 'ascii');
  webp.writeUIntLE(1280 - 1, 24, 3);
  webp.writeUIntLE(720 - 1, 27, 3);
  assert.deepEqual(readImageDimensions(webp), { width: 1280, height: 720 });

  // Invalid / truncated
  assert.equal(readImageDimensions(Buffer.from('not-an-image')), null);
  assert.equal(estimateImageTokens(Buffer.from('not-an-image')), 1024);
});

test('optimizeMessageImages leaves current-turn images uncompressed and compresses only historical turns by default', async () => {
  resetImageCache();
  const largePng = Buffer.alloc(120 * 1024, 0x43);
  const largeB64 = largePng.toString('base64');
  const currentUserPng = Buffer.alloc(140 * 1024, 0x44);
  const currentUserB64 = currentUserPng.toString('base64');
  const toolShotPng = Buffer.alloc(130 * 1024, 0x45);
  const toolShotB64 = toolShotPng.toString('base64');

  let calls = 0;
  const compressImage = async (bytes) => {
    calls++;
    return {
      bytes: Buffer.from(`compressed-${bytes.length}`),
      mimeType: 'image/jpeg',
      origWidth: 1920,
      origHeight: 1080,
      width: 1024,
      height: 576,
    };
  };

  // 1) Single-turn user image stays uncompressed
  const singleTurn = [
    { role: 'user', content: [{ type: 'image', image: currentUserB64, mimeType: 'image/png' }] },
  ];
  const singleOut = await optimizeMessageImages(singleTurn, { compressImage });
  assert.equal(calls, 0);
  assert.equal(singleOut[0].content[0].mimeType, 'image/png');
  assert.equal(singleOut[0].content[0].image, currentUserB64);

  // 2) Consecutive trailing user messages belong to the current turn and stay uncompressed
  const consecutiveUser = [
    { role: 'user', content: [{ type: 'image', image: currentUserB64, mimeType: 'image/png' }] },
    { role: 'user', content: [{ type: 'image', image: largeB64, mimeType: 'image/png' }] },
  ];
  const consecutiveOut = await optimizeMessageImages(consecutiveUser, { compressImage });
  assert.equal(calls, 0);
  assert.equal(consecutiveOut[0].content[0].image, currentUserB64);
  assert.equal(consecutiveOut[1].content[0].image, largeB64);

  // 3) Active tool loop for current user turn: user image + unseen tool screenshot stay uncompressed
  const toolLoop = [
    { role: 'user', content: [{ type: 'image', image: currentUserB64, mimeType: 'image/png' }] },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'Screenshot', args: {} }] },
    {
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'Screenshot',
        result: 'ok',
        experimental_content: [{ type: 'image', data: toolShotB64, mimeType: 'image/png' }],
      }],
    },
  ];
  const toolLoopOut = await optimizeMessageImages(toolLoop, { compressImage });
  assert.equal(calls, 0);
  assert.equal(toolLoopOut[0].content[0].image, currentUserB64);
  assert.equal(toolLoopOut[2].content[0].experimental_content[0].data, toolShotB64);

  // 4) Follow-up turn: historical user image + historical tool screenshot ARE compressed,
  // while current-turn user image stays uncompressed
  const followUp = [
    { role: 'user', content: [{ type: 'image', image: largeB64, mimeType: 'image/png' }] },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'Screenshot', args: {} }] },
    {
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'Screenshot',
        result: 'ok',
        experimental_content: [{ type: 'image', data: toolShotB64, mimeType: 'image/png' }],
      }],
    },
    { role: 'assistant', content: [{ type: 'text', text: 'here is what I found' }] },
    { role: 'user', content: [{ type: 'image', image: currentUserB64, mimeType: 'image/png' }] },
  ];
  const followUpOut = await optimizeMessageImages(followUp, { compressImage });
  assert.equal(calls, 2);
  assert.equal(followUpOut[0].content[0].mimeType, 'image/jpeg');
  assert.equal(followUpOut[2].content[0].experimental_content[0].mimeType, 'image/jpeg');
  assert.equal(followUpOut[4].content[0].mimeType, 'image/png');
  assert.equal(followUpOut[4].content[0].image, currentUserB64);

  // 5) Opt-in via compressCurrentTurn: true or ROKBOT_IMAGE_COMPRESS_CURRENT=1 compresses current-turn images
  resetImageCache();
  calls = 0;
  const optInOut = await optimizeMessageImages(toolLoop, { compressImage, compressCurrentTurn: true });
  assert.equal(calls, 2);
  assert.equal(optInOut[0].content[0].mimeType, 'image/jpeg');
  assert.equal(optInOut[2].content[0].experimental_content[0].mimeType, 'image/jpeg');

  resetImageCache();
  calls = 0;
  const prevEnv = process.env.ROKBOT_IMAGE_COMPRESS_CURRENT;
  process.env.ROKBOT_IMAGE_COMPRESS_CURRENT = '1';
  try {
    const envOptInOut = await optimizeMessageImages(singleTurn, { compressImage });
    assert.equal(calls, 1);
    assert.equal(envOptInOut[0].content[0].mimeType, 'image/jpeg');
  } finally {
    if (prevEnv === undefined) delete process.env.ROKBOT_IMAGE_COMPRESS_CURRENT;
    else process.env.ROKBOT_IMAGE_COMPRESS_CURRENT = prevEnv;
  }
});

test('optimizeMessageImages compresses small-byte high-res PNGs in historical turns and skips current turn', async () => {
  resetImageCache();
  // Small byte length (< 48KB) but high resolution (2000x1500) in PNG IHDR header
  const smallHighResPng = Buffer.alloc(12 * 1024, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(smallHighResPng, 0);
  smallHighResPng.write('IHDR', 12, 'ascii');
  smallHighResPng.writeUInt32BE(2000, 16);
  smallHighResPng.writeUInt32BE(1500, 20);
  const currentHighResPng = Buffer.from(smallHighResPng);
  currentHighResPng[currentHighResPng.length - 1] = 0x99;

  let calls = 0;
  const compressImage = async () => {
    calls++;
    return {
      bytes: Buffer.alloc(20 * 1024, 0x77), // larger bytes than 12KB raw, but downscaled & <= 160KB
      mimeType: 'image/jpeg',
      origWidth: 2000,
      origHeight: 1500,
      width: 1024,
      height: 768,
    };
  };

  const msgs = [
    { role: 'user', content: [{ type: 'image', image: smallHighResPng.toString('base64'), mimeType: 'image/png' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'seen' }] },
    { role: 'user', content: [{ type: 'image', image: currentHighResPng.toString('base64'), mimeType: 'image/png' }] },
  ];
  const out = await optimizeMessageImages(msgs, { compressImage });
  assert.equal(calls, 1, 'historical high-res PNG below 48KB must be resized while current turn stays untouched');
  assert.equal(out[0].content[0].mimeType, 'image/jpeg');
  assert.equal(out[2].content[0].mimeType, 'image/png');
  assert.equal(out[2].content[0].image, currentHighResPng.toString('base64'));
});

test('optimizeMessageImages compresses historical images >= 48KB and forwards maxImageBytes option/env', async () => {
  resetImageCache();
  const mediumPng = Buffer.alloc(50 * 1024, 0x42);
  const currentPng = Buffer.alloc(50 * 1024, 0x43);
  const seen = [];
  const compressImage = async (bytes, opts) => {
    seen.push({ len: bytes.length, maxImageBytes: opts.maxImageBytes });
    return { bytes: Buffer.from('small-jpeg'), mimeType: 'image/jpeg' };
  };
  const msgs = [
    { role: 'user', content: [{ type: 'image', image: mediumPng.toString('base64'), mimeType: 'image/png' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    { role: 'user', content: [{ type: 'image', image: currentPng.toString('base64'), mimeType: 'image/png' }] },
  ];
  const out = await optimizeMessageImages(msgs, { compressImage, maxImageBytes: 120_000 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].len, mediumPng.length);
  assert.equal(seen[0].maxImageBytes, 120_000);
  assert.equal(out[0].content[0].mimeType, 'image/jpeg');
  assert.equal(out[2].content[0].mimeType, 'image/png');

  const prevEnv = process.env.ROKBOT_IMAGE_MAX_BYTES;
  process.env.ROKBOT_IMAGE_MAX_BYTES = '90000';
  try {
    await optimizeMessageImages(msgs, { compressImage });
    assert.equal(seen.length, 2);
    assert.equal(seen[1].maxImageBytes, 90_000);
  } finally {
    if (prevEnv === undefined) delete process.env.ROKBOT_IMAGE_MAX_BYTES;
    else process.env.ROKBOT_IMAGE_MAX_BYTES = prevEnv;
  }
});

test('optimizeMessageImages compresses historical images, hits SHA-256 cache, skips tiny/remote/errors cleanly', async () => {
  resetImageCache();
  const largePng = Buffer.alloc(120 * 1024, 0x41);
  const largeB64 = largePng.toString('base64');
  const currentPng = Buffer.alloc(120 * 1024, 0x42);
  const currentB64 = currentPng.toString('base64');
  const smallB64 = Buffer.from('AAAA').toString('base64');
  let calls = 0;

  const compressImage = async (bytes) => {
    calls++;
    assert.equal(bytes.length, largePng.length);
    return {
      bytes: Buffer.from('compressed-jpeg-bytes'),
      mimeType: 'image/jpeg',
      origWidth: 1920,
      origHeight: 1080,
      width: 1024,
      height: 576,
    };
  };

  const messages = [
    {
      role: 'user',
      content: [
        { type: 'image', image: smallB64, mimeType: 'image/png' },
        { type: 'image', image: 'https://example.com/pic.png', mimeType: 'image/png' },
        { type: 'image', image: `data:image/png;base64,${largeB64}`, mimeType: 'image/png' },
      ],
    },
    { role: 'assistant', content: [{ type: 'text', text: 'saw it' }] },
    {
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'Screenshot',
        result: 'ok',
        experimental_content: [
          { type: 'image', data: largeB64, mimeType: 'image/png' },
        ],
      }],
    },
    { role: 'assistant', content: [{ type: 'text', text: 'next' }] },
    { role: 'user', content: [{ type: 'image', image: `data:image/png;base64,${currentB64}`, mimeType: 'image/png' }] },
  ];

  const first = await optimizeMessageImages(messages, { compressImage });
  assert.equal(calls, 1, 'same image payload in historical tool message should hit SHA-256 cache');
  assert.equal(first[0].content[0].image, smallB64, 'tiny image remains untouched');
  assert.equal(first[0].content[1].image, 'https://example.com/pic.png', 'remote URL remains untouched');
  assert.equal(first[0].content[2].mimeType, 'image/jpeg');
  assert.equal(first[0].content[2].image, `data:image/jpeg;base64,${Buffer.from('compressed-jpeg-bytes').toString('base64')}`);
  assert.equal(first[2].content[0].experimental_content[0].mimeType, 'image/jpeg');
  assert.equal(first[2].content[0].experimental_content[0].data, Buffer.from('compressed-jpeg-bytes').toString('base64'));
  assert.equal(first[4].content[0].mimeType, 'image/png', 'current-turn image stays uncompressed');
  assert.equal(first[4].content[0].image, `data:image/png;base64,${currentB64}`);

  // Repeat on next turn -> 0 additional compressImage calls.
  await optimizeMessageImages(messages, { compressImage });
  assert.equal(calls, 1);

  // Failing compressor falls back gracefully to original image.
  resetImageCache();
  const broken = await optimizeMessageImages(messages, {
    compressImage: async () => { throw new Error('decoder boom'); },
  });
  assert.equal(broken[0].content[2].image, `data:image/png;base64,${largeB64}`);

  // Non-shrinking compressor keeps original image.
  resetImageCache();
  const bigger = await optimizeMessageImages(messages, {
    compressImage: async (bytes) => ({ bytes: Buffer.alloc(bytes.length + 100, 1), mimeType: 'image/jpeg' }),
  });
  assert.equal(bigger[0].content[2].mimeType, 'image/png');
});

function sseForFormat(apiFormat) {
  if (apiFormat === 'anthropic') {
    const events = [
      { type: 'message_start', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'ok' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
      { type: 'message_stop' },
    ];
    return new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  }
  if (apiFormat === 'openai-responses') {
    const events = [
      { type: 'response.output_text.delta', output_index: 0, item_id: 'msg_1', delta: 'ok' },
      { type: 'response.completed', response: { id: 'r1', model: 'm', output: [{ id: 'msg_1', type: 'message', status: 'completed', content: [{ type: 'output_text', text: 'ok' }] }], usage: { input_tokens: 10, output_tokens: 1 } } },
    ];
    return new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  }
  const events = [
    { id: 'c1', model: 'm', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 1 } },
  ];
  return new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n', {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

test('createModelSession applies image pruning and compression across all 3 API formats', async () => {
  resetImageCache();
  const bigPng = Buffer.alloc(100 * 1024, 0x55).toString('base64');
  const smallJpeg = Buffer.from('tiny-jpeg');
  const compressImage = async () => ({ bytes: smallJpeg, mimeType: 'image/jpeg' });

  for (const apiFormat of ['openai', 'openai-responses', 'anthropic']) {
    resetImageCache();
    let capturedBody;
    const messages = [];
    for (let i = 0; i < 9; i++) {
      messages.push({ role: 'user', content: [{ type: 'image', image: bigPng, mimeType: 'image/png' }] });
      if (i < 8) messages.push({ role: 'assistant', content: [{ type: 'text', text: `r${i}` }] });
    }
    const session = createModelSession({
      apiFormat,
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'test-key',
      model: 'test-model',
      imageContext: { compressImage },
      fetchImpl: async (_url, options) => {
        capturedBody = JSON.parse(options.body);
        return sseForFormat(apiFormat);
      },
    });
    const res = session.getExecutor(messages).stream({}, 'inv-img', []);
    for await (const _ of res.fullStream) { /* drain */ }
    await res.response;

    const serialized = JSON.stringify(capturedBody);
    const jpegMatches = serialized.match(/image\/jpeg;base64,/g) || serialized.match(/"media_type":"image\/jpeg"/g) || [];
    const pngMatches = serialized.match(/image\/png;base64,/g) || serialized.match(/"media_type":"image\/png"/g) || [];
    assert.equal(jpegMatches.length, 2, `${apiFormat} should send 2 compressed historical JPEG images (9 - 6 evicted - 1 current)`);
    assert.equal(pngMatches.length, 1, `${apiFormat} should keep the 1 current-turn PNG image uncompressed`);
    assert.ok(serialized.includes(bigPng), `${apiFormat} should preserve the original current-turn image payload`);
    assert.ok(serialized.includes('Earlier image omitted from context'), `${apiFormat} should include omission marker`);
  }
});

test('catalogContextPolicy scales summaryThresholdTokens proportionally for 1M and smaller context windows', () => {
  assert.deepEqual(catalogContextPolicy('deepseek-v4.1-flash', 1_048_576), {
    contextWindowTokens: 1_048_576,
    summaryThresholdTokens: 786_000,
    contextSource: 'provider',
  });
  assert.deepEqual(catalogContextPolicy('provider-200k', 200_000), {
    contextWindowTokens: 200_000,
    summaryThresholdTokens: 150_000,
    contextSource: 'provider',
  });
  assert.deepEqual(catalogContextPolicy('provider-128k', 128_000), {
    contextWindowTokens: 128_000,
    summaryThresholdTokens: 96_000,
    contextSource: 'provider',
  });
});

test('optimizeMessageImages enforces current-turn API safety guardrail (2048px / 3.5MB / q88) and env overrides', async () => {
  const makePng = (width, height, byteLen, fill = 0x31) => {
    const buf = Buffer.alloc(byteLen, fill);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
    buf.write('IHDR', 12, 'ascii');
    buf.writeUInt32BE(width, 16);
    buf.writeUInt32BE(height, 20);
    return buf.toString('base64');
  };

  const expectedMaxBytes = Math.round(3.5 * 1024 * 1024);

  // 1) Within bounds (2048x1536, 2MB) -> untouched (0 calls)
  resetImageCache();
  let calls = 0;
  const withinBoundsPng = makePng(2048, 1536, 2 * 1024 * 1024, 0x32);
  const withinOut = await optimizeMessageImages(
    [{ role: 'user', content: [{ type: 'image', image: withinBoundsPng, mimeType: 'image/png' }] }],
    {
      compressImage: async () => {
        calls++;
        return { bytes: Buffer.from('should-not-run'), mimeType: 'image/png' };
      },
    },
  );
  assert.equal(calls, 0);
  assert.equal(withinOut[0].content[0].mimeType, 'image/png');
  assert.equal(withinOut[0].content[0].image, withinBoundsPng);

  // 2) Exceeds 2048px (3024x1964, 500KB) -> triggers current-turn guardrail and keeps resized PNG
  resetImageCache();
  const seenRetina = [];
  const retinaPng = makePng(3024, 1964, 500 * 1024, 0x33);
  const resizedRetinaBytes = Buffer.from('resized-lossless-png');
  const retinaOut = await optimizeMessageImages(
    [{ role: 'user', content: [{ type: 'image', image: retinaPng, mimeType: 'image/png' }] }],
    {
      compressImage: async (_bytes, opts) => {
        seenRetina.push(opts);
        return {
          bytes: resizedRetinaBytes,
          mimeType: 'image/png',
          origWidth: 3024,
          origHeight: 1964,
          width: 2048,
          height: 1330,
        };
      },
    },
  );
  assert.equal(seenRetina.length, 1);
  assert.deepEqual(seenRetina[0], {
    mimeType: 'image/png',
    maxDimension: 2048,
    jpegQuality: 88,
    maxImageBytes: expectedMaxBytes,
    preferLosslessPng: true,
  });
  assert.equal(retinaOut[0].content[0].mimeType, 'image/png');
  assert.equal(retinaOut[0].content[0].image, resizedRetinaBytes.toString('base64'));

  // 3) Exceeds 3.5MB (1600x1200, 4MB) -> triggers current-turn guardrail
  resetImageCache();
  const seenOversized = [];
  const oversizedPng = makePng(1600, 1200, 4 * 1024 * 1024, 0x34);
  const compressedOversized = Buffer.from('compressed-under-3.5mb');
  const oversizedOut = await optimizeMessageImages(
    [{ role: 'user', content: [{ type: 'image', image: oversizedPng, mimeType: 'image/png' }] }],
    {
      compressImage: async (_bytes, opts) => {
        seenOversized.push(opts);
        return {
          bytes: compressedOversized,
          mimeType: 'image/jpeg',
          origWidth: 1600,
          origHeight: 1200,
          width: 1600,
          height: 1200,
        };
      },
    },
  );
  assert.equal(seenOversized.length, 1);
  assert.deepEqual(seenOversized[0], {
    mimeType: 'image/png',
    maxDimension: 2048,
    jpegQuality: 88,
    maxImageBytes: expectedMaxBytes,
    preferLosslessPng: true,
  });
  assert.equal(oversizedOut[0].content[0].mimeType, 'image/jpeg');
  assert.equal(oversizedOut[0].content[0].image, compressedOversized.toString('base64'));

  // 4) Current-turn tool screenshot > 2048px uses current guardrail, then same image in historical turn uses 1024/q72/160KB without cache collision
  resetImageCache();
  const seenTool = [];
  const sharedOversizedShot = makePng(2880, 1800, 500 * 1024, 0x35);
  const currentToolMsgs = [
    { role: 'user', content: 'take shot' },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'Screenshot', args: {} }] },
    {
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'Screenshot',
        result: 'ok',
        experimental_content: [{ type: 'image', data: sharedOversizedShot, mimeType: 'image/png' }],
      }],
    },
  ];
  const historicalToolMsgs = [
    ...currentToolMsgs,
    { role: 'assistant', content: [{ type: 'text', text: 'saw screenshot' }] },
    { role: 'user', content: 'next question' },
  ];
  const toolCompress = async (_bytes, opts) => {
    seenTool.push({ maxDimension: opts.maxDimension, jpegQuality: opts.jpegQuality, maxImageBytes: opts.maxImageBytes, preferLosslessPng: opts.preferLosslessPng });
    return {
      bytes: Buffer.from(`out-${opts.maxDimension}`),
      mimeType: opts.preferLosslessPng ? 'image/png' : 'image/jpeg',
      origWidth: 2880,
      origHeight: 1800,
      width: opts.maxDimension,
      height: Math.round(1800 * (opts.maxDimension / 2880)),
    };
  };
  const currentToolOut = await optimizeMessageImages(currentToolMsgs, { compressImage: toolCompress });
  const historicalToolOut = await optimizeMessageImages(historicalToolMsgs, { compressImage: toolCompress });
  assert.deepEqual(seenTool, [
    { maxDimension: 2048, jpegQuality: 88, maxImageBytes: expectedMaxBytes, preferLosslessPng: true },
    { maxDimension: 1024, jpegQuality: 72, maxImageBytes: 160 * 1024, preferLosslessPng: false },
  ]);
  assert.equal(currentToolOut[2].content[0].experimental_content[0].data, Buffer.from('out-2048').toString('base64'));
  assert.equal(historicalToolOut[2].content[0].experimental_content[0].data, Buffer.from('out-1024').toString('base64'));

  // 5) Env overrides ROKBOT_IMAGE_CURRENT_MAX_DIM / MAX_BYTES / JPEG_QUALITY
  resetImageCache();
  const seenEnv = [];
  const prevDim = process.env.ROKBOT_IMAGE_CURRENT_MAX_DIM;
  const prevBytes = process.env.ROKBOT_IMAGE_CURRENT_MAX_BYTES;
  const prevQuality = process.env.ROKBOT_IMAGE_CURRENT_JPEG_QUALITY;
  process.env.ROKBOT_IMAGE_CURRENT_MAX_DIM = '1600';
  process.env.ROKBOT_IMAGE_CURRENT_MAX_BYTES = '1048576';
  process.env.ROKBOT_IMAGE_CURRENT_JPEG_QUALITY = '92';
  try {
    const mediumPng = makePng(1800, 1200, 500 * 1024, 0x36);
    await optimizeMessageImages(
      [{ role: 'user', content: [{ type: 'image', image: mediumPng, mimeType: 'image/png' }] }],
      {
        compressImage: async (_bytes, opts) => {
          seenEnv.push(opts);
          return { bytes: Buffer.from('env-resized'), mimeType: 'image/png', origWidth: 1800, origHeight: 1200, width: 1600, height: 1067 };
        },
      },
    );
    assert.deepEqual(seenEnv, [{
      mimeType: 'image/png',
      maxDimension: 1600,
      jpegQuality: 92,
      maxImageBytes: 1_048_576,
      preferLosslessPng: true,
    }]);
  } finally {
    if (prevDim === undefined) delete process.env.ROKBOT_IMAGE_CURRENT_MAX_DIM;
    else process.env.ROKBOT_IMAGE_CURRENT_MAX_DIM = prevDim;
    if (prevBytes === undefined) delete process.env.ROKBOT_IMAGE_CURRENT_MAX_BYTES;
    else process.env.ROKBOT_IMAGE_CURRENT_MAX_BYTES = prevBytes;
    if (prevQuality === undefined) delete process.env.ROKBOT_IMAGE_CURRENT_JPEG_QUALITY;
    else process.env.ROKBOT_IMAGE_CURRENT_JPEG_QUALITY = prevQuality;
  }
});
