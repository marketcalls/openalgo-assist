import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import * as openscript from "openalgo-script";
import { MAX_CHARS } from "../src/result.ts";
import { call, connect } from "./helper.ts";

const FOLDER = new URL("../templates/", import.meta.url);
let client: Client;
let all: any[];

before(async () => {
  client = await connect();
  all = (await call(client, "get_strategy_templates")).templates;
});

const get = (args: Record<string, unknown>) => call(client, "get_strategy_templates", args);

test("the list holds every file and says what each one is for", async () => {
  const files = (await readdir(FOLDER)).filter((name) => /\.(py|oscript)$/.test(name)).map((name) => name.replace(/\.\w+$/, ""));
  assert.deepEqual(all.map((t) => t.id).sort(), files.sort());
  assert.ok(all.length >= 16);
  for (const t of all) assert.ok(t.title && t.idea.length > 40 && t.timeframe && !("code" in t), t.id);
});

test("every template comes with its whole code and stays below the limit", async () => {
  for (const { id } of all) {
    const result = await client.callTool({ name: "get_strategy_templates", arguments: { id } });
    const text = (result.content as { text: string }[])[0]!.text;
    assert.ok(text.length <= MAX_CHARS, `${id}: ${text.length} characters`);
    const { found, template, note } = result.structuredContent as any;
    assert.equal(found, true);
    assert.equal(template.code, await readFile(new URL(template.file, FOLDER), "utf8"));
    assert.match(note, /no template sends an order.*not a forecast/);
    assert.ok(template.change_first.length && template.how_to_run.length && template.requirements.length, id);
    for (const url of template.docs) assert.match(url, /^https:\/\/(docs\.)?openalgo\.in\//);
  }
});

test("India: backtests use OpenAlgo's own engine", async () => {
  const { templates } = await get({ market: "india", engine: "openalgo" });
  assert.ok(templates.length >= 8);
  assert.ok(templates.every((t: any) => t.markets.includes("india") && t.engine === "openalgo"));
  const { template } = await get({ id: "india-opening-range-breakout" });
  assert.match(template.code, /square_off=SQUARE_OFF/);
  assert.match(template.code, /os\.environ\["OPENALGO_API_KEY"\]/);
});

test("crypto: backtests use VectorBT with costs that the user fills in", async () => {
  const { templates } = await get({ market: "crypto" });
  const engines = new Set(templates.map((t: any) => t.engine));
  assert.ok(engines.has("vectorbt") && !engines.has("openalgo"));
  for (const t of templates.filter((x: any) => x.engine === "vectorbt")) {
    const { template } = await get({ id: t.id });
    assert.match(template.code, /EXAMPLES, not your fees/);
    assert.match(template.code, /365/);
    // Indian rules have no place around the clock.
    assert.doesNotMatch(template.code, /09:15|15:30|\bSTT\b|\bMIS\b|\bCNC\b|lots=/, t.id);
  }
});

test("openalgo.backtest with crypto is explained and leads to VectorBT", async () => {
  const answer = await get({ market: "crypto", engine: "openalgo" });
  assert.equal(answer.found, false);
  assert.match(answer.message, /does not support crypto symbols yet/);
  assert.ok(answer.suggestions.includes("crypto-trend-perpetual"));
  for (const id of answer.suggestions) assert.ok(all.find((t) => t.id === id)?.markets.includes("crypto"), id);
});

test("VectorBT for India leads to OpenAlgo's engine", async () => {
  const answer = await get({ market: "india", engine: "vectorbt" });
  assert.equal(answer.found, false);
  assert.match(answer.message, /openalgo\.backtest/);
  assert.ok(answer.suggestions.includes("india-ema-crossover"));
});

test("an id is found however it is written, and a wrong one gets suggestions", async () => {
  for (const id of ["India EMA Crossover", "india_ema_crossover.py", " india-ema-crossover "])
    assert.equal((await get({ id })).template.id, "india-ema-crossover");
  const cases: [string, string][] = [
    ["ema crossover", "india-ema-crossover"],
    ["crypto donchain breakout", "crypto-donchian-breakout"],
    ["supertrend", "india-supertrend"],
    ["scanner", "signal-scanner"],
    ["monte carlo", "monte-carlo-cost-stress"],
    ["funding rate strategy", "crypto-trend-perpetual"],
  ];
  for (const [id, expected] of cases) {
    const answer = await get({ id });
    assert.equal(answer.found, false, id);
    assert.ok(answer.message.length < 200);
    assert.ok(answer.suggestions.includes(expected), `${id}: ${answer.suggestions}`);
  }
  const nothing = await get({ id: "zzzz qqqq" });
  assert.deepEqual([nothing.found, nothing.suggestions], [false, []]);
  assert.match(nothing.message, /without id/);
});

test("a wrong market is refused", async () => {
  const result = await client.callTool({ name: "get_strategy_templates", arguments: { market: "forex" } });
  assert.equal(result.isError, true);
});

/** Bars with trends, one an hour, on a market that never closes. */
function bars(count: number) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let price = 60_000;
  return Array.from({ length: count }, (_, i) => {
    const open = price;
    price *= Math.exp((Math.floor(i / 70) % 2 ? -0.002 : 0.0025) + 0.016 * (random() + random() + random() - 1.5));
    const top = Math.max(open, price) * (1 + 0.002 * random());
    const low = Math.min(open, price) * (1 - 0.002 * random());
    return { time: Date.UTC(2025, 0, 1) + i * 3_600_000, open, high: top, low, close: price, volume: 100, oi: null };
  });
}

