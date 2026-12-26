import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { sendsOrders } from "../src/orders.ts";
import { MAX_CHARS } from "../src/result.ts";
import type { ExampleCode, ExampleIndex, ExampleList } from "../src/tools/examples.ts";
import type { IndicatorIndex, PythonIndicator } from "../src/tools/indicators.ts";
import type { ReleaseIndex } from "../src/tools/releases.ts";
import { call, connect } from "./helper.ts";

const DATA = new URL("../data/", import.meta.url);
const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, DATA), "utf8")) as T;
const files = ["sdk", "examples", "indicators", "releases"].flatMap((folder) =>
  readdirSync(new URL(`${folder}/`, DATA), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".json")).map((f) => `${folder}/${f}`),
);

let client: Client;
before(async () => {
  client = await connect();
});

/* ---- The order filter ---- */

const SENDS: Record<string, string> = {
  "a raw HTTP call": 'requests.post("http://127.0.0.1:5000/api/v1/placeorder", json=payload)',
  "a path in pieces": 'requests.post(base + "/api/v1/" + "smartorder", json=payload)',
  "a smart order": 'client.placesmartorder(symbol="SBIN", position_size=0)',
  "a basket": "client.basket_order(orders)",
  "a split order": "await client.SplitOrderAsync(request);",
  "a GTT": "url = host + '/api/v1/placegttorder'",
  "an options order": 'client.optionsmultiorder(underlying="NIFTY", legs=legs)',
  "a strategy webhook": "fetch(`${host}/strategy/webhook/${id}`, { method: 'POST' })",
  "the webhook class": "from openalgo import api, Strategy",
  "closing positions": 'client.closeposition(strategy="x")',
  "cancelling all in R": "client$cancelallorder()",
  "cancelling with curl": "curl -X POST http://127.0.0.1:5000/api/v1/cancelallorder -d '{}'",
  "a formula in Excel": '=oa_placeorder("x")',
  "a live session": "import openalgo.backtest as bt\nbt.live(EmaCrossover, client)",
  "a live session under another name": "import openalgo.backtest as b\nb.live(X)",
  "a method by name": 'getattr(client, "placeorder")(**order)',
  "an order body": 'requests.post(url, json={"action": "BUY", "product": "MIS", "quantity": 1})',
  "leaving sandbox mode": 'requests.post(host + "/api/v1/analyzer/toggle", json={"mode": False})',
  "a helper that hides it": "place_order(client)",
};

const READS: Record<string, string> = {
  "the order book": "client.orderbook()",
  "the GTT order book": "client.gttorderbook()",
  "the status of an order": 'client.orderstatus(order_id="1", strategy="x")',
  "an open position": 'client.openposition(symbol="SBIN", exchange="NSE", product="MIS")',
  "order updates": "client.subscribe_orders(on_order)",
  "margin of a position": 'client.margin(positions=[{"action": "BUY", "product": "NRML", "quantity": "65"}])',
  "a simulated order": "self.buy(qty=10, stop=bt.pct(2))",
  "a simulated cancel": "self.cancel_all()",
  "a VectorBT portfolio": "vbt.Portfolio.from_orders(close, size)",
  "orders of a result": "print(result.orders.tail())",
  "an OpenScript strategy": 'strategy("EMA cross")\nbuy()\nexit("stop", stop = low)',
  "a message": 'send_telegram("position closed")',
  "quotes over HTTP": 'fetch(host + "/api/v1/quotes", { method: "POST" })',
};

test("the order filter refuses every way to send an order", () => {
  for (const [what, code] of Object.entries(SENDS)) assert.ok(sendsOrders(code), what);
});

test("the order filter lets reading and simulated orders through", () => {
  for (const [what, code] of Object.entries(READS)) assert.equal(sendsOrders(code), null, what);
});

test("the order filter knows the strategy webhook and helpers with other names", () => {
  for (const code of [
    "strategy.stop()", "strategy.long_entry(leg_id=1)", 'strategy.start("sandbox")', "s$long_entry()", "strategy.Signal(\"long_entry\");",
    'place_with_retry(client, symbol="SBIN", action="SELL", quantity=1)', "cancel_with_retry(client, order_id)",
    `curl -X POST http://127.0.0.1:5000/strategy/webhook/abc -d '{"action": "long_entry", "leg_id": 1}'`,
  ]) assert.ok(sendsOrders(code), code);
});

