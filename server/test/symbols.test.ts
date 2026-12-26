import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { buildSymbol } from "../src/symbols/build.ts";
import { explainSymbol } from "../src/symbols/explain.ts";
import type { Indices } from "../src/symbols/format.ts";
import { call, connect, diskData } from "./helper.ts";

let client: Client;
before(async () => {
  client = await connect();
});
after(() => client.close());

const build = (args: Record<string, unknown>) => call(client, "build_symbol", args);
const explain = (symbol: string, exchange?: string) => call(client, "explain_symbol", { symbol, ...(exchange && { exchange }) });

test("builds the symbols of the docs page", async () => {
  const india = { market: "india" };
  const cases: [Record<string, unknown>, string, string][] = [
    [{ kind: "equity", base: "INFY" }, "INFY", "NSE"],
    [{ kind: "index", base: "Nifty Bank" }, "BANKNIFTY", "NSE_INDEX"],
    [{ kind: "index", base: "SENSEX" }, "SENSEX", "BSE_INDEX"],
    [{ kind: "future", base: "BANKNIFTY", expiry: "24APR24" }, "BANKNIFTY24APR24FUT", "NFO"],
    [{ kind: "future", base: "SENSEX", expiry: "2024-04-24" }, "SENSEX24APR24FUT", "BFO"],
    [{ kind: "future", base: "USDINR", expiry: "10 May 2024" }, "USDINR10MAY24FUT", "CDS"],
    [{ kind: "future", base: "CRUDEOILM", expiry: "20-MAY-24" }, "CRUDEOILM20MAY24FUT", "MCX"],
    [{ kind: "future", base: "726GS2033", expiry: "25APR24" }, "726GS203325APR24FUT", "CDS"],
    [{ kind: "option", base: "nifty", expiry: "28MAR24", strike: 20800, right: "CE" }, "NIFTY28MAR2420800CE", "NFO"],
    [{ kind: "option", base: "VEDL", expiry: "25APR24", strike: 292.5, right: "CE" }, "VEDL25APR24292.5CE", "NFO"],
    [{ kind: "option", base: "USDINR", expiry: "19APR24", strike: 82, right: "CE" }, "USDINR19APR2482CE", "CDS"],
    [{ kind: "option", base: "CRUDEOIL", expiry: "17APR24", strike: 6750, right: "CE" }, "CRUDEOIL17APR246750CE", "MCX"],
    [{ kind: "option", base: "726GS2032", expiry: "25APR24", strike: 97, right: "PE" }, "726GS203225APR2497PE", "CDS"],
    [{ kind: "future", base: "BAJAJ-AUTO", expiry: "28JAN27", exchange: "NFO" }, "BAJAJ-AUTO28JAN27FUT", "NFO"],
  ];
  for (const [args, symbol, exchange] of cases) {
    const built = await build({ ...india, ...args });
    assert.deepEqual([built.valid, built.symbol, built.exchange], [true, symbol, exchange], JSON.stringify(built));
    assert.match(built.check, /only how the symbol is written.*search or symbol endpoint/);
  }
});

test("builds crypto symbols", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ kind: "perpetual", base: "BTC" }, "BTCUSDFUT"],
    [{ kind: "perpetual", base: "eth/usdt" }, "ETHUSDFUT"],
    [{ kind: "perpetual", base: "BTCUSDFUT" }, "BTCUSDFUT"],
    [{ kind: "future", base: "BTC", expiry: "28FEB25" }, "BTC28FEB25FUT"],
    [{ kind: "option", base: "BTC", expiry: "2025-02-28", strike: 80000, right: "CE" }, "BTC28FEB2580000CE"],
    [{ kind: "spot", base: "BTC/INR" }, "BTCINR"],
    [{ kind: "spot", base: "BTCUSDT" }, "BTCUSDT"],
  ];
  for (const [args, symbol] of cases) {
    const built = await build({ market: "crypto", ...args });
    assert.deepEqual([built.valid, built.symbol, built.exchange], [true, symbol, "CRYPTO"], JSON.stringify(built));
  }
});

