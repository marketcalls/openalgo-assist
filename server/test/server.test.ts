import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { TOOL_NAMES } from "../src/index.ts";
import { assetReader, Data } from "../src/data.ts";
import { INSTRUCTIONS } from "../src/mcp.ts";
import { call, connect } from "./helper.ts";

const env = {
  ASSETS: { fetch: async () => new Response("", { status: 404 }) },
  LIMITER: { limit: async () => ({ success: true }) },
  OPENAI_APPS_CHALLENGE: "",
};
const rpc = (body: unknown, method = "POST") =>
  worker.fetch(
    new Request("https://x.test/mcp", {
      method,
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: method === "POST" ? JSON.stringify(body) : undefined,
    }),
    env,
  );

test("starts for every protocol version the SDK knows", async () => {
  for (const protocolVersion of ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]) {
    const answer = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: { name: "t", version: "0" } } });
    assert.equal(answer.status, 200);
    const { result } = (await answer.json()) as any;
    assert.equal(result.protocolVersion, protocolVersion);
    assert.equal(result.serverInfo.title, "OpenAlgo Assist");
  }
});

test("lists its tools without a session", async () => {
  const answer = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  assert.equal(answer.status, 200);
});

test("refuses what it does not serve", async () => {
  assert.equal((await rpc(null, "GET")).status, 405);
  assert.equal((await rpc("x".repeat(400_001))).status, 413);
  assert.equal((await worker.fetch(new Request("https://x.test/corpus/index.json"), env)).status, 404);
  assert.equal((await worker.fetch(new Request("https://x.test/.well-known/openai-apps-challenge"), env)).status, 404);
  const proof = await worker.fetch(new Request("https://x.test/.well-known/openai-apps-challenge"), { ...env, OPENAI_APPS_CHALLENGE: "abc" });
  assert.equal(await proof.text(), "abc");
});

test("the rules that matter most are in the first 512 characters of the instructions", () => {
  for (const rule of ["get_quant_guide", "never guess", "Indian market or crypto", "Research only", "API key"]) assert.ok(INSTRUCTIONS.indexOf(rule) > 0 && INSTRUCTIONS.indexOf(rule) < 512, rule);
});

test("the instructions decline a real order, and ask nothing that the user has already answered", () => {
  assert.match(INSTRUCTIONS, /no access to an account or a broker: asked to place an order, say that you cannot/);
  assert.match(INSTRUCTIONS, /complete rules, 'you choose' or 'build it', show the plan and build in the same answer/);
  assert.match(INSTRUCTIONS, /ask only if it is unclear and matters/);
});

test("every tool is described, read-only, and has a small schema", async () => {
  const client = await connect();
  for (const tool of (await client.listTools()).tools) {
    assert.ok(tool.title, tool.name);
    assert.match(tool.description ?? "", /^Use this when/, tool.name);
    assert.ok(tool.outputSchema, tool.name);
    assert.deepEqual([tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint, tool.annotations?.openWorldHint], [true, false, false], tool.name);
    assert.ok(JSON.stringify(tool.inputSchema).length < 5000, tool.name);
    for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {})) assert.ok((schema as any).description, `${tool.name}.${field}`);
  }
});

test("the list of tools stays small: every conversation carries it", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const size = (part: unknown) => JSON.stringify(part).length;
  for (const tool of tools) assert.ok(size(tool.outputSchema) < 2500, `${tool.name}: ${size(tool.outputSchema)}`);
  assert.ok(size(tools) < 36_000, `${size(tools)} characters`);
});

test("the log knows exactly the tools that exist", async () => {
  const client = await connect();
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), [...TOOL_NAMES].sort());
});

test("the log holds the tool's name, time and success, and nothing that the user wrote", async (t) => {
  const lines: string[] = [];
  const faults: string[] = [];
  t.mock.method(console, "log", (line: string) => lines.push(line));
  t.mock.method(console, "error", (line: string) => faults.push(line));
  const secret = "my-key-0123456789abcdef";
  for (const name of ["explain_symbol", secret]) {
    await rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { symbol: secret, query: secret } } });
  }
  assert.equal(lines.length, 2);
  assert.ok(![...lines, ...faults].join().includes(secret));
  assert.deepEqual(lines.map((line) => JSON.parse(line).tool), ["explain_symbol", "unknown"]);
  assert.deepEqual(Object.keys(JSON.parse(lines[0]!)).sort(), ["event", "ms", "ok", "tool"]);
});