test("no example and no SDK entry for a strategy webhook gives code", async () => {
  // These fourteen were once handed out.
  const gone = /(?:python-strategy-management-[123]|openalgo-references-execution-algos-[23]|ninjascript-functions-(?:38|39|40)|mql5-functions-3[345]|matlab-5[67]|r-55)$/;
  const index = json<ExampleIndex>("examples/index.json");
  for (const language of Object.keys(index.languages)) {
    const { examples } = json<ExampleList>(`examples/list/${language}.json`);
    for (const e of examples.filter(({ id }) => gone.test(id))) assert.equal(sendsOrders(json<ExampleCode[]>(`examples/code/${e.file}.json`)[e.at]!.code), null, e.id);
    for (const { file, at, id } of examples) assert.doesNotMatch(json<ExampleCode[]>(`examples/code/${file}.json`)[at]!.code, /\bstrategy[.$](?:start|stop|send|signal|long_entry|long_exit|short_entry|short_exit)\s*\(|(?:place|cancel|modify)_with_retry/i, id);
  }
  for (const language of ["mql5", "ninjatrader"]) {
    for (const topic of ["Start and Stop", "Signal", "Send"]) {
      const { found, entries } = await call(client, "get_sdk_reference", { language, topic });
      assert.equal(found, true, `${language} ${topic}`);
      assert.deepEqual([entries[0].orders, entries[0].example], [true, undefined], `${language} ${topic}`);
    }
  }
});

test("no stored example or SDK example sends an order", () => {
  const index = json<ExampleIndex>("examples/index.json");
  let seen = 0;
  for (const language of Object.keys(index.languages)) {
    for (const e of json<ExampleList>(`examples/list/${language}.json`).examples) {
      const item = json<ExampleCode[]>(`examples/code/${e.file}.json`)[e.at]!;
      assert.equal(sendsOrders(item.code), null, e.id);
      seen += 1;
    }
  }
  assert.ok(seen > 1500, `${seen} examples`);
  for (const row of json<IndicatorIndex>("indicators/python.json").rows) {
    assert.equal(sendsOrders(json<PythonIndicator>(`indicators/python/${row.key}.json`).example ?? ""), null, row.name);
  }
});

/* ---- The data ---- */

test("the data holds no keys, addresses, handles, pictures or oversized files", () => {
  for (const file of files) {
    const text = readFileSync(new URL(file, DATA), "utf8");
    assert.ok(statSync(new URL(file, DATA)).size < 1_000_000, file);
    assert.doesNotMatch(text, /\b[0-9a-f]{40,}\b/i, file);
    assert.doesNotMatch(text, /[\w.]+@(?!example\.)[\w-]+\.(?:com|in|org|net|io)\b/i, file);
    assert.doesNotMatch(text, /github\.com\/(?!marketcalls|openalgo)[\w-]+\?|\((?:by|thanks to) @/i, file);
    assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}\u{2B50}\u{2705}\u{274C}]/u, file);
    assert.doesNotMatch(text, /paper[- ]trading/i, file);
  }
});

