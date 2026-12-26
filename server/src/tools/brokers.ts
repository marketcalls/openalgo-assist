import { z } from "zod";
import { answer, nearest, object, READ_ONLY, simple } from "../result.ts";
import type { Register } from "./index.ts";

interface Broker {
  /** Its name inside OpenAlgo. */
  code: string;
  name: string;
  also?: string[];
  market: "india" | "crypto";
  exchanges: string[];
  /** OpenAlgo has a leverage page for this broker. */
  leverage_setting: boolean;
  login?: string;
  /** What the user enters in their own OpenAlgo. */
  keys_to_save?: string;
  notes?: string[];
  page: string;
}

/** Crypto exchanges that people ask for and OpenAlgo may not have. */
const CRYPTO_EXCHANGES = /binance|bybit|coinbase|kraken|okx|okex|kucoin|bitget|bitmex|deribit|bitfinex|gemini|hyperliquid|wazirx|coinswitch|zebpay|mudrex|pi42|crypto|bitcoin|\bmexc\b|gate\.?io|huobi|\bhtx\b/i;

/** `brokers/index.json` */
export interface BrokerIndex {
  brokers: Broker[];
  general: { fact: string; page: string; market?: string }[];
}

export const register: Register = (server, data) => {
  server.registerTool(
    "get_supported_brokers",
    {
      title: "Supported brokers",
      description:
        "Use this when the user asks which brokers or crypto exchanges OpenAlgo works with, what one of them supports, or how its login works. Give broker for one in detail, or exchange or market for a list. " +
        "It does not recommend a broker, compare fees or connect an account.",
      inputSchema: {
        broker: z.string().max(80).optional().describe('One broker, by name or code: "Delta Exchange", "angel".'),
        exchange: z.string().max(20).optional().describe('Only brokers with this exchange code: "MCX", "NCDEX", "CRYPTO".'),
        market: z.enum(["india", "crypto"]).optional().describe("Only brokers of this market."),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        count: z.number().optional(),
        brokers: z.array(object("code, name, market, exchanges, leverage_setting, login, keys_to_save: what the user enters in their own OpenAlgo (never ask for the values), notes, page")).optional(),
        general: z.array(object("fact, page")).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ broker, exchange, market }) => {
      const { brokers, general } = await data.need<BrokerIndex>("brokers/index.json");
      let list = brokers;
      if (broker?.trim()) {
        const want = simple(broker);
        const names = (b: Broker) => [b.code, b.name, ...(b.also ?? [])].map(simple);
        list = brokers.filter((b) => names(b).includes(want));
        // "Zerodha broker", "the Fyers API": the name stands inside the question.
        if (!list.length) list = brokers.filter((b) => names(b).some((n) => n.length > 3 && want.includes(n)));
        if (!list.length) {
          const near = nearest(broker, brokers.flatMap((b) => [b.name, ...(b.also ?? [])]));
          const crypto = brokers.filter((b) => b.market === "crypto").map((b) => b.name);
          // Somebody who asks for an exchange that OpenAlgo does not have wants to know which ones it has.
          const isCrypto = market === "crypto" || CRYPTO_EXCHANGES.test(broker);
          const suggestions = isCrypto ? crypto : near;
          return answer({
            found: false,
            message: `OpenAlgo has no broker plugin called "${broker}".${isCrypto ? ` For crypto, OpenAlgo has ${crypto.join(" and ")}.` : ""} Without broker this tool lists all ${brokers.length}.`,
            ...(suggestions.length && { suggestions }),
          });
        }
      }
      const code = exchange?.trim().toUpperCase().replace(/[\s-]+/g, "_");
      if (code) {
        const known = [...new Set(brokers.flatMap((b) => b.exchanges))];
        if (!known.includes(code)) return answer({ found: false, message: `No broker plugin of OpenAlgo lists the exchange "${exchange}". A newer version may add it.`, suggestions: known });
      }
      const fits = list.filter((b) => (!code || b.exchanges.includes(code)) && (!market || b.market === market));
      if (!fits.length) {
        const what = [code && `the exchange ${code}`, market && `the market ${market}`].filter(Boolean).join(" and ");
        return answer({ found: false, message: broker?.trim() ? `${list.map((b) => b.name).join(", ")} does not have ${what}.` : `No broker has ${what}.`, ...(broker?.trim() && { brokers: list }) });
      }
      const markets = new Set(fits.map((b) => b.market));
      const facts = general.filter((g) => !g.market || markets.has(g.market as Broker["market"])).map(({ fact, page }) => ({ fact, page }));
      if (fits.length <= 3) return answer({ found: true, count: fits.length, brokers: fits, general: facts });
      return answer({
        found: true,
        count: fits.length,
        message: "Ask again with broker for the login, the keys and the notes of one.",
        brokers: fits.map(({ code, name, market, exchanges, leverage_setting, page }) => ({ code, name, market, exchanges, leverage_setting, page })),
        general: facts,
      });
    },
  );
};
