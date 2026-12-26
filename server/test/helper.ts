import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Data } from "../src/data.ts";
import { createServer } from "../src/mcp.ts";
import { MAX_CHARS } from "../src/result.ts";

export function diskData(): Data {
  return new Data(async (path) => {
    try {
      return await readFile(new URL(`../data/${path}`, import.meta.url), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  });
}

/** A real MCP client connected to the real server in memory. It also checks results against the output schema. */
export async function connect(data = diskData()): Promise<Client> {
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer(data).connect(b), client.connect(a)]);
  await client.listTools();
  return client;
}

/** Calls a tool and returns its structured answer. Fails on an error or an answer that is too long. */
export async function call<T = any>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
  if (result.isError) throw new Error(`${name}: ${text}`);
  if (text.length > MAX_CHARS * 1.25) throw new Error(`${name}: answer of ${text.length} characters`);
  return result.structuredContent as T;
}
