import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Data } from "../data.ts";
import { answer, object, READ_ONLY } from "../result.ts";

/* ---- Words and ranking, shared by the library tools and their build ---- */

const STOP = new Set(
  ("a all an and any are as at be by can code could do does example examples for from get give have how i in into is it its me my need of on or please sample script show some that the " +
    "their then there this to use using want was what when where which will with work write you your openalgo").split(" "),
);

/** The words of a text in a form in which "optimization" and "optimize", "scanner" and "scanning" are the same. */
export function words(text: string): string[] {
  const parts = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return [...new Set(parts.filter((w) => (w.length > 1 || w === "r") && !STOP.has(w)).map(stem))];
}

function stem(word: string): string {
  // "Optional" has nothing to do with options.
  if (/\d/.test(word) || word === "optional") return word;
  const single = word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
  const cut = single.replace(/(ization|isation|izing|ising|izer|iser|ation|ical|ing|ize|ise|ies|ers|er|ed|ie|al|e|y)$/, "");
  if (cut.length < 4) return single;
  return cut.replace(/([bdglmnprt])\1$/, "$1");
}

/** Search words as `rank` reads them. */
export const wordList = (list: string[]) => ` ${list.join(" ")} `;

export interface Searchable {
  /** Words of the title and all other words, both from `wordList`. */
  heads: string;
  words: string;
}

/** Entries that share at least half of the words, best first, without those far behind the best. A rare word counts more than a common one. */
export function rank<T extends Searchable>(entries: T[], search: string[], extra: (entry: T) => number = () => 0): T[] {
  const score = new Array<number>(entries.length).fill(0);
  const hits = new Array<number>(entries.length).fill(0);
  for (const word of search) {
    const key = ` ${word} `;
    const found = entries.map((e) => (e.heads.includes(key) ? 3 : e.words.includes(key) ? 1 : 0));
    const count = found.filter(Boolean).length;
    if (!count) continue;
    const weight = Math.log(1 + entries.length / count);
    found.forEach((f, i) => {
      if (!f) return;
      score[i]! += f * weight;
      hits[i]! += 1;
    });
  }
  const found = entries
    .map((entry, i) => ({ entry, score: hits[i] ? score[i]! + extra(entry) : 0, hits: hits[i]! }))
    .filter((e) => e.score > 0 && e.hits * 2 >= search.length)
    .sort((a, b) => b.score - a.score);
  return found.filter((e) => e.score >= found[0]!.score * 0.4).map((e) => e.entry);
}

/* ---- The tool ---- */

export interface ExampleEntry extends Searchable {
  id: string;
  title: string;
  market: "india" | "crypto" | "both" | "us";
  topics: string[];
  url: string;
  /** The code is in `examples/code/<file>.json`, at this position, and has this many characters. */
  file: string;
  at: number;
  size: number;
}

export interface LeftOut extends Searchable {
  url: string;
}

export interface ExampleIndex {
  asOf: string;
  /** Language to the number of its examples. */
  languages: Record<string, number>;
  topics: string[];
}

/** `examples/list/<language>.json` */
export interface ExampleList {
  examples: ExampleEntry[];
  left: LeftOut[];
}

export interface ExampleCode {
  about?: string;
  imports: string[];
  needs?: string;
  code: string;
  output?: string;
}

/** How a person may write a language. */
const LANGUAGES: Record<string, string> = {
  py: "python", js: "javascript", node: "javascript", nodejs: "javascript", "node.js": "javascript", typescript: "javascript", ts: "javascript", golang: "go", rs: "rust",
  "c#": "csharp", "c sharp": "csharp", dotnet: "csharp", ".net": "csharp", ninjatrader: "csharp", ninjascript: "csharp", mql: "mql5", metatrader: "mql5", mt5: "mql5",
  "metatrader 5": "mql5", shell: "bash", curl: "bash", oscript: "openscript", "openalgo script": "openscript",
};

