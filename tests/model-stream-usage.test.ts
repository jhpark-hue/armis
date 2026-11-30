import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { GenerationUsage } from "../server/ai-client";

test("stream usage reports provider metadata and leaves unavailable counts unknown", async () => {
  let sendCounts = true;
  const fake = createServer((req, res) => {
    req.resume();
    if (req.url === "/api/chat") {
      res.setHeader("Content-Type", "application/x-ndjson");
      res.end([
        { model: "fixture-ollama", message: { content: "확인" }, done: false },
        { model: "fixture-ollama", message: { content: "" }, done: true,
          ...(sendCounts ? { prompt_eval_count: 7, eval_count: 0 } : {}) },
      ].map((item) => JSON.stringify(item)).join("\n") + "\n");
    } else if (req.url === "/v1/chat/completions") {
      res.setHeader("Content-Type", "text/event-stream");
      res.end([
        'data: {"model":"fixture-openai-revision","choices":[{"delta":{"content":"확인"}}]}',
        'data: {"model":"fixture-openai-revision","choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}',
        "data: [DONE]",
      ].join("\n\n") + "\n\n");
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  fake.listen(0, "127.0.0.1");
  await once(fake, "listening");
  const address = fake.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const env = {
    OLLAMA_HOST: origin,
    ALLOW_CLOUD_PROVIDERS: "true",
    AI_INTEGRATIONS_OPENAI_BASE_URL: `${origin}/v1`,
    AI_INTEGRATIONS_OPENAI_API_KEY: "test-key",
  };
  const previous = new Map(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const observed: GenerationUsage[] = [];
  const options = {
    model: "fixture-alias",
    messages: [{ role: "user" as const, content: "fixture" }],
    onUsage: (usage: GenerationUsage) => observed.push(usage),
  };
  const joinStream = async (stream: AsyncIterable<string>) => {
    let result = "";
    for await (const value of stream) result += value;
    return result;
  };
  try {
    const ollama = await import("../server/ollama-client");
    const openai = await import("../server/openai-client");
    assert.equal(await joinStream(ollama.generateChatStream(options)), "확인");
    sendCounts = false;
    assert.equal(await joinStream(ollama.generateChatStream(options)), "확인");
    assert.equal(await joinStream(openai.generateChatStream(options)), "확인");
    assert.deepEqual(observed, [
      { provider: "ollama", returnedModel: "fixture-ollama", inputTokens: 7, outputTokens: 0 },
      { provider: "ollama", returnedModel: "fixture-ollama", inputTokens: null, outputTokens: null },
      { provider: "openai", returnedModel: "fixture-openai-revision", inputTokens: 5, outputTokens: 2 },
    ]);
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fake.close();
  }
});