/** Every code that this server can hand out, with the place it comes from. */
function* codes(): Generator<[where: string, code: string]> {
  for (const file of files) {
    if (!/^(?:examples\/code|sdk|indicators\/python)\//.test(file)) continue;
    for (const one of [json<any>(file)].flat()) for (const code of [one.code, one.example, one.call]) if (typeof code === "string") yield [file, code];
  }
  for (const { id, install, connect: code } of json<any>("sdk/index.json").languages) for (const one of [install, code]) if (one) yield [`sdk ${id}`, one];
}

test("the key is read from outside the code, in a way that works", () => {
  let shell = 0;
  for (const [where, code] of codes()) {
    // The name of the variable in quotes is no key, unless a function reads the variable.
    assert.doesNotMatch(code, /api_?key\s*[=:]\s*["']OPENALGO_API_KEY["']/i, where);
    // Between single quotes the shell would send the name instead of the key.
    for (const [part] of code.matchAll(/'[^']*'/g)) if (/curl/.test(code)) assert.doesNotMatch(part, /\$OPENALGO_API_KEY/, `${where}: ${part}`);
    if (/curl/.test(code) && code.includes('"$OPENALGO_API_KEY"')) shell += 1;
  }
  assert.ok(shell > 30, `${shell} curl examples`);
  const mql5 = json<any>("sdk/index.json").languages.find((l: any) => l.id === "mql5").connect;
  assert.match(mql5, /input string ApiKey = "";/);
  assert.match(mql5, /api client\(ApiKey, /);
});

test("examples that are wrong are left out, and corrections stand in the text", async () => {
  for (const [, code] of codes()) assert.doesNotMatch(code, /daily_funding|funding_rate \* 3 *\+|fees *= *[^\n]*funding/i);
  const funding = await call(client, "get_code_examples", { topic: "funding rate" });
  assert.ok((funding.examples ?? []).every((e: any) => e.title !== "Modeling Funding Rate in VectorBT"));
  assert.match(funding.notes.join(" "), /crypto-trend-perpetual/);
  for (const language of ["r", "matlab"]) assert.doesNotMatch(files.filter((f) => f.startsWith(`sdk/${language}/`)).map((f) => json<any>(f).text).filter((text) => !/Correction by/.test(text)).join("\n"), /\b2W\b/, language);
});

test("a VectorBT example says at which price it fills", () => {
  let seen = 0;
  for (const e of json<ExampleList>("examples/list/python.json").examples) {
    const { code, needs } = json<ExampleCode[]>(`examples/code/${e.file}.json`)[e.at]!;
    if (!/\bfrom_signals\s*\(/.test(code)) continue;
    seen += 1;
    assert.ok(/VectorBT fills a signal at the close/.test(needs ?? "") || /\bprice\s*=/.test(code) || /\.shift\(1/.test(code), e.id);
  }
  assert.ok(seen > 30);
});

test("OpenAlgo's own backtester is never shown with crypto", () => {
  const list = json<ExampleList>("examples/list/python.json").examples;
  for (const e of list) {
    const { code } = json<ExampleCode[]>(`examples/code/${e.file}.json`)[e.at]!;
    if (/openalgo\.backtest|\bbt\.backtest\(/.test(code)) assert.equal(e.market, "india", e.id);
  }
});

/* ---- get_sdk_reference ---- */

test("the SDK reference gives an overview and one function in full", async () => {
  const all = await call(client, "get_sdk_reference", { language: "python" });
  assert.equal(all.version, "2.4.1");
  assert.ok(all.asOf);
  assert.match(JSON.stringify(all), /OPENALGO_API_KEY/);

  const one = await call(client, "get_sdk_reference", { language: "Python", topic: "history" });
  assert.match(one.entries[0].signature, /history\(.*symbol.*exchange.*interval/s);
  assert.match(one.entries[0].page, /^https:\/\/docs\.openalgo\.in\/trading-platform\/python/);
});

test("order methods are listed and flagged, without an example", async () => {
  for (const [language, topic] of [["python", "placeorder"], ["python", "placesmartorder"], ["python", "cancelallorder"], ["nodejs", "placeOrder"], ["go", "PlaceOrder"]]) {
    const { found, entries } = await call(client, "get_sdk_reference", { language, topic });
    assert.equal(found, true, topic);
    assert.equal(entries[0].orders, true, `${language} ${topic}`);
    assert.equal(entries[0].example, undefined, `${language} ${topic}`);
    assert.ok(entries[0].page, topic);
  }
});

test("no SDK answer carries an example that sends orders", async () => {
  for (const topic of ["order", "basket", "options order", "close position", "live", "quotes", "option chain"]) {
    const { entries = [] } = await call(client, "get_sdk_reference", { language: "python", topic });
    for (const e of entries) assert.equal(sendsOrders(e.example ?? ""), null, `${topic}: ${e.name}`);
  }
});

test("live prices and candles are found in every SDK, whatever they are called", async () => {
  for (const language of ["python", "nodejs", "go", "rust", "dotnet", "java", "r", "matlab", "mql5", "ninjatrader", "excel"]) {
    for (const topic of ["websocket", "streaming", "live data"]) {
      const { found, entries } = await call(client, "get_sdk_reference", { language, topic });
      assert.equal(found, true, `${language} ${topic}`);
      assert.match(entries[0].title ?? entries[0].name, /LTP/, `${language} ${topic}`);
    }
    const { entries } = await call(client, "get_sdk_reference", { language, topic: "candles" });
    assert.match(`${entries[0].name} ${entries[0].title ?? ""}`, /histor/i, language);
  }
});

test("Java says how to install it, and the option chain that it can give the Greeks", async () => {
  const java = await call(client, "get_sdk_reference", { language: "java" });
  assert.match(java.install, /implementation 'in\.openalgo:openalgo:[\d.]+'/);
  assert.match(java.install, /<artifactId>openalgo<\/artifactId>/);
  assert.equal((await call(client, "get_sdk_reference", { language: "java", topic: "maven" })).found, true);
  const { entries } = await call(client, "get_sdk_reference", { language: "python", topic: "optionchain" });
  assert.match(entries[0].parameters.at(-1).text, /with_greeks=True/);
});

test("the SDK reference says so when it does not know a language or topic", async () => {
  const php = await call(client, "get_sdk_reference", { language: "php" });
  assert.equal(php.found, false);
  assert.ok(php.suggestions.includes("python"));
  const topic = await call(client, "get_sdk_reference", { language: "python", topic: "zzzqqq" });
  assert.equal(topic.found, false);
  assert.ok(topic.message);
});

/* ---- get_code_examples ---- */

test("examples for Indian markets", async () => {
  for (const topic of ["RSI scanner", "option chain greeks", "max pain", "transaction costs", "walk-forward", "telegram alert"]) {
    const { found, examples, asOf, notes } = await call(client, "get_code_examples", { topic, market: "india" });
    assert.equal(found, true, topic);
    assert.ok(asOf && notes.length, topic);
    for (const e of examples) {
      assert.ok(["india", "both"].includes(e.market), `${topic}: ${e.title}`);
      assert.match(e.page, /^https:\/\//);
      assert.equal(sendsOrders(e.code), null);
    }
  }
});

test("examples for crypto use what works for crypto", async () => {
  const backtest = await call(client, "get_code_examples", { topic: "backtest EMA crossover", market: "crypto" });
  assert.ok(backtest.examples.some((e: any) => e.market === "crypto"));
  assert.ok(backtest.examples.every((e: any) => !/openalgo\.backtest|\bbt\.backtest\(/.test(e.code)));
  assert.match(backtest.notes.join(" "), /does not take the exchange CRYPTO/);

  const stream = await call(client, "get_code_examples", { topic: "live price stream", market: "crypto" });
  assert.ok(stream.examples.some((e: any) => e.market === "india"));
  assert.match(stream.notes[0], /marked india were written for Indian symbols/);

  const history = await call(client, "get_code_examples", { topic: "download bitcoin history", market: "crypto" });
  assert.equal(history.examples[0].market, "crypto");

  // "Optional API key" is no answer to a question about options.
  const chain = await call(client, "get_code_examples", { topic: "option chain", market: "crypto" });
  assert.equal(chain.found, false);
  assert.match(chain.message, /another market/);
});

test("a question for order code gets the count and the pages, not the code", async () => {
  for (const topic of ["place an order", "basket order", "split order", "close all positions", "webhook order"]) {
    const { leftOut, examples = [] } = await call(client, "get_code_examples", { topic });
    assert.ok(leftOut.count > 0, topic);
    assert.match(leftOut.pages[0], /^https:\/\//, topic);
    assert.match(leftOut.why, /sandbox \(Analyzer\) mode/);
    for (const e of examples) assert.equal(sendsOrders(e.code), null, `${topic}: ${e.title}`);
  }
});

test("examples in other languages, and none in unknown ones", async () => {
  const node = await call(client, "get_code_examples", { topic: "option chain", language: "node" });
  assert.equal(node.language, "javascript");
  const script = await call(client, "get_code_examples", { topic: "supertrend strategy", language: "openscript" });
  assert.match(script.examples[0].code, /version 1/);
  const php = await call(client, "get_code_examples", { topic: "history", language: "php" });
  assert.equal(php.found, false);
  assert.ok(php.suggestions.includes("python"));
  assert.equal((await call(client, "get_code_examples", { topic: "zzz qqq" })).found, false);
});

/* ---- get_indicator ---- */

test("indicators are found by name, short name and alias in both languages", async () => {
  for (const [asked, python, study] of [
    ["bollinger", "ta.bbands", /Bollinger Bands/],
    ["BB", "ta.bbands", /Bollinger Bands/],
    ["supertrend", "ta.supertrend", /Supertrend/],
    ["vwap", "ta.vwap", /VWAP/],
    ["Relative Strength Index", "ta.rsi", /Relative Strength Index/],
  ] as const) {
    const a = await call(client, "get_indicator", { name: asked, language: "python" });
    assert.equal(a.python.name, python, asked);
    assert.match(a.alsoIn, /OpenScript/, asked);
    assert.equal(a.version, "openalgo 2.4.1");
    const b = await call(client, "get_indicator", { name: asked, language: "openscript" });
    assert.match(b.study.title, study, asked);
    assert.match(b.alsoIn, new RegExp(python), asked);
    assert.match(b.version, /^OpenScript \d/);
    assert.ok(b.study.page && b.study.licence, asked);
  }
});

test("the order of outputs and the warnings are those of the library", async () => {
  const get = async (name: string) => (await call(client, "get_indicator", { name, language: "python" })).python;
  assert.deepEqual((await get("bbands")).returns.map((r: any) => r.name), ["upper", "middle", "lower"]);
  assert.match((await get("obv_smoothed")).returnsMore, /\(upper, middle, lower\)/);
  assert.match((await get("supertrend")).warnings.join(" "), /-1 in an uptrend/);
  assert.match((await get("ichimoku")).warnings.join(" "), /Looks ahead: lagging_span/);
  assert.match((await get("fractals")).warnings.join(" "), /Looks ahead/);
  assert.deepEqual((await get("exrem")).parameters.map((p: any) => p.name), ["primary", "secondary"]);
});

test("every function of openalgo.ta is there, checked with a call", () => {
  const { rows } = json<IndicatorIndex>("indicators/python.json");
  assert.equal(rows.length, 128);
  for (const row of rows) {
    const e = json<PythonIndicator>(`indicators/python/${row.key}.json`);
    assert.ok(e.signature.startsWith(`ta.${row.name}(`) && e.returns.length && e.page && e.title && e.text, row.name);
  }
  assert.equal(json<IndicatorIndex>("indicators/openscript.json").rows.length, 503);
});

test("the empty bars name the period they were counted with", () => {
  for (const name of ["sma", "highest", "lowest", "stdev", "wma", "vwma", "roc", "hma", "dema", "tema"]) {
    const { returns, parameters } = json<PythonIndicator>(`indicators/python/${name}.json`);
    const required = parameters.some((p) => /^(?:period|length)$/.test(p.name) && p.required);
    if (required && returns[0]!.emptyBars) assert.match(returns[0]!.emptyBarsWith ?? "", /^(?:period|length) 14$/, name);
  }
  assert.deepEqual(json<PythonIndicator>("indicators/python/sma.json").returns[0], { name: "sma", values: "one number per bar", emptyBars: 13, emptyBarsWith: "period 14" });
});

test("a study with an original under MIT comes with the text of that licence", async () => {
  const ported = await call(client, "get_indicator", { name: "Aroon Oscillator", language: "openscript" });
  assert.match(ported.study.source, /Original work \(c\).*MIT License/);
  assert.match(ported.notes.join(" "), /Permission is hereby granted, free of charge.*this permission notice shall be included.*WITHOUT WARRANTY/);
});

test("market profile, categories and unknown indicators", async () => {
  const profile = await call(client, "get_indicator", { name: "market profile", language: "openscript" });
  assert.equal(profile.study.title, "Futures Profile");
  assert.equal((await call(client, "get_indicator", { name: "market profile", language: "python" })).found, false);
  const volume = await call(client, "get_indicator", { name: "volume", language: "python" });
  assert.ok(volume.others.length > 5);
  for (const language of ["python", "openscript"]) {
    const none = await call(client, "get_indicator", { name: "xyzzy", language });
    assert.equal(none.found, false);
    assert.ok(none.suggestions.length, language);
  }
});

/* ---- get_release_notes ---- */

test("release notes by version", async () => {
  const newest = (await call(client, "get_release_notes")).releases.map((r: any) => r.version);
  const { rows } = json<ReleaseIndex>("releases/index.json");
  assert.deepEqual(newest, rows.slice(0, 10).map((r) => r.version));
  const dates = rows.flatMap((r) => (r.date ? [r.date] : []));
  assert.deepEqual(dates, dates.toSorted().reverse());

  const latest = await call(client, "get_release_notes", { version: "latest" });
  assert.equal(latest.releases[0].version, rows[0]!.version);
  assert.ok(latest.asOf);
  for (const version of ["2.0.1.5", "v2.0.1.5"]) {
    const { releases } = await call(client, "get_release_notes", { version });
    assert.equal(releases[0].date, "2026-07-10");
    assert.match(releases[0].page, /version-2\.0\.1\.5/);
    assert.ok(releases[0].points.length > 5);
  }
});

test("release notes by words, by SDK version, and without a match", async () => {
  const walk = await call(client, "get_release_notes", { query: "when was walk-forward added" });
  assert.ok(walk.firstMention.version);
  assert.ok(walk.pythonLibrary.some((n: any) => n.version === "2.3.0" && /walk/.test(n.text)));
  const sdk = await call(client, "get_release_notes", { version: "2.4.0" });
  assert.match(sdk.message, /Python package/);
  const none = await call(client, "get_release_notes", { version: "9.9" });
  assert.equal(none.found, false);
  assert.ok(none.suggestions.length);
  assert.equal((await call(client, "get_release_notes", { query: "quantum teleport" })).found, false);
});

/* ---- All four ---- */

test("wrong input is refused or answered, and never breaks", async () => {
  const strange = ["constructor", "__proto__", "../index", "%", " ", "x".repeat(200), "<script>", "'; drop"];
  for (const text of strange) {
    for (const [tool, args] of [
      ["get_sdk_reference", { language: text }],
      ["get_sdk_reference", { language: "python", topic: text }],
      ["get_code_examples", { topic: text }],
      ["get_code_examples", { topic: "history", language: text }],
      ["get_indicator", { name: text, language: "python" }],
      ["get_indicator", { name: text, language: "openscript" }],
      ["get_release_notes", { version: text }],
      ["get_release_notes", { query: text }],
    ] as const) {
      const result = await client.callTool({ name: tool, arguments: args });
      const said = JSON.stringify(result.content);
      if (result.isError) assert.match(said, /Input validation/, `${tool} ${JSON.stringify(args)}: ${said}`);
    }
  }
});

test("answers stay within the limit", async () => {
  const size = async (name: string, args: Record<string, unknown>) => JSON.stringify(await call(client, name, args)).length;
  for (const language of Object.keys(json<{ languages: Record<string, unknown> }>("sdk/index.json").languages)) {
    assert.ok((await size("get_sdk_reference", { language })) <= MAX_CHARS, language);
  }
  for (const { version } of json<ReleaseIndex>("releases/index.json").rows) assert.ok((await size("get_release_notes", { version })) <= MAX_CHARS, version);
  for (const language of ["python", "openscript"] as const) {
    for (const { title } of json<IndicatorIndex>(`indicators/${language}.json`).rows) {
      assert.ok((await size("get_indicator", { name: title, language })) <= MAX_CHARS, title);
    }
  }
  for (const topic of json<ExampleIndex>("examples/index.json").topics) assert.ok((await size("get_code_examples", { topic })) <= MAX_CHARS, topic);
});