test("does not build what cannot be right, and says why", async () => {
  const option = { market: "india", kind: "option", base: "NIFTY", strike: 20800, right: "CE" };
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ ...option, expiry: "31FEB26" }, /not a date in the calendar/],
    [{ ...option, expiry: "29FEB27" }, /not a date in the calendar/],
    [{ ...option, expiry: "MAR 2026" }, /no day/],
    [{ ...option, expiry: "03/04/2026" }, /two ways/],
    [{ ...option, expiry: "next thursday" }, /not a date/],
    [option, /needs its expiry date/],
    [{ ...option, expiry: "28MAR24", strike: 0 }, /not a strike price/],
    [{ ...option, expiry: "28MAR24", strike: -5 }, /not a strike price/],
    [{ ...option, expiry: "28MAR24", exchange: "NSE" }, /no symbols of the kind option.*NFO/],
    [{ ...option, expiry: "28MAR24", exchange: "BFO" }, /belongs to NFO/],
    [{ ...option, expiry: "28MAR24", exchange: "CRYPTO" }, /Use NFO/],
    [{ market: "india", kind: "perpetual", base: "NIFTY" }, /crypto word/],
    [{ market: "crypto", kind: "equity", base: "BTC" }, /Indian market word/],
    [{ market: "crypto", kind: "spot", base: "BTC" }, /both coins/],
    [{ market: "crypto", kind: "perpetual", base: "BTC", exchange: "NFO" }, /exchange CRYPTO/],
    [{ market: "india", kind: "equity", base: "Reliance Industries" }, /not a symbol/],
  ];
  for (const [args, why] of cases) {
    const built = await build(args);
    assert.equal(built.valid, false, JSON.stringify(args));
    assert.equal(built.symbol, undefined);
    assert.match(built.problems.join(" "), why);
  }
  await assert.rejects(build({ ...option, expiry: "28MAR24", right: "CALL" }));
});

test("an unknown exchange is accepted and called unknown", async () => {
  const built = await build({ market: "india", kind: "equity", base: "AAPL", exchange: "NASDAQ" });
  assert.deepEqual([built.valid, built.symbol, built.exchange], [true, "AAPL", "NASDAQ"]);
  assert.match(built.notes.join(" "), /unknown to me/);
  const explained = await explain("AAPL", "NASDAQ");
  assert.equal(explained.valid, true);
  assert.match(explained.notes.join(" "), /unknown to me/);
});

test("explains correct symbols", async () => {
  const cases: [string, string | undefined, string | undefined, RegExp][] = [
    ["NIFTY28MAR2420800CE", undefined, "NFO", /Call option.*NIFTY, strike 20800.*Thursday, 28 March 2024/],
    ["VEDL25APR24292.5CE", "NFO", "NFO", /strike 292\.5/],
    ["726GS203225APR2497PE", undefined, "CDS", /Put option.*726GS2032, strike 97/],
    ["USDINR10MAY24FUT", "BCD", "BCD", /Future on USDINR/],
    ["M&M28JAN27FUT", "NFO", "NFO", /Future on M&M/],
    ["INFY", "BSE", "BSE", /share INFY/],
    ["INFY", undefined, undefined, /Written like the share INFY/],
    ["NIFTY28MAR1911500CE", undefined, "NFO", /strike 11500.*28 March 2019/],
    ["RELIANCE28MAR191300CE", undefined, undefined, /strike 1300.*28 March 2019/],
    ["RELIANCE28MAR202900CE", undefined, undefined, /strike 2900.*28 March 2020/],
    ["MCXBULLDEX", "MCX_INDEX", "MCX_INDEX", /index MCXBULLDEX/],
    ["NIFTY", "NSE_INDEX", "NSE_INDEX", /index NIFTY/],
    ["BTCUSDFUT", undefined, "CRYPTO", /Perpetual future on BTC/],
    ["BTC19DEC2644500CE", undefined, "CRYPTO", /strike 44500.*19 December 2026/],
    ["BTCINR", "CRYPTO", "CRYPTO", /spot pair/],
    ["1INCHUSDFUT", "CRYPTO", "CRYPTO", /Perpetual future on 1INCH/],
  ];
  for (const [symbol, exchange, expected, words] of cases) {
    const got = await explain(symbol, exchange);
    assert.equal(got.valid, true, JSON.stringify(got));
    assert.equal(got.exchange, expected, symbol);
    assert.match(got.in_words, words);
    assert.match(got.check, /only how the symbol is written/);
  }
});

