import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Data } from "../data.ts";
import { answer, nearest, object, READ_ONLY, simple } from "../result.ts";
import { rank, words, type Searchable } from "./examples.ts";

/** `sdk/index.json` */
export interface SdkIndex {
  asOf: string;
  /** Version of the Python library that the signatures were read from. */
  library: string;
  languages: SdkLanguage[];
  other: string;
}

export interface SdkLanguage {
  id: string;
  title: string;
  aliases: string[];
  /** A library, worksheet functions, or a guide to connect a platform. */
  kind: "sdk" | "functions" | "guide";
  page: string;
  version?: string;
  install?: string;
  connect?: string;
}

/** `sdk/<language>.json` */
export interface SdkList {
  groups: string[];
  rows: SdkRow[];
}

export interface SdkRow extends Searchable {
  key: string;
  name: string;
  title?: string;
  group: string;
  text: string;
  orders?: true;
}

/** `sdk/<language>/<key>.json` */
export interface SdkEntry {
  name: string;
  title?: string;
  group: string;
  signature?: string;
  text: string;
  parameters?: { name: string; type?: string; default?: string; required?: true; text?: string }[];
  returns?: string;
  example?: string;
  response?: string;
  note?: string;
  page: string;
  orders?: true;
  undocumented?: true;
}

const ROOM = 15_000;

export function register(server: McpServer, data: Data): void {
  server.registerTool(
    "get_sdk_reference",
    {
      title: "SDK reference",
      description:
        "Use this when the user writes code with an OpenAlgo SDK or connects a platform and you need exact function names, parameters or settings: Python (with openalgo.backtest), Node.js, Go, Rust, " +
        ".NET, Java, R, MATLAB, MetaTrader 5, NinjaTrader, Excel, Google Sheets, AmiBroker, TradingView, Chartink, GoCharting, n8n. Without topic it lists the names. Functions that send orders are " +
        "named and explained, without code. It does not cover indicators (get_indicator) or the raw REST API (get_api_reference).",
      inputSchema: {
        language: z.string().min(1).max(40).describe("The language or platform: python, nodejs, go, rust, dotnet, java, r, matlab, mql5, ninjatrader, excel, googlesheets, amibroker, tradingview, chartink, gocharting, n8n, telegram, whatsapp."),
        topic: z.string().max(200).optional().describe('A function ("history", "bt.walk_forward", "Strategy.buy"), a group ("Options") or words ("option chain", "position size"). Leave out for the list of names.'),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        language: z.string().optional(),
        version: z.string().optional().describe("The SDK version this is about; missing when the docs name none"),
        page: z.string().optional(),
        install: z.string().optional(),
        connect: z.string().optional(),
        entries: z.array(object("name, signature, text, parameters, returns, example, response, page; orders: true when it sends or changes orders, then there is no example; undocumented: true when only the library itself describes it")).optional(),
        groups: z.array(z.object({ group: z.string(), names: z.array(z.string()), orders: z.boolean().optional() })).optional(),
        more: z.array(z.object({ name: z.string(), text: z.string() })).optional(),
        notes: z.array(z.string()).optional(),
        asOf: z.string(),
      },
      annotations: READ_ONLY,
    },
    async ({ language, topic }) => {
      const index = await data.need<SdkIndex>("sdk/index.json");
      const asked = language.trim().toLowerCase();
      const about = index.languages.find((l) => l.id === asked || simple(l.title) === simple(asked) || l.aliases.includes(asked)) ?? index.languages.find((l) => simple(asked) !== "" && simple(l.id) === simple(asked));
      if (!about) {
        const known = index.languages.map((l) => l.id);
        const near = nearest(language, known, 3);
        return answer({ found: false, message: `OpenAlgo's docs have no SDK or guide for "${language}". Any language can call the REST API: use get_api_reference.`, suggestions: near.length ? near : known, asOf: index.asOf });
      }
      const list = await data.need<SdkList>(`sdk/${about.id}.json`);
      const base = {
        language: about.title,
        ...(about.version ? { version: about.version } : {}),
        page: about.page,
        asOf: index.asOf,
      };
      const notes = about.id === "python" ? [`Signatures were read from the installed openalgo ${index.library}. An older installation can lack some of them.`] : about.kind === "sdk" && !about.version ? ["The docs name no version of this SDK."] : [];

      if (!topic?.trim()) {
        const groups = list.groups.map((group) => {
          const rows = list.rows.filter((r) => r.group === group);
          return { group, names: rows.map((r) => r.name), ...(rows.every((r) => r.orders) ? { orders: true } : {}) };
        });
        return answer({
          found: true,
          ...base,
          ...(about.install ? { install: about.install } : {}),
          ...(about.connect ? { connect: about.connect } : {}),
          groups: about.id === "python" ? groups.map(shorten) : groups,
          notes: [...notes, ...(about.install ? [] : ["How to install or connect it is on the page."]), "Ask again with topic for parameters, text and an example."],
        });
      }

      const { exact, rows } = find(list, topic);
      if (!rows.length) {
        const names = list.rows.map((r) => r.title ?? r.name);
        const near = nearest(topic, names);
        return answer({ found: false, message: `The ${about.title} reference has nothing called "${topic}". It is not documented under that name.`, suggestions: near.length ? near : list.groups.slice(0, 12), ...base });
      }
      const entries: SdkEntry[] = [];
      let room = ROOM;
      for (const row of rows.slice(0, exact ? 3 : 4)) {
        const entry = await data.need<SdkEntry>(`sdk/${about.id}/${row.key}.json`);
        const size = JSON.stringify(entry).length;
        if (entries.length && size > room) continue;
        room -= size;
        entries.push(size > ROOM ? trim(entry) : entry);
      }
      const shown = new Set(entries.map((e) => e.name + e.page));
      const more = rows.filter((r) => !entries.some((e) => e.name === r.name && (e.title ?? "") === (r.title ?? ""))).slice(0, 12);
      return answer({ found: true, ...base, entries, ...(more.length && shown.size ? { more: more.map((r) => ({ name: r.title ?? r.name, text: r.text })) } : {}), ...(notes.length ? { notes } : {}) });
    },
  );
}