async function compile(id: string) {
  const file = openscript.sourceFile(id, openscript.normaliseSource(await readFile(new URL(`${id}.oscript`, FOLDER), "utf8")));
  const found = new openscript.DiagnosticBag();
  const { program } = openscript.emit(file, openscript.check(file, openscript.parse(file, found), found), found, {});
  assert.deepEqual(found.ordered().map((d) => `${d.code} ${d.message}`), []);
  return program!;
}

const instrument = { symbol: "BTCUSDFUT", exchange: "CRYPTO", interval: "1h", timezone: "UTC" };

test("the OpenScript versions are the tested ones", async () => {
  const { tested_with } = await get({ engine: "openscript" });
  assert.equal(tested_with["openalgo-script"], openscript.VERSION);
});

test("the OpenScript study compiles, marks dips and does not look ahead", async () => {
  const program = await compile("openscript-trend-dip-study");
  const marks = (count: number) => {
    const loaded = openscript.loadText(openscript.canonicalise(program), { host: { instrument } } as any);
    assert.ok(loaded.ok);
    const part = bars(3000).slice(0, count);
    const result = loaded.engine.run(part as any, part.map(() => ({ isConfirmed: true })) as any);
    assert.equal((result as any).diagnostic, undefined);
    return [...loaded.engine.column(program.outputs.markers[0]!.channel)].map((v) => (typeof v === "string" ? v : ""));
  };
  const whole = marks(3000);
  assert.ok(whole.filter(Boolean).length >= 5);
  for (const cut of [1200, 2100, 2900]) assert.deepEqual(marks(cut), whole.slice(0, cut));
  assert.equal(program.outputs.alerts.length, 1);
});

/** 5 minute bars of Indian sessions, 75 a day, with a jump over night and trends that change. */
function sessions(days: number) {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const list = [];
  let price = 24_800, drift = 0;
  for (let day = 0; list.length < days * 75; day++) {
    const open = Date.UTC(2026, 8, 7 + day, 3, 45); // 09:15 in India
    if ([0, 6].includes(new Date(open).getUTCDay())) continue;
    price *= 1 + 0.008 * (random() - 0.5);
    for (let i = 0; i < 75; i++) {
      if (random() < 0.04) drift = 0.0009 * (random() - 0.5);
      const from = price;
      price *= 1 + drift + 0.0016 * (random() - 0.5);
      list.push({ time: open + i * 300_000, open: from, high: Math.max(from, price) * (1 + 0.0004 * random()), low: Math.min(from, price) * (1 - 0.0004 * random()), close: price, volume: 100 + Math.floor(900 * random()), oi: null });
    }
  }
  return list;
}

/** The textbook definitions, worked out bar by bar. The first day has no VWAP, and the first 6 bars of a day are not judged. */
function agreementByHand(bars: ReturnType<typeof sessions>, factor = 3, length = 10) {
  let atr = 0, upper = Infinity, lower = -Infinity, trend = 1, before = 0;
  return bars.map((bar, i) => {
    const last = bars[i - 1]?.close ?? bar.close;
    const range = i ? Math.max(bar.high, last) - Math.min(bar.low, last) : bar.high - bar.low;
    atr = i < length ? atr + range / length : atr + (range - atr) / length;
    if (i >= length - 1) {
      const middle = (bar.high + bar.low) / 2;
      upper = middle + factor * atr < upper || last > upper ? middle + factor * atr : upper;
      lower = middle - factor * atr > lower || last < lower ? middle - factor * atr : lower;
      trend = i === length - 1 ? (bar.close <= upper ? -1 : 1) : trend < 0 ? (bar.close > upper ? 1 : -1) : bar.close < lower ? -1 : 1;
    }
    const today = i < 75 ? [] : bars.slice(i - (i % 75), i + 1);
    const volume = today.reduce((sum, b) => sum + b.volume, 0);
    const price = (b: typeof bar) => (b.high + b.low + b.close) / 3;
    const vwap = today.reduce((sum, b) => sum + price(b) * b.volume, 0) / volume;
    const sd = Math.sqrt(today.reduce((sum, b) => sum + (price(b) - vwap) ** 2 * b.volume, 0) / volume);
    const state = today.length <= 6 ? 0 : trend > 0 && bar.close > vwap ? 1 : trend < 0 && bar.close < vwap ? -1 : 0;
    const mark = state && state !== before && Math.abs(bar.close - vwap) <= 2 * sd ? state : 0;
    before = state;
    return { line: i < length ? null : trend > 0 ? lower : upper, trend, vwap: today.length > 1 ? vwap : null, top: vwap + 2 * sd, state, mark };
  });
}

