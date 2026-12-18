import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { fetchCustomProviderModels } from '../src/main/text-provider-models';

async function serve(
  handler: (request: http.IncomingMessage, response: http.ServerResponse) => void,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test server address');
  try {
    await run(`http://127.0.0.1:${address.port}/v1`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('fetchCustomProviderModels reads an OpenAI-compatible list with capability metadata', async () => {
  let authorization = '';
  await serve((request, response) => {
    authorization = String(request.headers.authorization ?? '');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: [
      { id: 'gpt-a', name: 'GPT A', context_length: 64000, top_provider: { max_completion_tokens: 4096 },
        supported_parameters: ['reasoning'], architecture: { input_modalities: ['text', 'image'] } },
      { id: 'gpt-b' },
    ] }));
  }, async (baseUrl) => {
    const models = await fetchCustomProviderModels({ api: 'openai-completions', baseUrl, key: 'secret' });
    assert.equal(authorization, 'Bearer secret');
    assert.deepEqual(models, [
      { id: 'gpt-a', name: 'GPT A', contextWindow: 64000, maxTokens: 4096, reasoning: true, input: ['text', 'image'] },
      { id: 'gpt-b' },
    ]);
  });
});

test('fetchCustomProviderModels uses Anthropic and Google native model list protocols', async () => {
  let anthropicHeaders: http.IncomingHttpHeaders = {};
  await serve((request, response) => {
    anthropicHeaders = request.headers;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: [{ id: 'claude-x', display_name: 'Claude X' }] }));
  }, async (baseUrl) => {
    const models = await fetchCustomProviderModels({ api: 'anthropic-messages', baseUrl, key: 'secret' });
    assert.equal(anthropicHeaders['x-api-key'], 'secret');
    assert.equal(anthropicHeaders['anthropic-version'], '2023-06-01');
    assert.deepEqual(models, [{ id: 'claude-x', name: 'Claude X' }]);
  });

  let googleUrl = '';
  await serve((request, response) => {
    googleUrl = request.url ?? '';
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ models: [
      { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', inputTokenLimit: 1000000,
        outputTokenLimit: 8192, supportedGenerationMethods: ['generateContent'] },
      { name: 'models/embedding-1', supportedGenerationMethods: ['embedContent'] },
    ] }));
  }, async (baseUrl) => {
    const models = await fetchCustomProviderModels({ api: 'google-generative-ai', baseUrl, key: 'secret' });
    assert.match(googleUrl, /\/v1\/models\?.*key=secret/);
    assert.deepEqual(models, [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextWindow: 1000000, maxTokens: 8192 },
    ]);
  });
});

test('fetchCustomProviderModels reports failed and malformed responses', async () => {
  await serve((_request, response) => {
    response.writeHead(401, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'bad key' }));
  }, async (baseUrl) => {
    await assert.rejects(
      fetchCustomProviderModels({ api: 'openai-completions', baseUrl, key: 'wrong' }),
      /HTTP 401/,
    );
  });

  await serve((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('not json');
  }, async (baseUrl) => {
    await assert.rejects(
      fetchCustomProviderModels({ api: 'openai-completions', baseUrl, key: 'secret' }),
      /invalid model list/,
    );
  });
});