/** The topics an example can have, and the everyday words that mean them. */
export const TOPICS: Record<string, string> = {
  data: "data history historical candle ohlc quote price download fetch",
  symbols: "symbol instrument expiry lot search",
  account: "holding position orderbook tradebook fund margin portfolio",
  indicators: "indicator rsi ema sma macd supertrend vwap atr bollinger",
  scanners: "scan scanner screener screen filter",
  charts: "chart plot candlestick heatmap draw visualize",
  dashboards: "dashboard streamlit dash app",
  alerts: "alert telegram whatsapp discord slack notification notify message",
  websocket: "websocket stream live tick realtime feed socket subscribe",
  options: "option greek strike straddle strangle pcr iv chain oi pain gamma",
  backtesting: "backtest simulate strategy",
  optimization: "optimize optimization grid sweep parameter",
  "walk-forward": "walk forward out-of-sample",
  robustness: "robust robustness monte carlo overfit permutation",
  costs: "cost charge brokerage fee slippage stt",
  "position-sizing": "size sizing kelly risk quantity",
  reports: "report tearsheet metric sharpe drawdown performance",
  "multi-timeframe": "timeframe resample higher multi",
  calendar: "holiday calendar timing session",
};

const ROOM = 15_000;

export function register(server: McpServer, data: Data): void {
  server.registerTool(
    "get_code_examples",
    {
      title: "Code examples for research",
      description:
        "Use this when the user wants a short piece of OpenAlgo code, or when no template of get_strategy_templates fits: market data, indicators, scanners, charts, dashboards, alerts, WebSocket, " +
        "options analytics, optimization or walk-forward. For a whole backtest start with get_strategy_templates. Returns up to four examples from the OpenAlgo docs and skills, each with its page. Examples that send orders are left out and counted; it never returns one. " +
        "For a full reference of one function use get_sdk_reference or get_indicator.",
      inputSchema: {
        topic: z.string().min(1).max(200).describe('What the code should do, in a few words: "RSI scanner", "option chain greeks", "walk-forward", "telegram alert".'),
        language: z.string().max(40).optional().describe("python (the default, most examples), openscript, javascript, go, rust, csharp, java, r, matlab, mql5 or bash."),
        market: z.enum(["india", "crypto"]).optional().describe("The market the user trades. Symbols, hours, quantities and backtesting differ, so give it when it is known."),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        language: z.string().optional(),
        examples: z
          .array(object("title, page, market (india, crypto, us, or both when the code names none), about, code, imports, needs: what the code uses and does not make itself, output"))
          .optional(),
        more: z.array(z.object({ title: z.string(), market: z.string(), page: z.string() })).optional(),
        leftOut: z.object({ count: z.number(), why: z.string(), pages: z.array(z.string()) }).optional(),
        notes: z.array(z.string()),
        asOf: z.string(),
      },
      annotations: READ_ONLY,
    },
    async ({ topic, language, market }) => {
      const index = await data.need<ExampleIndex>("examples/index.json");
      const asked = (language ?? "python").trim().toLowerCase();
      const wanted = LANGUAGES[asked] ?? asked;
      const notes = marketNotes(market, wanted);
      if (!Object.hasOwn(index.languages, wanted)) {
        return answer({ found: false, message: `There are no examples in ${language}.`, suggestions: Object.keys(index.languages), notes, asOf: index.asOf });
      }

      const list = await data.need<ExampleList>(`examples/list/${wanted}.json`);
      // No example here counts funding, and "funding rate" would find the funds of the account and the rate limits.
      const funding = /\bfunding(?: (?:rates?|fees?|costs?|payments?))?\b/gi;
      const search = words(topic.replace(funding, " "));
      if (funding.test(topic)) notes.unshift(FUNDING);
      if (/\bback ?-?test/i.test(topic) && ["python", "openscript"].includes(wanted)) notes.push("For a whole, tested backtest script to start from, get_strategy_templates is the better source.");
      const left = rank(list.left, search);
      const leftOut = {
        count: left.length,
        why: "Examples near this topic that send, change or cancel orders, or switch sandbox mode off. Connecting code to orders is the user's own step, tried first in sandbox (Analyzer) mode.",
        pages: [...new Set(left.map((e) => e.url))].slice(0, 3),
      };

      const ranked = pick(list.examples, search, topicsOf(search), market);
      if (!ranked.length) {
        const elsewhere = market && pick(list.examples, search, topicsOf(search), undefined).length ? " There are examples for another market: ask without market to see them." : "";
        const message = notes[0] === FUNDING ? `No example here counts funding.${elsewhere}` : `No ${wanted} example matches "${topic}"${market ? ` for ${market}` : ""}.${elsewhere}`;
        return answer({ found: false, message, suggestions: index.topics, language: wanted, leftOut, notes, asOf: index.asOf });
      }

      const examples = [];
      const shown = new Set<string>();
      let room = ROOM;
      for (const e of ranked) {
        if (examples.length === 4 || (examples.length && room < 1500)) break;
        if (e.size + 600 > room || shown.has(e.title)) continue;
        const item = (await data.need<ExampleCode[]>(`examples/code/${e.file}.json`))[e.at]!;
        shown.add(e.title);
        room -= e.size + 600;
        examples.push({ id: e.id, title: e.title, market: e.market, topics: e.topics, page: e.url, ...item });
      }
      const more = [...new Map(ranked.filter((e) => !shown.has(e.title)).map((e) => [e.title, { title: e.title, market: e.market, page: e.url }])).values()].slice(0, 6);
      if (market === "crypto" && examples.some((e) => e.market === "india")) {
        notes.unshift("Examples marked india were written for Indian symbols. For crypto change the exchange to CRYPTO and the symbol, and check quantities and hours: crypto trades around the clock and can have fractions.");
      }
      return answer({ found: true, language: wanted, examples, ...(more.length ? { more } : {}), leftOut, notes, asOf: index.asOf });
    },
  );
}