/** What people say for the live prices and for the past ones. Every SDK has both, under names of its own. */
const STREAM = /^(?:web ?sockets?|ws|streams?|streaming|(?:live|real ?time)(?: (?:data|prices?|ticks?|feed|quotes?|market data))?|ticks?|(?:data |price )?feed)$/;
const HISTORY = /^(?:candles?|candlesticks?|ohlcv?|bars?|historical|past)(?: (?:data|prices?|bars?|candles?))?$/;

/** By name first ("history", "bt.size.percent", "Strategy.buy"), then by group, then by words. */
function find(list: SdkList, asked: string): { exact: boolean; rows: SdkRow[] } {
  const said = asked.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (STREAM.test(said)) {
    // First how to connect and the prices, then the finer points.
    const first = (r: SdkRow) => [/\bltp\b.*streaming|ws_ltp/i, /connection notes|\bconnect\b|ws_connect/i, /\(streaming\)|ws_(?:quote|depth)/i].findIndex((what) => what.test(`${r.name} ${r.title ?? ""}`));
    const place = (r: SdkRow) => (first(r) < 0 ? 9 : first(r));
    const rows = list.rows.filter((r) => /socket|stream/i.test(`${r.group} ${r.name} ${r.title ?? ""}`)).sort((a, b) => place(a) - place(b));
    if (rows.length) return { exact: false, rows };
  }
  const topic = HISTORY.test(said) ? "history" : asked;
  const want = simple(topic.replace(/\(.*$/, "").replace(/^(?:openalgo\.backtest|openalgo|self|result)\./, ""));
  const last = (name: string) => name.split(/[._]?(?=\.)/).at(-1)!;
  const names = list.rows.filter((r) => simple(r.name) === want || (r.title !== undefined && simple(r.title) === want) || simple(last(r.name)) === want || simple(r.name).replace(/^(?:client|bt|oa)/, "") === want);
  if (names.length) {
    const inside = names.length === 1 ? list.rows.filter((r) => r !== names[0] && r.name.startsWith(`${names[0]!.name}.`)) : [];
    return { exact: true, rows: [...names.sort((a, b) => a.name.length - b.name.length), ...inside] };
  }
  const group = list.groups.find((g) => simple(g) === want || simple(g.replace(/^Backtesting: /, "")) === want);
  if (group) return { exact: false, rows: list.rows.filter((r) => r.group === group) };
  return { exact: false, rows: rank(list.rows, words(topic.replace(/[_.]/g, " "))) };
}

/** Python has many names below `bt.Strategy` and the results; the list shows them without the repeated start. */
function shorten(group: { group: string; names: string[]; orders?: boolean }): { group: string; names: string[]; orders?: boolean } {
  return { ...group, names: group.names.map((n, i) => (i && n.split(".").length > 2 && /^bt\.[A-Z]/.test(n) ? `.${n.split(".").at(-1)}` : n)) };
}

const trim = (e: SdkEntry): SdkEntry => ({ ...e, text: `${e.text.slice(0, 4000)} (cut, the page has the rest)`, ...(e.example ? { example: e.example.slice(0, 3000) } : {}) });
