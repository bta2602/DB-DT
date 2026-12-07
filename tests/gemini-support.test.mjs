import test from 'node:test';
import assert from 'node:assert/strict';
import { generateGeminiResponse } from '../lib/studyhub/gemini-client.mjs';

const turns = [
  { role: 'user', text: 'Where is my week?' },
  { role: 'assistant', text: 'Open Schedule.' },
  { role: 'user', text: 'And the building?' },
];
const help = () =>
  Response.json({
    candidates: [
      {
        content: {
          parts: [{ thought: true, text: 'hidden' }, { text: 'Open the class details.' }],
        },
      },
    ],
  });

test('Gemini receives server instructions and returns only the answer', async () => {
  const reply = await generateGeminiResponse(
    'fixture',
    'Student guide',
    turns,
    async (url, options) => {
      assert.equal(
        url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      );
      assert.equal(options.headers['x-goog-api-key'], 'fixture');
      const body = JSON.parse(options.body);
      assert.deepEqual(
        body.contents.map((row) => row.role),
        ['user', 'model', 'user'],
      );
      assert.equal(body.systemInstruction.parts[0].text, 'Student guide');
      return help();
    },
  );
  assert.deepEqual(reply, { text: 'Open the class details.', issue: null });
});
test('model availability uses the alternate Flash-Lite model; a quota error stops immediately', async () => {
  const urls = [];
  const result = await generateGeminiResponse('fixture', 'guide', turns, async (url) => {
    urls.push(url);
    return urls.length === 1 ? new Response(null, { status: 404 }) : help();
  });
  assert.equal(urls.length, 2);
  assert.match(urls[1], /gemini-2\.5-flash-lite/);
  assert.ok(result.text);
  let calls = 0;
  const limited = await generateGeminiResponse('fixture', 'guide', turns, async () => {
    calls++;
    return new Response(null, { status: 429 });
  });
  assert.equal(calls, 1);
  assert.deepEqual(limited, { text: null, issue: 'quota' });
});
test('a slow provider exhausts the chat budget and the guide can answer', async () => {
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const result = await generateGeminiResponse('fixture', 'guide', turns, (_url, { signal }) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })), 15);
    assert.deepEqual(result, { text: null, issue: 'timeout' });
  } finally {
    clearTimeout(keepAlive);
  }
});

test('errors expose a fixed code without the provider error body', async () => {
  const bad = await generateGeminiResponse('fixture', 'guide', turns, async () =>
    Response.json({ error: { message: 'API key not valid. Internal details.' } }, { status: 400 }),
  );
  assert.deepEqual(bad, { text: null, issue: 'invalid_key' });
  const down = await generateGeminiResponse('fixture', 'guide', turns, async () => {
    throw new Error('local details');
  });
  assert.deepEqual(down, { text: null, issue: 'connection' });
});
