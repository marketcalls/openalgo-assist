import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { ApiIndex } from "../src/tools/api.ts";
import type { BrokerIndex } from "../src/tools/brokers.ts";
import { MAX_CHARS } from "../src/result.ts";
import { call, connect, diskData } from "./helper.ts";

let client: Client;
before(async () => {
  client = await connect();
});
after(() => client.close());

const index = await diskData().need<ApiIndex>("api/index.json");
const api = (endpoint?: string) => call(client, "get_api_reference", endpoint === undefined ? {} : { endpoint });

test("the tools say when to use them and stay small", async () => {
  const mine = ["get_api_reference", "get_market_rules", "get_supported_brokers", "build_symbol", "explain_symbol"];
  const { tools } = await client.listTools();
  for (const name of mine) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.match(tool.description!, /^Use this when/);
    assert.match(tool.description!, /does not/);
    assert.ok(JSON.stringify(tool.inputSchema).length < 5000, name);
    assert.equal(tool.annotations?.readOnlyHint, true);
    for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {})) assert.ok((schema as { description?: string }).description, `${name}.${field}`);
  }
});

test("the list has every endpoint in its group", async () => {
  const { groups } = await api();
  const lines = groups.flatMap((g: { endpoints: string[] }) => g.endpoints);
  assert.equal(lines.length, index.endpoints.length);
  assert.equal(index.endpoints.filter((e) => e.operation).length, 77, "operations in the OpenAPI file");
});

