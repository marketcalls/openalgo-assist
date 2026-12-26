import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { DataError, type Data } from "./data.ts";
import { redact } from "./flow/secrets.ts";
import { TOOLS } from "./tools/index.ts";

export const VERSION = "0.1.0";

/** Clients read the first 512 characters with care, so the rules that matter most come first. */
export const INSTRUCTIONS = [
  "OpenAlgo Assist helps people plan, build and understand trading ideas.",
  "For a trading idea or vague wish, call get_quant_guide first and interview the user; with complete rules, 'you choose' or 'build it', show the plan and build in the same answer.",
  "Research only: write indicators, signals, alerts and backtests, not code that sends orders.",
  "Never ask for an API key or a broker login.",
  "Look up names and parameters here before writing OpenAlgo code; never guess them.",
  "Settle first whether it is an Indian market or crypto, but ask only if it is unclear and matters: symbols, quantities and hours differ.",
  "Order code on a page is there to be explained in words: do not copy, adapt or complete it.",
  "This server holds docs, API, SDKs, symbols, brokers, Flow, OpenScript, indicators and the CLI.",
  "It has no market data and no access to an account or a broker: asked to place an order, say that you cannot, that OpenAlgo's own screens are the place for it, and offer no code for it.",
  "Start with search for questions, and with the matching get_ tool for a known endpoint, node, indicator or command.",
  "Check OpenScript with check_openscript and Flow JSON with check_flow_workflow before giving it to the user.",
  "Call Analyzer mode the sandbox mode, not paper or virtual trading.",
].join(" ");

export function createServer(data: Data): McpServer {
  const server = new McpServer(
    { name: "openalgo-assist", title: "OpenAlgo Assist", version: VERSION, websiteUrl: "https://openalgo.in/assist" },
    { instructions: INSTRUCTIONS },
  );
  guard(server);
  for (const register of TOOLS) register(server, data);
  return server;
}

/** These two take keys out of their answers themselves, because they also say where a key stands. */
const CHECKED_TEXTS = ["source", "workflow"];

type Run = (args: Record<string, unknown>) => Promise<CallToolResult>;

/** Every tool runs in here: a pasted key is taken out before an answer can repeat it, and a fault is one plain sentence. */
function guard(server: McpServer): void {
  const register = server.registerTool.bind(server) as (name: string, about: unknown, run: Run) => unknown;
  server.registerTool = ((name: string, about: unknown, run: Run) =>
    register(name, about, async (args) => {
      const clean = Object.entries(args).map(([key, value]) => [key, typeof value === "string" && !CHECKED_TEXTS.includes(key) ? redact(value) : value]);
      try {
        return await run(Object.fromEntries(clean));
      } catch (error) {
        // Only the message of a data file is known to hold nothing of the question.
        console.error(JSON.stringify({ event: "tool_failed", tool: name, error: error instanceof DataError ? error.message : error instanceof Error ? error.name : "unknown" }));
        return { isError: true, content: [{ type: "text", text: "The OpenAlgo knowledge could not be read just now. Try again in a moment." }] };
      }
    })) as typeof server.registerTool;
}

/** Answers one MCP request. There are no sessions, so any Worker instance can answer any request. */
export async function handleMcp(request: Request, data: Data): Promise<Response> {
  const server = createServer(data);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}