/** What works on any market once exchange and symbol are changed. Backtests, charges, sessions and options do not. */
const PORTABLE = new Set(["data", "symbols", "indicators", "charts", "dashboards", "alerts", "websocket", "scanners", "multi-timeframe"]);

function pick(all: ExampleEntry[], search: string[], topics: Set<string>, market: "india" | "crypto" | undefined): ExampleEntry[] {
  const same = (e: ExampleEntry) => e.topics.filter((t) => topics.has(t)).length;
  const order = (entries: ExampleEntry[]) =>
    rank(entries, search, (e) => (same(e) ? same(e) * 4 + (e.market === market ? 1 : 0) - (!market && e.market === "us" ? 4 : 0) - (e.size > 9000 ? 2 : 0) - (e.size < 200 ? 1 : 0) : 0));
  const own = order(all.filter((e) => !market || e.market === market || e.market === "both"));
  if (market !== "crypto") return own;
  const written = own.filter((e) => e.market === "crypto");
  const near = all.filter((e) => e.market === "crypto" && same(e) > 0 && !written.includes(e)).sort((a, b) => same(b) - same(a));
  const neutral = own.filter((e) => e.market === "both" && (same(e) > 0 || !topics.size));
  const indian = neutral.length > 1 ? [] : order(all.filter((e) => e.market === "india" && same(e) > 0 && e.topics.every((t) => PORTABLE.has(t))));
  return [...written, ...neutral.slice(0, 2), ...near.slice(0, 1), ...neutral.slice(2), ...indian, ...near.slice(1)];
}

function topicsOf(search: string[]): Set<string> {
  const found = Object.entries(TOPICS).filter(([topic, meaning]) => words(topic).every((w) => search.includes(w)) || words(meaning).some((w) => search.includes(w)));
  return new Set(found.map(([topic]) => topic));
}

const FUNDING =
  "Funding of a crypto perpetual is no fee for each order: it is due every few hours on the position held then. VectorBT does not count it. The template crypto-trend-perpetual of get_strategy_templates does, with the right sign.";

function marketNotes(market: string | undefined, language: string): string[] {
  const notes = language === "openscript" ? [] : ["The code reads the API key from the environment variable OPENALGO_API_KEY. Never put a key in the code or in the chat."];
  if (market === "crypto") {
    notes.push(
      "OpenAlgo's own Python backtester (openalgo.backtest) does not take the exchange CRYPTO yet. Python backtests on crypto use VectorBT.",
      "An example marked both names no market: use the exchange CRYPTO with a symbol from build_symbol, and leave out Indian hours, lots and charges.",
    );
  } else if (!market) {
    notes.push("Indian and crypto markets differ in symbols, hours, quantities and backtesting. If the user's market is known, ask again with market.");
  }
  return notes;
}
