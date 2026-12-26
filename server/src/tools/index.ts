import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Data } from "../data.ts";
import { register as api } from "./api.ts";
import { register as brokers } from "./brokers.ts";
import { register as cli } from "./cli.ts";
import { register as examples } from "./examples.ts";
import { register as flow } from "./flow.ts";
import { register as indicators } from "./indicators.ts";
import { register as markets } from "./markets.ts";
import { register as openscript } from "./openscript.ts";
import { register as quant } from "./quant.ts";
import { register as releases } from "./releases.ts";
import { register as sdk } from "./sdk.ts";
import { register as search } from "./search.ts";
import { register as symbols } from "./symbols.ts";
import { register as templates } from "./templates.ts";

export type Register = (server: McpServer, data: Data) => void;

export const TOOLS: Register[] = [
  search, quant, markets, symbols, brokers, api, sdk, examples, indicators, templates, openscript, flow, cli, releases,
];