test("shows how a wrong or foreign symbol is written in OpenAlgo", async () => {
  const cases: [string, string, string?][] = [
    ["NIFTY24000CE28MAR24", "NIFTY28MAR2424000CE"],
    ["NIFTY 26000 CE 30 DEC 25", "NIFTY30DEC2526000CE"],
    ["nifty28mar2420800ce", "NIFTY28MAR2420800CE"],
    ["NIFTY28MAR202420800CE", "NIFTY28MAR2420800CE"],
    ["NIFTY28MAR2024FUT", "NIFTY28MAR24FUT"],
    ["NIFTY28MAR24", "NIFTY28MAR24FUT"],
    ["NIFTY2441820800CE", "NIFTY18APR2420800CE"],
    ["NIFTY28MAR24C20800", "NIFTY28MAR2420800CE"],
    ["VEDL25APR24292.50CE", "VEDL25APR24292.5CE"],
    ["NSE:SBIN-EQ", "SBIN"],
    ["RELIANCE.NS", "RELIANCE"],
    ["NIFTY 50", "NIFTY"],
    ["^NSEBANK", "BANKNIFTY"],
    ["C-BTC-80000-280225", "BTC28FEB2580000CE"],
    ["BTC-17DEC26-44250-C-USDT", "BTC17DEC2644250CE"],
    ["BTCUSD28Feb2025", "BTC28FEB25FUT"],
    ["BTCUSD", "BTCUSDFUT"],
    ["BTCUSD.P", "BTCUSDFUT"],
    ["B-BTC_USDT", "BTCUSDFUT"],
    ["BTC/USDT:USDT", "BTCUSDFUT"],
    ["BTC/USDT", "BTCUSDT"],
    ["BTC_INR", "BTCINR"],
    ["ETH 3000 PUT 30JAN27", "ETH30JAN273000PE", "CRYPTO"],
    ["BTC-PERP", "BTCUSDFUT"],
    ["BTCFUT", "BTCUSDFUT"],
    ["NIFTY 28-03-2024 20800 CE", "NIFTY28MAR2420800CE"],
    ["NIFTY5030DEC26FUT", "NIFTY30DEC26FUT"],
  ];
  for (const [symbol, right, exchange] of cases) {
    const got = await explain(symbol, exchange);
    assert.equal(got.valid, false, symbol);
    assert.equal(got.correct_symbol, right, JSON.stringify(got));
    assert.ok(got.problems.length, symbol);
    assert.equal((await explain(right)).valid, true, right);
  }
});

test("asks for what is missing instead of guessing it", async () => {
  const cases: [string, RegExp, string?][] = [
    ["NIFTY24APR20800CE", /day of the expiry/],
    ["NIFTY25DEC26000CE", /day of the expiry/],
    ["SBIN25DEC800CE", /day of the expiry/],
    ["BANKNIFTY24APR48500CE", /day of the expiry/],
    ["NIFTY15APR8500CE", /day of the expiry/],
    ["NIFTY24APRFUT", /day of the expiry/],
    ["NIFTY28MAR2420800", /CE or PE/],
    ["NIFTY31FEB2620800CE", /real expiry date/],
    ["USDINR", /expiry date/],
    ["GOLD", /expiry date/, "MCX"],
    ["CRUDEOIL", /expiry date/, "NSE"],
    ["NIFTY 24000 CE", /expiry date/],
    ["NIFTY24000CE", /expiry date/],
    ["NIFTY 03-04-2026 24000 CE", /expiry date/],
    ["RELIANCEFUT", /expiry date/],
    ["NIFTY-I", /expiry date/],
    ["BANKNIFTY1!", /expiry date/],
  ];
  for (const [symbol, needed, exchange] of cases) {
    const got = await explain(symbol, exchange);
    assert.equal(got.valid, false);
    assert.equal(got.correct_symbol, undefined, symbol);
    assert.match(got.still_needed.join(" "), needed);
  }
  for (const text of ["Reliance Industries", "hello world!", "???", "MV-BTC-80000-280225"]) {
    const got = await explain(text);
    assert.deepEqual([got.valid, got.correct_symbol], [false, undefined], text);
  }
  assert.match((await explain("MV-BTC-80000-280225", "CRYPTO")).problems.join(" "), /can still be right/);
});

