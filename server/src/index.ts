import { assetReader, Data } from "./data.ts";
import { handleMcp } from "./mcp.ts";

/** The bindings of `wrangler.jsonc`, as far as the Worker uses them. */
export interface Env {
  ASSETS: { fetch(input: string): Promise<Response> };
  LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
  OPENAI_APPS_CHALLENGE: string;
}

/** The most a client may send. The largest honest input is a Flow workflow or a script. */
const MAX_BODY = 400_000;

/** Old protocol versions allow several messages in one request. More than this is not a normal client. */
const MAX_MESSAGES = 10;

/** What may appear in the log. A test compares it with the tools that are registered. */
export const TOOL_NAMES = new Set([
  "search", "fetch", "get_market_rules", "build_symbol", "explain_symbol", "get_supported_brokers", "get_api_reference",
  "get_sdk_reference", "get_code_examples", "get_indicator", "get_strategy_templates", "check_openscript",
  "get_flow_nodes", "check_flow_workflow", "get_cli_command", "get_release_notes", "get_quant_guide",
]);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id",
  "access-control-max-age": "86400",
};

/** One per Worker instance: it only holds the public data files, nothing about a request. */
let data: Data | undefined;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname === "/mcp/") return mcp(request, env);
    if (request.method !== "GET" && request.method !== "HEAD") return text("Method not allowed", 405);
    if (pathname === "/.well-known/openai-apps-challenge") {
      return env.OPENAI_APPS_CHALLENGE ? text(env.OPENAI_APPS_CHALLENGE) : text("Not found", 404);
    }
    if (pathname === "/health") return text("ok");
    if (pathname === "/") {
      return text(
        "OpenAlgo Assist: helps you plan, build and understand trading ideas with OpenAlgo. It only reads and never trades.\n" +
          "Add https://mcp.openalgo.in/mcp to your AI app. No login is needed. Steps: https://openalgo.in/assist\n" +
          // The AGPL asks for this: whoever uses the server can get its source.
          "Source code (AGPL-3.0): https://github.com/marketcalls/openalgo-assist\n",
      );
    }
    return text("Not found", 404);
  },
};

async function mcp(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  // Without sessions there is no stream to open and nothing to close.
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });
  }
  if (!(await allowed(request, env))) return busy();

  const body = await readLimited(request, MAX_BODY);
  if (body === null) return failure(413, -32600, "Request too large");
  let messages: unknown;
  try {
    messages = JSON.parse(body);
  } catch {
    return failure(400, -32700, "Parse error: the request is not JSON");
  }
  const all: unknown[] = Array.isArray(messages) ? messages : [messages];
  if (all.length > MAX_MESSAGES) return failure(400, -32600, "Too many messages in one request");
  // Each further message counts like a request of its own.
  for (let i = 1; i < all.length; i++) if (!(await allowed(request, env))) return busy();

  data ??= new Data(assetReader(env.ASSETS));
  const started = Date.now();
  let status = 500;
  let failed = true;
  try {
    const answer = await handleMcp(new Request(request.url, { method: "POST", headers: request.headers, body }), data);
    const reply = await answer.text();
    status = answer.status;
    failed = !answer.ok || reply.includes('"isError":true') || reply.includes('"error":{"code"');
    const headers = new Headers(answer.headers);
    for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
    headers.set("cache-control", "no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(reply || null, { status, headers });
  } catch (error) {
    // The message may name a data file, never a question of a user.
    console.error(JSON.stringify({ event: "mcp_failed", error: error instanceof Error ? error.message : "unknown" }));
    return failure(500, -32603, "Internal error");
  } finally {
    for (const message of all) {
      const tool = toolName(message);
      if (tool) console.log(JSON.stringify({ event: "tool", tool, ms: Date.now() - started, ok: !failed }));
    }
  }
}

/** The limiter protects against overuse. When it fails itself, the request goes through. */
async function allowed(request: Request, env: Env): Promise<boolean> {
  try {
    return (await env.LIMITER.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" })).success;
  } catch {
    console.error(JSON.stringify({ event: "limiter_failed" }));
    return true;
  }
}

const busy = () => failure(429, -32000, "Too many requests. Please try again in ten seconds.", { "retry-after": "10" });

/** The name of the called tool for the log. It is the client's text, so anything that is not a plain name is dropped. */
function toolName(message: unknown): string | null {
  const { method, params } = (message ?? {}) as { method?: unknown; params?: { name?: unknown } };
  if (method !== "tools/call") return null;
  const name = params?.name;
  return typeof name === "string" && TOOL_NAMES.has(name) ? name : "unknown";
}

async function readLimited(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    out += decoder.decode(value, { stream: true });
  }
}

function text(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
  });
}

function failure(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers: { ...CORS, ...headers } });
}
