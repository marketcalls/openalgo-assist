import { z } from "zod";
import { answer, object, READ_ONLY } from "../result.ts";
import type { BrokerIndex } from "./brokers.ts";
import type { Register } from "./index.ts";

const TOPICS = ["exchanges", "symbol_format", "order_types", "products", "quantity", "sessions", "backtesting", "brokers"] as const;

/** `markets/<market>-<topic>.json` */
interface Rules {
  facts: { fact: string; only_for?: string; page: string; server_code?: string[] }[];
  not_documented?: string[];
}

const SCOPE = {
  india: "These rules are for the Indian market only. Crypto has its own.",
  crypto: "These rules are for crypto only. The Indian market has its own.",
};

export const register: Register = (server, data) => {
  server.registerTool(
    "get_market_rules",
    {
      title: "Market rules for India or crypto",
      description:
        "Use this when an answer or code depends on the market: exchange codes, symbol format, order types, products (CNC, NRML, MIS) and leverage, how quantity is counted, trading hours, backtesting or brokers. " +
        "Settle first whether it is India or crypto; the rules differ and must not be mixed. It does not give the lot size or tick size of a contract: those come from the user's own OpenAlgo.",
      inputSchema: {
        market: z.enum(["india", "crypto"]).describe("india: NSE, BSE, NFO, BFO, MCX and so on. crypto: Delta Exchange and CoinDCX. Ask the user when it is not clear."),
        topic: z.enum(TOPICS).describe("products also covers margin and leverage; sessions covers trading hours, square-off and holidays."),
      },
      outputSchema: {
        market: z.string(),
        topic: z.string(),
        scope: z.string(),
        facts: z.array(object("fact, page, only_for: the broker it is true for (without it, for all), server_code: where it was checked")),
        not_documented: z.array(z.string()).optional().describe("Say that this is not documented instead of guessing"),
        brokers: z.array(object("code, name, exchanges, page")).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ market, topic }) => {
      const base = { market, topic, scope: SCOPE[market] };
      if (topic === "brokers") {
        const { brokers, general } = await data.need<BrokerIndex>("brokers/index.json");
        const facts = general.filter((g) => !g.market || g.market === market).map(({ fact, page }) => ({ fact, page }));
        return answer({ ...base, facts, brokers: brokers.filter((b) => b.market === market).map(({ code, name, exchanges, page }) => ({ code, name, exchanges, page })) });
      }
      return answer({ ...base, ...(await data.need<Rules>(`markets/${market}-${topic.replace("_", "-")}.json`)) });
    },
  );
};