test("a strike is never taken for a year, and a contract never for a share", async () => {
  const noYear: [string, string][] = [["NIFTY 29 DEC 24500 CE", "24500"], ["NIFTY 30 DEC 27050 CE", "27050"], ["SENSEX 1 JAN 85500 PE", "85500"], ["BANKNIFTY 30 DEC 52000 PE", "52000"], ["NIFTY 26000 CE 29DEC", "26000"], ["RELIANCE 29 DEC 2050 CE", "2050"]];
  for (const [symbol, strike] of noYear) {
    const got = await explain(symbol);
    assert.deepEqual([got.valid, got.correct_symbol, got.parts.strike], [false, undefined, strike], JSON.stringify(got));
    assert.match(got.still_needed.join(" "), /the year of the expiry/);
  }
  const month = await explain("NIFTY 24APR20800CE");
  assert.deepEqual([month.correct_symbol, month.parts.strike], [undefined, "20800"]);
  assert.match(month.still_needed.join(" "), /day of the expiry/);
  const low = await explain("NIFTY 29 DEC 26 500 CE");
  assert.equal(low.correct_symbol, undefined);
  assert.match(low.problems.join(" "), /far below the level of NIFTY/);
  assert.equal((await explain("NIFTY 28MAR2420800 CE")).correct_symbol, "NIFTY28MAR2420800CE");
  for (const symbol of ["NIFTY26D29C26000", "NIFTY2612926000"]) {
    const got = await explain(symbol);
    assert.equal(got.valid, false, symbol);
    assert.match(got.problems.join(" "), /cannot read this/);
  }
  assert.equal((await explain("OPTIDX_NIFTY_29DEC2026_CE_26000")).correct_symbol, "NIFTY29DEC2626000CE");
  assert.equal((await explain("FUTSTK_RELIANCE_29DEC2026_XX_0")).correct_symbol, "RELIANCE29DEC26FUT");
  for (const share of ["3MINDIA", "63MOONS", "360ONE", "20MICRONS"]) assert.equal((await explain(share, "NSE")).valid, true, share);
});

test("an index is no share, and an Indian name is no coin", async () => {
  for (const index of ["INDIAVIX", "NIFTYIT", "NIFTYMETAL", "NIFTY200"]) {
    const got = await explain(index, "NSE");
    assert.deepEqual([got.valid, got.exchange], [false, "NSE_INDEX"], index);
    assert.match(got.in_words, /cannot be traded/);
  }
  assert.match((await explain("NIFTY", "NSE_INDEX")).in_words, /futures and options can be traded/);
  assert.equal((await explain("GIFTNIFTY")).exchange, "GLOBAL_INDEX");
  for (const share of ["SBIN", "RELIANCE"]) {
    const got = await explain(share, "CRYPTO");
    assert.equal(got.valid, false);
    assert.match(got.problems.join(" "), /not a coin that I know.*NSE or BSE/);
  }
  for (const [symbol, exchange] of [["NIFTY", "NSE_INDEX"], ["GOLD", "MCX"], ["NIFTY29DEC2626000CE", "NFO"]] as const) {
    const got = await explain(symbol, "CRYPTO");
    assert.deepEqual([got.valid, got.exchange], [false, exchange], symbol);
  }
  for (const pair of ["USDTINR", "ETHBTC", "SOLUSDT"]) {
    assert.deepEqual([(await explain(pair)).valid, (await explain(pair)).exchange], [true, "CRYPTO"], pair);
    assert.equal((await explain(pair, "CRYPTO")).valid, true, pair);
  }
  assert.match((await build({ market: "crypto", kind: "perpetual", base: "NIFTY" })).problems.join(" "), /Indian market/);
  assert.match((await build({ market: "crypto", kind: "perpetual", base: "NEWCOIN" })).notes.join(" "), /not a coin that I know/);
});