test("the Supertrend and VWAP study: right values, marks only at the start, and closed bars never change", async () => {
  const program = await compile("openscript-supertrend-vwap-study");
  const nifty = { symbol: "TESTFUT", exchange: "NFO", interval: "5m", timezone: "Asia/Kolkata", session: { start: "09:15", end: "15:30", days: [1, 2, 3, 4, 5] }, hasVolume: true };
  const all = sessions(12);
  const run = (count: number, open = false) => {
    const loaded = openscript.loadText(openscript.canonicalise(program), { host: { instrument: nifty } } as any);
    assert.ok(loaded.ok);
    const part = all.slice(0, count);
    const result = loaded.engine.run(part as any, part.map((_, i) => ({ isConfirmed: !open || i < count - 1 })) as any);
    assert.equal((result as any).diagnostic, undefined);
    const column = (channel: any) => [...loaded.engine.column(channel)].map((value) => value ?? null);
    const { plots, markers, alerts } = program.outputs as any;
    const plot = (title: string) => column(plots.find((one: any) => JSON.stringify(one.title).includes(title)).channel) as (number | null)[];
    return {
      up: plot("Supertrend up"), down: plot("Supertrend down"), vwap: plot('"VWAP"'), top: plot("Outer band, top"),
      marks: markers.map((one: any) => column(one.channel).map((value) => typeof value === "string")) as boolean[][],
      alerts: alerts.map((one: any) => column(one.condChannel).map((value) => value === true)) as boolean[][],
    };
  };
  const whole = run(all.length);
  const own = agreementByHand(all);

  const near = (found: number | null | undefined, expected: number | null, what: string) =>
    assert.ok(found === null || expected === null ? found === expected : Math.abs(found! / expected - 1) < 1e-9, `${what}: ${found}, not ${expected}`);
  own.forEach(({ line, trend, vwap, top }, i) => {
    near(whole.up[i], trend > 0 ? line : null, `Supertrend up on bar ${i}`);
    near(whole.down[i], trend < 0 ? line : null, `Supertrend down on bar ${i}`);
    near(whole.vwap[i], vwap, `VWAP on bar ${i}`);
    near(whole.top[i], vwap === null ? null : top, `outer band on bar ${i}`);
  });

  const agreeing = own.filter(({ state }) => state).length;
  const marked = own.filter(({ mark }) => mark).length;
  const late = own.filter(({ state, mark }, i) => state && state !== (own[i - 1]?.state ?? 0) && !mark).length;
  assert.ok(marked >= 10 && late >= 1 && agreeing > 10 * marked, `${marked} marks, ${late} late starts, ${agreeing} bars that agree`);
  assert.deepEqual(whole.marks, [1, -1].map((side) => own.map(({ mark }) => mark === side)));
  assert.deepEqual(whole.alerts, whole.marks);

  // What stood on a closed bar still stands there later. The bar that is still open has no mark yet.
  for (const count of [180, 455, 700]) {
    const early = run(count);
    for (const [name, values] of Object.entries(early)) assert.deepEqual(values, (whole as any)[name].map((one: any) => (Array.isArray(one) ? one.slice(0, count) : one)).slice(0, count), `${name}, ${count} bars`);
  }
  const first = own.findIndex(({ mark }) => mark);
  assert.deepEqual([run(first + 1, true), run(first + 1)].map(({ marks }) => marks.some((side) => side[first])), [false, true]);
});

test("the OpenScript strategy backtests, fills at the next open and does not look ahead", async () => {
  const program = await compile("openscript-donchian-strategy");
  const contract = { currency: "INR", symbol: "BTCUSDFUT", exchange: "CRYPTO", tickSize: 0.5, lotSize: 1, pointValue: 1, digits: 2 };
  const all = bars(3000);
  const trades = (count: number) => {
    const result = openscript.backtest(program, all.slice(0, count) as any, openscript.settingsFor(contract as any), { instrument } as any);
    assert.ok(result.ok);
    assert.deepEqual(result.record.diagnostics, []);
    return result.record.report.trades;
  };
  const whole = trades(3000);
  assert.ok(whole.length >= 10);
  for (const t of whole) {
    assert.equal(t.entryPrice, all[t.openedOnBar]!.open + 0.5); // one tick of slippage
    assert.ok(t.charges > 0);
    const before = all.slice(t.openedOnBar - 21, t.openedOnBar - 1);
    assert.ok(all[t.openedOnBar - 1]!.close > Math.max(...before.map((b) => b.high)));
  }
  const cut = 2100;
  const closed = (list: typeof whole) => list.filter((t) => !t.isOpen && t.closedOnBar! < cut - 1).map((t) => [t.openedOnBar, t.closedOnBar, t.netProfit]);
  assert.deepEqual(closed(trades(cut)), closed(whole));
});

test("an answer takes little CPU time", async () => {
  await get({ id: "crypto-walk-forward" });
  const start = process.cpuUsage();
  for (let i = 0; i < 50; i++) await get({ id: "crypto-walk-forward" });
  const { user, system } = process.cpuUsage(start);
  assert.ok((user + system) / 50 / 1000 < 10, `${(user + system) / 50 / 1000} ms`);
});