test("limits what one client can ask for", async () => {
  const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
  assert.equal((await rpc(Array(11).fill(ping))).status, 400);
  const busy = { ...env, LIMITER: { limit: async () => ({ success: false }) } };
  const answer = await worker.fetch(new Request("https://x.test/mcp", { method: "POST", body: JSON.stringify(ping) }), busy);
  assert.equal(answer.status, 429);
  assert.equal(answer.headers.get("retry-after"), "10");
});

test("answers a request that is not JSON with a clear error", async () => {
  const answer = await worker.fetch(new Request("https://x.test/mcp", { method: "POST", body: "{oops" }), env);
  assert.equal(answer.status, 400);
  assert.equal(((await answer.json()) as any).error.code, -32700);
});

test("each message of a batch is logged and counts for the limit", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "log", (line: string) => lines.push(line));
  let asked = 0;
  const counting = { ...env, LIMITER: { limit: async () => ({ success: ++asked <= 3 }) } };
  const calls = (n: number) => JSON.stringify(Array.from({ length: n }, (_, id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "explain_symbol", arguments: { symbol: "SBIN" } } })));
  const send = (n: number) =>
    worker.fetch(new Request("https://x.test/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: calls(n) }), counting);
  assert.equal((await send(3)).status, 200);
  assert.equal(asked, 3);
  assert.deepEqual(lines.map((line) => JSON.parse(line).tool), Array(3).fill("explain_symbol"));
  assert.equal((await send(2)).status, 429);
});

test("a limiter that fails does not stop the server", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "error", (line: string) => lines.push(line));
  const broken = { ...env, LIMITER: { limit: async () => { throw new Error("no answer"); } } };
  const answer = await worker.fetch(new Request("https://x.test/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }), broken);
  assert.equal(answer.status, 200);
  assert.deepEqual(lines.map((line) => JSON.parse(line)), [{ event: "limiter_failed" }]);
});

test("a read that never ends does not block the next one", async () => {
  let reads = 0;
  const data = new Data(async () => (++reads === 1 ? new Promise<string>(() => {}) : '{"a":1}'));
  void data.json("a.json");
  assert.deepEqual(await data.json("a.json"), { a: 1 });
  assert.deepEqual(await data.json("a.json"), { a: 1 });
  assert.equal(reads, 2);
});

test("a read that fails is tried again, whatever happens to the others", async () => {
  let fails = true;
  const data = new Data(async (path) => {
    if (path === "bad.json" && fails) throw new Error("no answer");
    return '{"a":1}';
  });
  const results = await Promise.allSettled([data.json("one.json"), data.json("bad.json"), data.json("two.json")]);
  assert.deepEqual(results.map(({ status }) => status), ["fulfilled", "rejected", "fulfilled"]);
  fails = false;
  assert.deepEqual(await data.json("bad.json"), { a: 1 });
});

test("no tool repeats a key that was pasted into a question", async () => {
  const client = await connect();
  const key = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";
  for (const { name, inputSchema } of (await client.listTools()).tools) {
    for (const [field, schema] of Object.entries(inputSchema.properties ?? {}) as [string, any][]) {
      if (schema.type !== "string" || schema.enum) continue;
      const others = Object.fromEntries((inputSchema.required ?? []).filter((one) => one !== field).map((one) => [one, (inputSchema.properties as any)[one].enum?.[0] ?? "SBIN"]));
      const { content } = await client.callTool({ name, arguments: { ...others, [field]: `apikey ${key}` } });
      assert.ok(!JSON.stringify(content).includes(key.slice(0, 20)), `${name}.${field}`);
    }
  }
});

test("a fault inside a tool is one plain sentence, and the log holds nothing of the question", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "error", (line: string) => lines.push(line));
  const client = await connect(new Data(async () => { throw new Error("secret inside"); }));
  const answer: any = await client.callTool({ name: "get_supported_brokers", arguments: {} });
  assert.equal(answer.isError, true);
  assert.match(answer.content[0].text, /could not be read just now/);
  assert.ok(!lines.join().includes("secret inside"));
});

test("a name that does not exist is not remembered, and a broken store does not put it into the log", async () => {
  let reads = 0;
  const data = new Data(async () => { reads++; return null; });
  await data.json("corpus/pages/my-account.json");
  await data.json("corpus/pages/my-account.json");
  assert.equal(reads, 2);
  const broken = assetReader({ fetch: async () => new Response("", { status: 500 }) });
  await assert.rejects(broken("corpus/pages/my-account.json"), (error: Error) => !error.message.includes("my-account"));
});