test("commodities may be on NCO or NCDEX as well", async () => {
  for (const [base, exchange] of [["GOLD", "NCO"], ["CRUDEOIL", "NCO"], ["NATURALGAS", "NCO"], ["COTTON", "NCDEX"]] as const) {
    const built = await build({ market: "india", kind: "future", base, expiry: "29JAN27", exchange });
    assert.deepEqual([built.valid, built.exchange], [true, exchange], JSON.stringify(built));
    const got = await explain(`${base}29JAN27FUT`, exchange);
    assert.deepEqual([got.valid, got.exchange], [true, exchange], JSON.stringify(got));
  }
  assert.deepEqual((await build({ market: "india", kind: "future", base: "GOLD", expiry: "29JAN27" })).other_exchanges, ["NCO"]);
  assert.match((await explain("GOLD29JAN27FUT")).notes.join(" "), /NCO/);
  for (const base of ["LEAD", "ALUMINIUM", "GOLDPETAL", "SILVERMIC"]) assert.equal((await build({ market: "india", kind: "future", base, expiry: "29JAN27" })).exchange, "MCX", base);
  assert.equal((await build({ market: "india", kind: "future", base: "GOLD", expiry: "29JAN27", exchange: "NFO" })).valid, false);
});

test("names the exchange that fits", async () => {
  const cases: [string, string, string][] = [
    ["NIFTY28MAR2420800CE", "NSE", "NFO"],
    ["SENSEX24APR24FUT", "NFO", "BFO"],
    ["USDINR19APR2482CE", "NFO", "CDS"],
    ["NIFTY", "NSE", "NSE_INDEX"],
    ["BTC28FEB25FUT", "NFO", "CRYPTO"],
    ["BTCUSDFUT", "NSE", "CRYPTO"],
  ];
  for (const [symbol, wrong, right] of cases) {
    const got = await explain(symbol, wrong);
    assert.equal(got.valid, false, symbol);
    assert.equal(got.exchange, right, symbol);
    assert.equal(got.correct_symbol, undefined, "the symbol itself is right");
  }
});

test("every built symbol is explained as correct", async () => {
  const indices = await diskData().need<Indices>("markets/indices.json");
  const today = new Date("2026-12-26");
  for (const base of ["NIFTY", "SENSEX", "RELIANCE", "BAJAJ-AUTO", "M&M", "CRUDEOIL", "USDINR", "726GS2033", "NIFTYNXT50", "3MINDIA"]) {
    for (const expiry of ["05JAN27", "31DEC26", "29FEB28"]) {
      for (const strike of [undefined, 5, 97.25, 800, 1300, 26000, 80500]) {
        // An index far below its level reads as a mistake, on purpose.
        if (strike && strike < 1000 && /NIFTY|SENSEX/.test(base)) continue;
        const built = buildSymbol({ market: "india", kind: strike ? "option" : "future", base, expiry, ...(strike && { strike, right: "PE" as const }) }, indices, today);
        const back = explainSymbol(built.symbol!, built.exchange, indices, today);
        assert.equal(back.valid, true, JSON.stringify([built, back]));
        assert.deepEqual(back.parts, built.parts);
      }
    }
  }
});

test("long and odd input is answered quickly", async () => {
  for (const text of ["A".repeat(100), "-".repeat(100), "9".repeat(100), "1JAN".repeat(25), "A-1 ".repeat(25)]) {
    const start = process.cpuUsage();
    await explain(text);
    assert.ok(process.cpuUsage(start).user / 1000 < 100, text.slice(0, 8));
  }
});
