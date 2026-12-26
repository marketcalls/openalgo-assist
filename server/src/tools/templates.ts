import { z } from "zod";
import { answer, nearest, object, READ_ONLY, simple } from "../result.ts";
import type { Register } from "./index.ts";

const Market = z.enum(["india", "crypto"]);
const Engine = z.enum(["openalgo", "vectorbt", "openscript", "python"]);

interface Summary {
  [field: string]: unknown;
  id: string;
  title: string;
  markets: z.infer<typeof Market>[];
  engine: z.infer<typeof Engine>;
  timeframe: string;
  idea: string;
}

const NOTE =
  "For research only: no template sends an order. A backtest shows the past and is not a forecast. " +
  "The templates were tested with made-up prices, so check the bars and the costs of your own run.";

const NO_CRYPTO_ENGINE =
  "openalgo.backtest does not support crypto symbols yet: it refuses the CRYPTO exchange and works for Indian exchanges only. " +
  "For a crypto backtest use one of the VectorBT templates, which can read bars from your OpenAlgo server or public data through ccxt. " +
  "The /trading page treats crypto charts as open around the clock, but no docs page describes an OpenScript backtest on one yet.";

export const register: Register = (server, data) => {
  server.registerTool(
    "get_strategy_templates",
    {
      title: "Get strategy templates",
      description:
        "Use this when the user wants a whole script to start from, and before you write one yourself: a backtest (bought index options with Supertrend and VWAP, opening range, index futures, monthly rotation, RSI, crypto trend or breakout, and more), optimization, walk-forward and Monte Carlo (india-options-walk-forward for options, others for shares, futures and crypto), a signal scanner, an indicator dashboard, a Telegram alert, or an OpenScript study or strategy. " +
        "Without id it lists the templates, filtered by market and engine. With id it returns the full code, the settings to change first, requirements, assumptions and limits. For research only: no template sends an order.",
      inputSchema: {
        id: z.string().max(100).optional().describe("The id of one template, such as india-supertrend-vwap-options. Leave it out to get the list."),
        market: Market.optional().describe("india for Indian exchanges, crypto for crypto exchanges"),
        engine: Engine.optional().describe(
          "openalgo: openalgo.backtest, Indian exchanges only; it buys options but cannot sell one to open. vectorbt: used for crypto. openscript: for the /trading page. python: scanner, dashboard, alert and Monte Carlo",
        ),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional().describe("Ids of templates that may fit instead"),
        templates: z.array(object("id, title, markets, engine, timeframe, idea")).optional(),
        template: object("file: the name to save it under; code: the whole file, keep its comments about costs and limits; change_first, how_to_run, requirements, assumptions, limits, docs").optional(),
        tested_with: z.record(z.string(), z.string()).optional().describe("Package versions that the templates were tested with"),
        note: z.string().optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ id, market, engine }) => {
      const { templates, tested_with } = await data.need<{ templates: Summary[]; tested_with: Record<string, string> }>("templates/index.json");
      const fits = (t: Summary) => (!market || t.markets.includes(market)) && (!engine || t.engine === engine);

      if (id?.trim()) {
        const wanted = simple(id.trim().replace(/\.(py|oscript)$/i, ""));
        const hit = templates.find((t) => simple(t.id) === wanted || simple(t.title) === wanted);
        if (hit) return answer({ found: true, template: await data.need(`templates/${hit.id}.json`), tested_with, note: NOTE });
        const suggestions = suggest(id, templates);
        return answer({
          found: false,
          message: `There is no template "${id.slice(0, 60)}". ${suggestions.length ? "These are the closest ones." : "Call this tool without id to see the list."}`,
          suggestions,
        });
      }

      const hits = templates.filter(fits);
      if (!hits.length) {
        const other = templates.filter((t) => !market || t.markets.includes(market)).map((t) => t.id);
        return answer({
          found: false,
          message:
            engine === "openalgo" && market === "crypto"
              ? NO_CRYPTO_ENGINE
              : `There is no ${engine} template for ${market}.${engine === "vectorbt" ? " For Indian exchanges the templates use openalgo.backtest, which knows the Indian costs, lot sizes and session times." : ""}`,
          suggestions: other,
        });
      }
      return answer({ found: true, templates: hits, tested_with, note: NOTE });
    },
  );
};

/** By name first, then by the words that a title or an idea shares with the question. */
function suggest(id: string, templates: Summary[]): string[] {
  const words = id.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const shared = templates
    .map((t) => {
      const text = `${t.id} ${t.title} ${t.idea}`.toLowerCase();
      return { id: t.id, score: words.filter((w) => text.includes(w)).length };
    })
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((t) => t.id);
  return [...new Set([...nearest(id, templates.map((t) => t.id), 3), ...shared])].slice(0, 5);
}
