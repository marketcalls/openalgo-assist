import { z } from "zod";
import { answer, READ_ONLY } from "../result.ts";
import { buildSymbol } from "../symbols/build.ts";
import { explainSymbol } from "../symbols/explain.ts";
import { KINDS, type Indices } from "../symbols/format.ts";
import type { Register } from "./index.ts";

const COMMON = {
  exchange: z.string().optional(),
  in_words: z.string().optional(),
  parts: z.record(z.string(), z.string()).optional(),
  problems: z.array(z.string()).optional(),
  notes: z.array(z.string()).optional(),
  check: z.string().describe("What was checked and what was not. Tell the user"),
  page: z.string(),
};

export const register: Register = (server, data) => {
  server.registerTool(
    "build_symbol",
    {
      title: "Build a symbol",
      description:
        "Use this when you need the OpenAlgo symbol of a share, index, future or option in India, or of a crypto spot pair, perpetual, dated future or option. Weekly and monthly contracts are written the same way, with the full expiry date. " +
        "It checks the format only: it does not know whether the contract is listed, nor its lot size.",
      inputSchema: {
        market: z.enum(["india", "crypto"]).describe("Ask the user when it is not clear."),
        kind: z.enum(KINDS).describe("India: equity, index, future, option. Crypto: spot, perpetual, future (with an expiry date), option."),
        base: z.string().min(1).max(60).describe('Underlying: "NIFTY", "RELIANCE", "CRUDEOIL", "USDINR", "BTC". For crypto spot the pair: "BTCINR".'),
        expiry: z.string().max(40).optional().describe('Full expiry date for futures and options: "28MAR24" or "2024-03-28". Never guess it; ask the user or let the code read it from the expiry endpoint.'),
        strike: z.number().optional().describe("Strike price of an option: 20800 or 292.5."),
        right: z.enum(["CE", "PE"]).optional().describe("CE for a call, PE for a put."),
        exchange: z.string().max(20).optional().describe('Exchange code, when it is known: "NFO", "MCX", "CRYPTO".'),
      },
      outputSchema: { valid: z.boolean(), symbol: z.string().optional(), other_exchanges: z.array(z.string()).optional(), example: z.string().optional(), ...COMMON },
      annotations: READ_ONLY,
    },
    async (wanted) => answer({ ...buildSymbol(wanted, await data.need<Indices>("markets/indices.json"), new Date()) }),
  );

  server.registerTool(
    "explain_symbol",
    {
      title: "Explain or check a symbol",
      description:
        "Use this when the user has a symbol and wants to know what it means, why OpenAlgo does not accept it, or how a broker's or website's own spelling is written in OpenAlgo. India and crypto. " +
        "It checks the format only and does not look up whether the contract is listed.",
      inputSchema: {
        symbol: z.string().min(1).max(100).describe('As the user wrote it: "NIFTY28MAR2420800CE", "NIFTY 24000 CE 28 MAR 24", "BTC/USDT".'),
        exchange: z.string().max(20).optional().describe('Exchange code the user gave, if any: "NFO", "CRYPTO".'),
      },
      outputSchema: {
        valid: z.boolean().describe("True when it is written correctly for OpenAlgo"),
        symbol: z.string().describe("What was asked"),
        correct_symbol: z.string().optional(),
        still_needed: z.array(z.string()).optional().describe("What the user must add before the symbol can be written"),
        ...COMMON,
      },
      annotations: READ_ONLY,
    },
    async ({ symbol, exchange }) => answer({ ...explainSymbol(symbol, exchange, await data.need<Indices>("markets/indices.json"), new Date()) }),
  );
};