test("every endpoint is found by name, operation and path, and its answer fits", async () => {
  for (const e of index.endpoints) {
    const asked = [e.name, e.title, ...(e.operation ? [e.operation, `${e.method} ${e.path}`] : [])];
    for (const words of asked) assert.equal((await api(words)).endpoint?.name, e.name, words);
    const { endpoint } = await api(e.name);
    const size = JSON.stringify(endpoint).length;
    assert.ok(size < MAX_CHARS, `${e.name}: ${size}`);
    assert.match(endpoint.page, /^https:\/\/docs\.openalgo\.in\//);
    assert.ok(endpoint.what, e.name);
  }
});

test("plain words find the endpoint", async () => {
  const asked: Record<string, string> = {
    "place order": "placeorder",
    "how do I place an order": "placeorder",
    "option chain": "optionchain",
    "options chain nifty": "optionchain",
    "historical data": "history",
    "get candles": "history",
    "lot size": "symbol",
    "cancel all orders": "cancelallorder",
    "implied volatility": "optiongreeks",
    "http://127.0.0.1:5000/api/v1/quotes": "quotes",
    "market open time": "market-timings",
    holidays: "market-holidays",
    websocket: "websocket",
    "live ticks": "websocket",
    "rate limits": "rate-limits",
    "tradingview webhook": "strategy-webhook",
    balance: "funds",
  };
  for (const [words, name] of Object.entries(asked)) assert.equal((await api(words)).endpoint?.name, name, words);
});

test("unclear words give a choice, unknown ones no invented endpoint", async () => {
  const both = await api("live price of BTC");
  assert.ok(both.matches.some((m: string) => m.startsWith("quotes:")) && both.matches.some((m: string) => m.startsWith("websocket:")));
  const typo = await api("placeordr");
  assert.equal(typo.found, false);
  assert.ok(typo.suggestions.includes("placeorder"));
  for (const words of ["kill switch", "leverage", "!!!", "ä"]) {
    const none = await api(words);
    assert.equal(none.found, false, words);
    assert.match(none.message, /Do not guess/);
  }
});

test("endpoints that send orders are marked and point to sandbox mode", async () => {
  const expected = [
    "basketorder", "cancelallorder", "cancelgttorder", "cancelorder", "closeposition", "modifygttorder", "modifyorder", "optionsmultiorder", "optionsorder", "placegttorder",
    "placeorder", "placesmartorder", "splitorder", "strategy-close-all", "strategy-close-leg", "strategy-start", "strategy-stop", "strategy-webhook",
  ];
  assert.deepEqual(index.endpoints.filter((e) => e.sends_orders).map((e) => e.name).sort(), expected);
  for (const name of expected) {
    const { endpoint } = await api(name);
    assert.equal(endpoint.sends_orders, true);
    assert.match(endpoint.orders_note, /sandbox/i);
  }
  assert.equal((await api("quotes")).endpoint.sends_orders, false);
});

test("the strategy webhook is explained without a ready request", async () => {
  const { endpoint, ...rest } = await call(client, "get_api_reference", { endpoint: "strategy webhook" });
  const text = JSON.stringify({ endpoint, rest });
  assert.doesNotMatch(text, /curl -X POST[^"]*strategy\/webhook/);
  assert.match(text, /order code left out/);
});

test("placeorder has the fields of the server and no leverage", async () => {
  const { endpoint } = await api("placeorder");
  const names = endpoint.fields.map((f: { name: string }) => f.name);
  for (const name of ["apikey", "strategy", "symbol", "exchange", "action", "quantity"]) assert.ok(names.includes(name), name);
  assert.ok(!names.includes("leverage"));
  assert.match(endpoint.crypto_note, /leverage/);
  assert.match(endpoint.unknown_fields, /400/);
  const action = endpoint.fields.find((f: { name: string }) => f.name === "action");
  assert.ok(action.allowed.includes("BUY") && action.allowed.includes("SELL"));
});

test("no answer holds a key or an e-mail address", async () => {
  for (const e of index.endpoints) {
    const text = JSON.stringify(await api(e.name));
    assert.doesNotMatch(text, /\b[0-9a-f]{40,}\b/, e.name);
    assert.doesNotMatch(text, /[\w.]+@(gmail|yahoo|outlook|marketcalls)\./i, e.name);
    assert.doesNotMatch(text, /paper trading/i, e.name);
  }
  assert.match((await api("quotes")).endpoint.api_key, /OPENALGO_API_KEY.*never paste/);
});

const TOPICS = ["exchanges", "symbol_format", "order_types", "products", "quantity", "sessions", "backtesting", "brokers"];

test("every market topic has facts with a page, and the markets are not mixed", async () => {
  for (const market of ["india", "crypto"]) {
    for (const topic of TOPICS) {
      const rules = await call(client, "get_market_rules", { market, topic });
      assert.ok(rules.facts.length >= 3, `${market} ${topic}`);
      for (const { fact, page } of rules.facts) {
        assert.match(page, /^https:\/\/docs\.openalgo\.in\//, fact);
        assert.doesNotMatch(fact, market === "india" ? /\bCRYPTO\b|Delta Exchange|CoinDCX/ : /\b(NFO|BFO|MCX|NIFTY)\b/, `${market} ${topic}`);
      }
    }
  }
});

test("what differs between the crypto exchanges says for which it is", async () => {
  for (const topic of ["quantity", "products"]) {
    const { facts } = await call(client, "get_market_rules", { market: "crypto", topic });
    const only = new Set(facts.map((f: { only_for?: string }) => f.only_for).filter(Boolean));
    assert.deepEqual([...only].sort(), ["CoinDCX", "Delta Exchange"], topic);
  }
});

test("lot size comes from the instrument, and crypto has no openalgo.backtest", async () => {
  for (const market of ["india", "crypto"]) {
    const { facts } = await call(client, "get_market_rules", { market, topic: "quantity" });
    assert.ok(facts.some((f: { fact: string }) => /lot ?size/i.test(f.fact) && /from the symbol endpoint/.test(f.fact)), market);
  }
  const { facts } = await call(client, "get_market_rules", { market: "crypto", topic: "backtesting" });
  assert.ok(facts.some((f: { fact: string }) => /openalgo\.backtest/.test(f.fact) && /not|refuse/i.test(f.fact)));
});

test("a market or topic that does not exist is refused with the known ones", async () => {
  for (const args of [{ market: "us", topic: "sessions" }, { market: "india", topic: "taxes" }, { market: "india" }]) await assert.rejects(call(client, "get_market_rules", args), /india|exchanges/);
});

const brokers = (args = {}) => call(client, "get_supported_brokers", args);

test("all 40 broker plugins, by market and by exchange", async () => {
  const all = await brokers();
  assert.equal(all.count, 40);
  assert.deepEqual((await brokers({ market: "crypto" })).brokers.map((b: { name: string }) => b.name).sort(), ["CoinDCX", "Delta Exchange"]);
  assert.equal((await brokers({ market: "india" })).count, 38);
  assert.deepEqual((await brokers({ exchange: "ncdex" })).brokers.map((b: { code: string }) => b.code), ["nuvama"]);
  assert.ok((await brokers({ exchange: "MCX" })).count > 20);
});

test("one broker, by code, name or inside a question", async () => {
  const { brokers: known } = await diskData().need<BrokerIndex>("brokers/index.json");
  for (const b of known) {
    for (const words of [b.code, b.name]) {
      const found = await brokers({ broker: words });
      assert.ok(found.brokers.some((x: { code: string }) => x.code === b.code), words);
    }
    const one = (await brokers({ broker: b.code })).brokers.find((x: { code: string }) => x.code === b.code);
    assert.ok(one.login && one.keys_to_save && one.page, b.code);
  }
  const delta = await brokers({ broker: "delta exchange" });
  assert.equal(delta.count, 1);
  assert.equal(delta.brokers[0].leverage_setting, true);
  assert.ok(!delta.general.some((g: { fact: string }) => /Indian broker/.test(g.fact)));
  assert.equal((await brokers({ broker: "coin dcx" })).brokers[0].code, "coindcx");
});

test("a crypto exchange without a plugin: the two that OpenAlgo has are named", async () => {
  for (const broker of ["Binance", "Bybit", "can I use Coinbase"]) {
    const answer = await call(client, "get_supported_brokers", { broker });
    assert.equal(answer.found, false, broker);
    assert.match(answer.message, /For crypto, OpenAlgo has .*Delta Exchange/, broker);
    assert.match(answer.message, /CoinDCX/i, broker);
    assert.equal(answer.suggestions.length, 2, broker);
  }
});

test("a broker or exchange that is not there", async () => {
  assert.equal((await brokers({ broker: "Binance" })).found, false);
  assert.ok((await brokers({ broker: "Zerodah" })).suggestions.includes("Zerodha"));
  const nasdaq = await brokers({ exchange: "NASDAQ" });
  assert.equal(nasdaq.found, false);
  assert.match(nasdaq.message, /newer version/);
  const none = await brokers({ broker: "zerodha", exchange: "CRYPTO" });
  assert.equal(none.found, false);
  assert.match(none.message, /Zerodha does not have the exchange CRYPTO/);
});
