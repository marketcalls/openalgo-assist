import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Contract } from "../src/flow/contract.ts";
import { importErrors, migrate } from "../src/flow/importer.ts";
import { MAX_CHARS } from "../src/result.ts";
import { call, connect, diskData } from "./helper.ts";

const client = await connect();
const contract = await diskData().need<Contract>("flow/contract.json");
const fixture = async (name: string) => JSON.parse(await readFile(new URL(`fixtures/flow/${name}`, import.meta.url), "utf8"));

type Data = Record<string, unknown>;
const DAILY: Data = { scheduleType: "daily", time: "09:20", marketHoursOnly: true, marketHoursExchange: "NSE" };
const ALWAYS: Data = { scheduleType: "interval", intervalValue: 5, intervalUnit: "minutes", marketHoursOnly: false };

/** Nodes as [id, type, data], edges as "from > to" or "from true > to". */
function flow(nodes: [string, string, Data?][], ...edges: string[]) {
  return {
    name: "Test",
    nodes: nodes.map(([id, type, data = {}], i) => ({ id, type, position: { x: 0, y: i * 100 }, data })),
    edges: edges.map((edge, i) => {
      const [from, target] = edge.split(" > ") as [string, string];
      const [source, sourceHandle] = from.split(" ");
      return { id: `e${i + 1}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) };
    }),
  };
}
const check = (workflow: unknown) => call(client, "check_flow_workflow", { workflow: typeof workflow === "string" ? workflow : JSON.stringify(workflow) });
const lines = (result: any): string[] => result.findings.map((one: any) => `${one.severity} ${one.node} ${one.place}: ${one.message} ${one.fix}`);
const finds = (result: any, ...patterns: RegExp[]) => {
  for (const pattern of patterns) assert.ok(lines(result).some((line) => pattern.test(line)), `${pattern} is not in\n${lines(result).join("\n")}`);
};
const finds_no = (result: any, pattern: RegExp) => assert.deepEqual(lines(result).filter((line) => pattern.test(line)), []);
const clean = (result: any) => assert.deepEqual([result.imports, lines(result)], [true, []]);

const RSI: [string, string, Data] = ["rsi", "indicator", { indicatorName: "rsi", symbol: "RELIANCE", exchange: "NSE", interval: "5m", params: '{"period":14}', outputVariable: "rsi" }];
const BTC: [string, string, Data] = ["q", "getQuote", { symbol: "BTCUSDT.P", exchange: "CRYPTO", outputVariable: "btc" }];
const ORDER: Data = { symbol: "RELIANCE", exchange: "NSE", action: "BUY", quantity: 1, priceType: "MARKET", product: "MIS" };
const YES: Data = { leftValue: "2", operator: ">", rightValue: "1" };

test("the same verdict as OpenAlgo's own validator, with the same places and error codes", async () => {
  const cases = await fixture("importer.json");
  assert.ok(cases.length >= 150);
  for (const { workflow, python } of cases) {
    const nodes = Array.isArray(workflow?.nodes) ? { ...workflow, nodes: migrate(workflow.nodes) } : workflow;
    assert.deepEqual(importErrors(nodes, contract).map(({ path, code }) => `${path} ${code}`).sort(), python, JSON.stringify(workflow).slice(0, 600));
    const result = await check(workflow);
    assert.equal(result.imports, !python.length);
    if (python.length) assert.equal(result.counts.errors, python.length);
  }
});

test("too many nodes or edges: refused as OpenAlgo does", async () => {
  const many = (count: number) => {
    const nodes = Array.from({ length: count - 1 }, (_, i): [string, string, Data] => [`n${i}`, "log", { message: "x" }]);
    return flow([["s", "start", ALWAYS], ...nodes], ...nodes.map(([id]) => `s > ${id}`));
  };
  assert.equal((await check(many(500))).imports, true);
  const result = await check(many(501));
  assert.equal(result.imports, false);
  finds(result, /500/);
});

test("what fails in the real executor is announced, and what works is not", async () => {
  for (const { node, executor } of await fixture("executor.json")) {
    const trigger = node.type === "group" || contract.types[node.type]!.kind === "trigger";
    const result = await check(flow([["s", "start", ALWAYS], ["n", node.type, node.data]], ...(trigger ? [] : ["s > n"])));
    const said = result.findings.some((one: any) => one.node === "n" && one.severity === "warning" && /fail/.test(one.message));
    assert.equal(said, executor !== null, `${JSON.stringify(node)}\nexecutor: ${executor}\n${lines(result).join("\n")}`);
  }
});

test("good workflows for India and for crypto have no finding", async () => {
  clean(await check(flow([["s", "start", DAILY], RSI, ["c", "varCondition", { leftValue: "{{rsi.latest.value}}", operator: "<", rightValue: "30" }], ["t", "telegramAlert", { message: "RSI {{rsi.latest.value}} at {{time}}" }]], "s > rsi", "rsi > c", "c true > t")));
  const crypto = await check(flow([["p", "priceAlert", { symbol: "BTCUSDT.P", exchange: "CRYPTO", condition: "crossing_up", price: 100000, trigger: "every_time" }], ["t", "telegramAlert", { message: "BTC is above 100000" }]], "p true > t"));
  clean(crypto);
  assert.deepEqual([crypto.trigger, crypto.exchanges, crypto.contains_order_nodes, crypto.order_note], ["priceAlert", ["CRYPTO"], false, undefined]);
  clean(await check((await call(client, "get_flow_nodes")).example));
});

test("field names that nothing reads", async () => {
  const result = await check(flow([["s", "start", DAILY], ["i", "indicator", { indicator: "rsi", symbol: "SBIN", exchange: "NSE", period: 14 }], ["t", "telegramAlert", { text: "hi" }], ["q", "getQuote", { symbol: "SBIN", exchange: "NSE", symbl: "INFY", label: "Quote", notes: "mine" }]], "s > i", "i > t", "t > q"));
  finds(result, /error i .*indicatorName/, /warning i .*"indicator".*Did you mean "indicatorName"/, /warning i .*"period".*params.*period/, /warning t .*"text".*Did you mean "message"/, /warning q .*"symbl".*Did you mean "symbol"/);
  finds_no(result, /"label"|"notes"/);
});

test("variables: unknown names, wrong paths, wrong order, and calculations in braces", async () => {
  const tell = (message: string) => ["t", "telegramAlert", { message }] as [string, string, Data];
  const after = (message: string) => check(flow([["s", "start", ALWAYS], BTC, tell(message)], "s > q", "q > t"));
  finds(await after("{{btc.ltp}}"), /\{\{btc\.data\.ltp\}\}/);
  finds(await after("{{btcc.data.ltp}}"), /No node sets .*Did you mean "btc"/);
  finds(await after("{{btc.data.ltp * 2}}"), /mathExpression/);
  finds(await after("{{webhook.price}}"), /only a webhookTrigger/);
  clean(await after("{{btc.data.ltp}} {{date}} {{ time }}"));
  finds(await check(flow([["s", "start", ALWAYS], tell("{{btc.data.ltp}}"), BTC], "s > t", "t > q")), /does not come before/);

  const macd = ["m", "indicator", { indicatorName: "macd", symbol: "NIFTY", exchange: "NSE_INDEX", interval: "D", outputVariable: "m" }] as [string, string, Data];
  finds(await check(flow([["s", "start", DAILY], macd, tell("{{m.latest.signal}} {{m.latest.value}} {{m.series[-1].out0}}")], "s > m", "m > t")), /m\.latest has: out0, out1, out2/, /\{\{m\.latest\.out0\}\}/, /counts from the end/);
  // A guard that lets everything through is worse than one that fails.
  finds(await check(flow([["s", "start", DAILY], ["f", "fundCheck", { minAvailable: "{{need}}" }], ["l", "log", { message: "x" }]], "s > f", "f true > l")), /every balance through/);
  finds(await check(flow([["s", "start", DAILY], ["c", "calendar", { outputVariable: "cal" }], ["v", "varCondition", { leftValue: "{{cal.is_new_month}}", operator: "==", rightValue: "true" }], ["l", "log", { message: "x" }]], "s > c", "c > v", "v true > l")), /true or false, not a number.*jsonPath/);
  clean(await check(flow([["w", "webhookTrigger"], tell("{{webhook.symbol}} {{webhook.order-id}} {{webhook.anything[0].deep}}")], "w > t")));
});

test("branches, gates and repeated ways", async () => {
  const a: [string, string, Data] = ["a", "varCondition", YES];
  const b: [string, string, Data] = ["b", "varCondition", YES];
  const log: [string, string, Data] = ["l", "log", { message: "x" }];
  const s: [string, string, Data] = ["s", "start", ALWAYS];
  finds(await check(flow([s, a, ["q", "getQuote", { symbol: "SBIN", exchange: "NSE" }]], "s > a", "a > q")), /warning e2 .*no sourceHandle/);
  const gate = (data: Data, ...edges: string[]) => check(flow([s, a, b, ["g", "andGate", data], log], ...edges));
  clean(await gate({ inputCount: 2 }, "s > a", "s > b", "a > g", "b > g", "g true > l"));
  finds(await gate({ inputCount: 3 }, "s > a", "s > b", "a > g", "b > g", "g true > l"), /set to 3 inputs, but 2 are connected/);
  finds(await gate({ inputCount: 2 }, "s > a", "s > b", "a false > g", "b > g", "g true > l"), /does not turn the result around.*notGate/);
  finds(await gate({ inputCount: 2 }, "s > a", "a true > b", "a > g", "b > g", "g false > l"), /only runs on one branch/);
  finds(await check(flow([s, a, ["q", "getQuote", { symbol: "SBIN", exchange: "NSE" }], ["g", "orGate", { inputCount: 2 }], log], "s > a", "s > q", "a > g", "q > g", "g true > l")), /waits for it for ever/);
  finds(await check(flow([s, a, b, ["t", "telegramAlert", { message: "x" }]], "s > a", "s > b", "a true > t", "b true > t")), /2 ways lead to this node/);
  finds(await check(flow([s, log, ["m", "log", { message: "y" }]], "s > l", "l > m", "m > l")), /error .*loop/);
  finds(await check(flow([s, ["w", "webhookTrigger"], log], "s > l")), /error .*trigger/);
  finds(await check(flow([s, log], "s > l", "l > nowhere")), /error e2 .*"nowhere"/);
});

test("trading hours: Indian exchanges and crypto are not mixed up", async () => {
  const quote = (exchange: string, start: Data) => check(flow([["s", "start", start], ["q", "getQuote", { symbol: "X", exchange }]], "s > q"));
  const open = { scheduleType: "daily", time: "09:20" };
  finds(await quote("NSE", open), /warning s .*marketHoursOnly is missing.*holidays/);
  finds(await quote("CRYPTO", open), /note s .*fits crypto/);
  finds(await quote("CRYPTO", DAILY), /warning s .*only crypto.*Set marketHoursOnly to false/);
  finds(await quote("NSE", { ...DAILY, marketHoursExchange: "CRYPTO" }), /warning s .*never closes/);
  finds(await quote("MCX", DAILY), /note s .*MCX/);
  clean(await quote("NSE", DAILY));
  clean(await quote("CRYPTO", ALWAYS));
  finds(await check(flow([["s", "start", DAILY], ["w", "waitUntil", { targetTime: "15:15" }], ["l", "log", { message: "x" }]], "s > w", "w > l")), /at most 30 minutes, so it fails/);
});

test("a run outside the trading hours is skipped, and the answer says so", async () => {
  const at = (start: Data) => check(flow([["s", "start", { marketHoursOnly: true, marketHoursExchange: "NSE", ...start }], ["q", "getQuote", { symbol: "X", exchange: "NSE" }]], "s > q"));
  const hours = { marketHoursStart: "09:15", marketHoursEnd: "15:30" };
  finds(await at({ scheduleType: "daily", time: "18:00", ...hours }), /warning s .*starts at 18:00.*from 09:15 to 15:30.*every run is skipped.*Set marketHoursOnly to false/);
  finds(await at({ scheduleType: "weekly", time: "08:30", days: [0] }), /warning s .*starts at 08:30.*skipped/);
  finds(await at({ scheduleType: "once", executeAt: "2027-01-04T20:00:00", ...hours }), /warning s .*executeAt.*starts at 20:00.*skipped/);
  finds(await at({ scheduleType: "interval", intervalValue: 5, intervalUnit: "minutes", marketHoursStart: "15:30", marketHoursEnd: "09:15" }), /warning s .*every run is skipped/);
  for (const time of ["09:15", "15:30"]) clean(await at({ scheduleType: "daily", time, ...hours }));
  clean(await at({ scheduleType: "daily", time: "18:00", marketHoursOnly: false }));
  // MCX trades until late in the evening, and its session is not guessed.
  finds_no(await at({ scheduleType: "daily", time: "20:00", marketHoursExchange: "MCX" }), /skipped/);
});

test("a message behind a condition repeats, unless the value before is checked too", async () => {
  const below = (left: string, operator: string): [string, Data] => ["varCondition", { leftValue: left, operator, rightValue: "30" }];
  const message: [string, string, Data] = ["t", "telegramAlert", { message: "RSI is low" }];
  finds(await check(flow([["s", "start", ALWAYS], RSI, ["c", ...below("{{rsi.latest.value}}", "<")], message], "s > rsi", "rsi > c", "c true > t")), /note t .*sent again on every interval.*previous/);
  clean(await check(flow([["s", "start", ALWAYS], RSI, ["p", ...below("{{rsi.previous.value}}", ">=")], ["c", ...below("{{rsi.latest.value}}", "<")], message], "s > rsi", "rsi > p", "p true > c", "c true > t")));
  // A price every five minutes is what the user asked for.
  clean(await check(flow([["s", "start", ALWAYS], BTC, ["t", "telegramAlert", { message: "BTC {{btc.data.ltp}}" }]], "s > q", "q > t")));
});

test("price alerts: what moving and every_time really do", async () => {
  const alert = (data: Data) => check(flow([["p", "priceAlert", { symbol: "SBIN", exchange: "NSE", ...data }], ["t", "telegramAlert", { message: "x" }]], "p true > t"));
  finds(await alert({ condition: "moving_up_percent", percentage: 3 }), /warning p .*about 5 seconds before.*very rare.*change_percent/);
  finds(await alert({ condition: "moving_down" }), /warning p .*nearly any small move/);
  finds(await alert({ condition: "above", price: 900, trigger: "every_time" }), /warning p .*about every 5 seconds.*crossing_up/);
  clean(await alert({ condition: "greater_than", price: 900 }));
  clean(await alert({ condition: "crosses_above", price: 900, trigger: "every_time" }));
});

test("intervals: D for a day, and the spellings that brokers refuse", async () => {
  const candles = (type: string, interval: string, more: Data = {}) => check(flow([["s", "start", DAILY], ["h", type, { symbol: "SBIN", exchange: "NSE", interval, ...(type === "indicator" ? { indicatorName: "rsi" } : {}), ...more }]], "s > h"));
  finds(await candles("history", "1d"), /warning h .*"1d" is not an interval.*Write "D"/);
  for (const [given, right] of [["5min", "5m"], ["1D", "D"], ["60m", "1h"], ["1 hour", "1h"], ["daily", "D"], ["1w", "W"]]) finds(await candles("indicator", given!), new RegExp(`warning h .*Write "${right}"`));
  for (const interval of contract.intervals) for (const type of ["history", "indicator", "barOffset"]) finds_no(await candles(type, interval), /interval/);
  finds_no(await candles("indicator", "25m", { source: "db" }), /interval/);
  finds(await candles("indicator", "25m"), /warning h .*not an interval/);
});

test("a date of the expiry node that keeps its dashes is found, also through a variable node", async () => {
  const chain = (expiryDate: string): [string, string, Data] => ["oc", "optionChain", { underlying: "NIFTY", exchange: "NSE_INDEX", expiryDate, strikeCount: 1, outputVariable: "oc" }];
  const EXPIRY: [string, string, Data] = ["exp", "expiry", { symbol: "NIFTY", exchange: "NFO", instrumenttype: "options", outputVariable: "exp" }];
  const near = (data: Data): [string, string, Data] => ["v", "variable", { variableName: "near", ...data }];
  const dashes = /warning oc .*expiryDate: .*dashes.*fails/;
  finds(await check(flow([["s", "start", ALWAYS], EXPIRY, chain("{{exp.data[0]}}")], "s > exp", "exp > oc")), dashes);
  for (const data of [{ operation: "set", value: "{{exp.data[0]}}" }, { value: " {{exp.data[0]}}" }, { operation: "get", sourceVariable: "exp", jsonPath: "data[0]" }]) {
    finds(await check(flow([["s", "start", ALWAYS], EXPIRY, near(data), chain("{{near}}")], "s > exp", "exp > v", "v > oc")), dashes);
  }
  finds_no(await check(flow([["s", "start", ALWAYS], near({ operation: "set", value: "29DEC26" }), chain("{{near}}")], "s > v", "v > oc")), /expiryDate/);

  const fixed = /note oc .*expiryDate: This date does not move on/;
  finds(await check(flow([["s", "start", ALWAYS], chain("29DEC26")], "s > oc")), fixed);
  // A run that somebody starts by hand is seen by that person.
  finds_no(await check(flow([["s", "start", { scheduleType: "manual" }], chain("29DEC26")], "s > oc")), fixed);
});

test("the recipes of the plugin pass, and the list of dates in recipe 8 is accepted", async () => {
  const text = await readFile(new URL("../../plugin/skills/openalgo-flow-builder/references/recipes.md", import.meta.url), "utf8");
  const recipes = [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)].map(([, json]) => json!);
  assert.equal(recipes.length, 8);
  for (const recipe of recipes) {
    const result = await check(recipe);
    assert.deepEqual([result.imports, result.counts.errors, result.counts.warnings, result.contains_order_nodes], [true, 0, 0, false], `${recipe.slice(0, 60)}\n${lines(result).join("\n")}`);
  }
  assert.match(recipes[7]!, /"optionChain"/);
  finds_no(await check(recipes[7]!), /expiryDate|dashes|does not move on/);
});

test("vwap of the indicator node is not taken for the VWAP of the day", async () => {
  const [, , data] = RSI;
  finds(await check(flow([["s", "start", ALWAYS], ["w", "indicator", { ...data, indicatorName: "vwap", params: "{}" }]], "s > w")), /warning w .*indicatorName: This is not the VWAP of the day.*openscript-supertrend-vwap-study/);
  finds_no(await check(flow([["s", "start", ALWAYS], RSI], "s > rsi")), /VWAP/);
});

test("requests that start a strategy, reach a webhook or switch the mode are named", async () => {
  const request = (url: string) => check(flow([["s", "webhookTrigger"], ["h", "httpRequest", { url, method: "POST" }]], "s > h"));
  for (const path of ["api/v1/strategy/start", "api/v1/strategy/stop", "api/v1/strategy/close_all", "api/v1/strategy/close_leg", "strategy/webhook/abc", "chartink/webhook/abc", "api/v1/placegttorder"]) {
    assert.equal((await request(`https://example.com/${path}`)).contains_order_nodes, true, path);
  }
  const mode = await request("https://example.com/api/v1/analyzer/toggle");
  assert.equal(mode.contains_order_nodes, false);
  finds(mode, /warning h .*to live mode.*are real/);
  for (const path of ["api/v1/strategy/status", "api/v1/analyzer"]) finds_no(await request(`https://example.com/${path}`), /orders|live mode/);
});

test("order nodes are named, with the sentence about the sandbox", async () => {
  const result = await check(flow([["s", "start", ALWAYS], ["o", "placeOrder", { ...ORDER, symbol: "ETHUSDT.P", exchange: "CRYPTO", quantity: 0.05 }]], "s > o"));
  assert.deepEqual([result.contains_order_nodes, result.order_nodes], [true, [{ node: "o", type: "placeOrder" }]]);
  assert.match(result.order_note, /sandbox \(Analyzer\) mode/);
  finds(result, /whole numbers.*not even for crypto/, /No condition stands before this node/);
  for (const type of contract.orders) assert.equal((await check(flow([["s", "start", ALWAYS], ["o", type]], "s > o"))).contains_order_nodes, true, type);
  const call = await check(flow([["s", "webhookTrigger"], ["h", "httpRequest", { url: "https://example.com/api/v1/placeorder", method: "POST" }]], "s > h"));
  assert.equal(call.contains_order_nodes, true);
});

test("a secret is found and never repeated, wherever it stands", async () => {
  const key = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";
  const token = "123456789:AAExampleExampleExampleExampleExamp1";
  const places = [
    flow([["s", "start", ALWAYS], ["h", "httpRequest", { url: `https://example.com/?apikey=${key}`, headers: `{"Authorization":"Bearer ${key}"}`, body: `{"apikey":"${key}"}` }]], "s > h"),
    flow([["s", "start", ALWAYS], ["h", "httpRequest", { url: `https://api.telegram.org/bot${token}/sendMessage`, password: key }]], "s > h"),
    flow([[key, "start", ALWAYS], ["l", key, { [key]: "x", message: key }]], `${key} > l`, `l ${key} > ${key}`),
    `{"apikey": "${key}", "nodes": [`,
    `API key ${key}`,
    `https://api.telegram.org/bot${token}/sendMessage`,
  ];
  for (const place of places) {
    const result = await check(place);
    assert.ok(!JSON.stringify(result).includes(key.slice(0, 20)) && !JSON.stringify(result).includes(token.slice(10, 30)), JSON.stringify(result));
    assert.ok(result.secret_note, JSON.stringify(place));
  }
});

test("wrong input gets a normal, helpful answer", async () => {
  assert.match((await check("  ")).message, /no workflow/);
  assert.match((await check(`"${"x".repeat(300_001)}"`)).message, /too long/);
  for (const text of ["buy nifty at 9:20", "[]", "5", "null", "{}", '{"nodes": {}, "edges": 5}', '{"name":"a","nodes":[null,3,"x"],"edges":[null]}']) assert.equal((await check(text)).imports, false, text);
  finds(await check('{"name": "a",\n "nodes": [],\n}'), /error null line 2, column 13: .*comma/);
  finds(await check("{'name': 'a'}"), /double quotes/);
  const good = flow([["s", "start", DAILY], ["l", "log", { message: "x" }]], "s > l");
  const fenced = await check(`\`\`\`json\n${JSON.stringify(good, null, 2)}\n\`\`\``);
  assert.equal(fenced.imports, true);
  finds(fenced, /note .*```/);
  const wrapped = await check({ workflow: good });
  assert.equal(wrapped.imports, false);
  finds(wrapped, /inside another object/);
});

test("very many findings are cut, with the total", async () => {
  const nodes = Array.from({ length: 200 }, (_, i): [string, string, Data] => [`n${i}`, "getQuote", { symbl: "SBIN", exchnge: "NSE" }]);
  const result = await check(flow([["s", "start", ALWAYS], ...nodes], ...nodes.map(([id]) => `s > ${id}`)));
  assert.ok(result.counts.errors + result.counts.warnings > 400);
  assert.ok(result.findings.length <= 40);
  assert.match(result.message, /Only the first \d+ of \d+/);
  assert.ok(JSON.stringify(result).length < MAX_CHARS);
});

test("all node types are listed by group, and each has a page with fields, values and result", async () => {
  const list = await call(client, "get_flow_nodes");
  const types: string[] = list.groups.flatMap(({ nodes }: any) => nodes.map(({ type }: any) => type));
  assert.deepEqual([...types].sort(), Object.keys(contract.types).sort());
  assert.equal(types.length, 63);
  assert.ok(list.rules.length > 5 && list.url.startsWith("https://"));
  for (const type of types) {
    const { found, node, url, message } = await call(client, "get_flow_nodes", { node: type });
    assert.ok(found && node.type === type && node.what_it_does && url.startsWith("https://"), type);
    for (const field of contract.types[type]!.required) assert.ok(node.fields.some((one: any) => one.field === field && one.required), `${type} ${field}`);
    assert.equal(node.sends_orders, contract.orders.includes(type));
    if (node.sends_orders) assert.match(message, /sandbox \(Analyzer\) mode/);
  }
});

test("the checked workflows of the plugin's skill reach a client that has only the server", async () => {
  const list = await call(client, "get_flow_nodes");
  const names: string[] = list.recipes.map((one: any) => one.recipe);
  assert.equal(names.length, 8);
  const { tools } = await client.listTools();
  const field = (tools.find(({ name }) => name === "get_flow_nodes")!.inputSchema.properties as any).recipe.description;
  for (const name of names) {
    assert.ok(field.includes(name), `the input does not name ${name}`);
    const { found, message, recipe } = await call(client, "get_flow_nodes", { recipe: name });
    assert.ok(found && recipe.recipe === name && recipe.title && recipe.about && recipe.notes, name);
    assert.match(message, /check_flow_workflow.*Import.*Run Now.*Activate/s);
    const result = await check(recipe.workflow);
    assert.deepEqual([result.imports, result.counts.errors, result.counts.warnings, result.contains_order_nodes], [true, 0, 0, false], name);
    // A file or a skill of the plugin does not exist for this client.
    assert.doesNotMatch(recipe.about + recipe.notes, /references\/|\.md\b|`openalgo-[a-z]/);
  }
});

test("a straddle alert is found by plain words, and its one-sided and plain versions pass", async () => {
  const straddle = await call(client, "get_flow_nodes", { recipe: "straddle" });
  assert.equal(straddle.recipe.recipe, "option-straddle");
  assert.match((await call(client, "get_flow_nodes", { node: "straddle" })).message, /recipe "option-straddle"/);
  const two = await call(client, "get_flow_nodes", { recipe: "supertrend" });
  assert.deepEqual([two.found, two.suggestions], [false, ["supertrend-adx", "crypto-supertrend"]]);
  assert.equal((await call(client, "get_flow_nodes", { recipe: "zzzz" })).recipes.length, 8);

  // The notes say how to keep the lower limit only, and how to take the plain sum of both prices.
  const { notes, workflow } = straddle.recipe;
  const listed = (kind: string) => [...new RegExp(`${kind} ((?:\`\\w+\`(?:, | and )?)+)`).exec(notes)![1]!.matchAll(/\w+(?=`)/g)].map(([one]) => one);
  const [boxes, wires] = [listed("boxes"), listed("lines")];
  assert.deepEqual([boxes, wires], [["hw", "hn", "mh"], ["e23", "e26", "e27"]]);
  const low = structuredClone(workflow);
  low.nodes = low.nodes.filter(({ id }: any) => !boxes.includes(id));
  low.edges = low.edges.filter(({ id }: any) => !wires.includes(id));
  const box = (id: string) => low.nodes.find((one: any) => one.id === id).data;
  box("lim").value = '{"low": 1}';
  const result = await check(low);
  assert.deepEqual([result.imports, result.counts.errors, result.counts.warnings], [true, 0, 0], lines(result).join("\n"));
  const sums = [...notes.matchAll(/`(floor\([^`]+)`/g)].map(([, text]: any) => text);
  assert.equal(sums.length, 2);
  [box("now").expression, box("was").expression] = sums;
  const plain = await check(low);
  assert.deepEqual([plain.imports, plain.counts.errors, plain.counts.warnings], [true, 0, 0], lines(plain).join("\n"));
});

test("realistic questions about nodes", async () => {
  const ask = (node: string) => call(client, "get_flow_nodes", { node });
  assert.equal((await ask("Price Alert")).node.type, "priceAlert");
  assert.equal((await ask("var condition node")).node.type, "varCondition");
  const indicator = (await ask("indicator")).node;
  assert.ok(indicator.indicator_names.includes("supertrend") || JSON.stringify(indicator.indicator_names).includes("supertrend"));
  assert.deepEqual((await ask("start")).node.branches, []);
  assert.deepEqual((await ask("varCondition")).node.branches.length, 2);
  const rsi = await ask("rsi");
  assert.equal(rsi.found, false);
  assert.match(rsi.message, /indicatorName "rsi"/);
  const telegram = await ask("telegram");
  assert.ok(telegram.found || telegram.suggestions.includes("telegramAlert"));
  const unknown = await ask("getOptionGreeks");
  assert.equal(unknown.found, false);
  assert.ok(unknown.suggestions.length);
  assert.equal((await ask("  ")).groups.length > 5, true);
  assert.equal((await ask("zzzz")).found, false);
});

test("a hostile text cannot keep the server busy", async () => {
  const long = Array.from({ length: 499 }, (_, i) => `a_node_with_a_long_name_so_that_comparing_takes_time_${i}`);
  const s: [string, string, Data] = ["s", "start", ALWAYS];
  const texts: Record<string, string> = {
    "a code mark and empty lines": `\`\`\`${"\n".repeat(290_000)}x`,
    "the start of a login token": "eyJ-".repeat(70_000),
    "a number that is none": JSON.stringify(flow([["s", "start", { ...ALWAYS, intervalValue: `${"1".repeat(250_000)}x` }]])),
    "open braces": JSON.stringify(flow([s, ["t", "telegramAlert", { message: "{{".repeat(140_000) }]], "s > t")),
    "edges to unknown nodes": JSON.stringify(flow([s, ...long.map((id): [string, string] => [id, "log"])], ...Array.from({ length: 999 }, (_, i) => `${long[i % 499]} > ${long[i % 499]}x`))),
    "unknown variables": JSON.stringify(flow([s, ...long.map((id, i): [string, string, Data] => [id, "log", { message: `{{another_long_name_that_nobody_has_set_${i}}}` }])], ...long.map((id) => `s > ${id}`))),
    "a chain of conditions": JSON.stringify(flow([s, ...long.map((id): [string, string, Data] => [id, "varCondition", { leftValue: "1", operator: ">", rightValue: "2" }])], `s > ${long[0]}`, ...long.slice(1).map((id, i) => `${long[i]} true > ${id}`), ...long.slice(0, 498).map((id) => `${id} true > ${long[498]}`))),
    "too many nodes": JSON.stringify(flow(Array.from({ length: 3000 }, (_, i): [string, string] => [`n${i}`, "log"]))),
  };
  for (const [name, text] of Object.entries(texts)) {
    const before = process.cpuUsage();
    await check(text);
    const used = process.cpuUsage(before);
    assert.ok((used.user + used.system) / 1000 < 700, `${name}: ${(used.user + used.system) / 1000} ms`);
  }
});

test("a workflow that is nested too deeply gets a normal answer", async () => {
  const deep = `{"name":"x","nodes":[{"id":"a","type":"log","position":{"x":1,"y":1},"data":{"label":${"[".repeat(5000)}${"]".repeat(5000)}}}],"edges":[]}`;
  const result = await check(deep);
  assert.equal(result.imports, false);
  assert.match(result.message, /so deeply/);
});
