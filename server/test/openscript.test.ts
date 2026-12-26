import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { SOURCES } from "../build/lib.ts";
import { call, connect } from "./helper.ts";

interface Example {
  from: string;
  /** The code that the page says the compiler gives, or null for a script that is right. */
  expect: string | null;
  source: string;
}

const client = await connect();
const check = (source: string) => call(client, "check_openscript", { source });

async function agrees({ from, expect, source }: Example): Promise<void> {
  const result = await check(source);
  const codes = [...result.errors, ...result.warnings].map((one: any) => one.code);
  if (expect) assert.ok(codes.includes(expect), `${from}: expected ${expect}, got ${codes}`);
  assert.equal(result.ok, !expect || expect.startsWith("OS8"), `${from}: ${codes}`);
}

test("the examples of the skill and the website give what their page says", async () => {
  const examples: Example[] = JSON.parse(await readFile(new URL("./fixtures/openscript/examples.json", import.meta.url), "utf8"));
  assert.ok(examples.length >= 20);
  for (const example of examples) await agrees(example);
});

const pages = `${SOURCES.web}/content/script`;
test("every script of the website gives what its page says", { skip: !existsSync(pages) }, async () => {
  let scripts = 0;
  for (const entry of await readdir(pages, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name === "AUTHORING.md") continue;
    const from = `${entry.parentPath}/${entry.name}`;
    const text = /\.(md|oscript)$/.test(entry.name) ? await readFile(from, "utf8") : "";
    const blocks = entry.name.endsWith(".oscript")
      ? [["", "", text]]
      : [...text.matchAll(/^```openscript([^\n]*)\n([\s\S]*?)^```/gm)].filter((block) => /^\s*(?:\/\/[^\n]*\n\s*)*version 1\b/.test(block[2]!));
    for (const [, words, source] of blocks) {
      if (source!.length > 60_000) continue;
      await agrees({ from, expect: /expect=(OS\d+)/.exec(words!)?.[1] ?? null, source: source! });
      scripts++;
    }
  }
  assert.ok(scripts > 700, `only ${scripts} scripts`);
});

test("a study: what a pass means is said", async () => {
  const result = await check('version 1\nstudy("My average", overlay = true)\nlength = input(20, "Length")\nplot(sma(close, length), "Average", orange)\n');
  assert.equal(result.ok, true);
  assert.equal(result.kind, "study");
  assert.equal(result.title, "My average");
  assert.match(result.message, /No bar was run/);
  assert.deepEqual(result.running_it, []);
  assert.match(result.compiler, /^openalgo-script \d+\.\d+\.\d+$/);
});

test("an error names the line, the text of the line and the page", async () => {
  const result = await check('version 1\nstudy("RSI")\nr = rsi(close, 14)\nplot(rr, "RSI")\n');
  assert.equal(result.ok, false);
  assert.equal(result.error_count, 1);
  const [error] = result.errors;
  assert.deepEqual([error.code, error.line, error.column], ["OS2001", 4, 6]);
  assert.equal(error.source_line, 'plot(rr, "RSI")');
  assert.equal(error.docs, "https://openalgo.in/script/errors/names-and-types#os2001");
});

const effects = (result: any) => result.running_it.map((one: any) => `${one.effect}: ${one.what} @${one.line}`);

test("an Indian strategy that compiles and that the server would not start", async () => {
  const result = await check(`version 1
strategy("NIFTY breakout", overlay = true, qty = 1, product = "overnight")
bank = req.symbol("NSE_INDEX:BANKNIFTY", "1D", close)
slow = req.timeframe("15m", ema(close, 20))
if crossUp(close, slow) and close > bank / 2
    buy(tag = "Long")
    order.bracket("Long", loss = 20, profit = 40)
if session.isLastBar
    close()
draw.box(time, low, time, high)
plot(slow, "Slow")
`);
  assert.equal(result.kind, "strategy");
  assert.deepEqual(effects(result), [
    "will not start: order.bracket @7",
    "backtest is wrong: order.bracket @7",
    "will not start: session.isLastBar @8",
    "will not start: req.symbol @3",
    "will not start: draw.box() @10",
    'may not start: product = "overnight" @2',
    "may not start: req.timeframe: 15m @4",
  ]);
  assert.match(result.next, /Analyzer mode/);
});

test("a crypto strategy: a part of a coin works in the backtest only", async () => {
  const strategy = (declared: string, size: string) => `version 1
strategy("BTC trend", overlay = true${declared})
if crossUp(close, ema(close, 50))
    buy(${size})
if crossDown(close, ema(close, 50))
    close()
`;
  assert.deepEqual(effects(await check(strategy(", qty = 0.5", ""))), ["orders refused: qty = 0.5 @2"]);
  assert.deepEqual(effects(await check(strategy("", "qty = 0.01"))), ["orders refused: qty = 0.01 @4"]);
  assert.deepEqual(effects(await check(strategy(", qty = 2", ""))), []);
  assert.match(effects(await check(strategy(', qty = 100, qtyType = "cash"', "")))[0], /^will not start: qtyType = "cash"/);
  assert.match(effects(await check(strategy(', qty = 1, qtyType = "lots"', "")))[0], /^backtest is wrong: close\(\).*@6$/);
});

test("a session window that can never be true is found", async () => {
  const study = (window: string) => `version 1\nstudy("Hours")\nplot(session.isIn("${window}", "Asia/Kolkata") ? 1 : 0, "Open")\n`;
  for (const window of ["925-1500", "09:15-15:30", "0915 - 1530", "2460-0100"]) assert.equal((await check(study(window))).running_it.length, 1, window);
  for (const window of ["0915-1530", "0000-2400", "0915-1530:12345"]) assert.equal((await check(study(window))).running_it.length, 0, window);
});

test("wrong input gets a normal answer", async () => {
  for (const source of ["", "   \n ", "x".repeat(60_001)]) {
    const result = await check(source);
    assert.equal(result.ok, false);
    assert.equal(result.checked, false);
  }
  assert.equal((await check("\u0000\uFFFF{}[]")).ok, false);
});

test("a hostile script cannot keep the server busy", async () => {
  const head = 'version 1\nstudy("a")\n';
  const unknown = head + Array.from({ length: 3000 }, (_, i) => `z${i} = q${i}`).join("\n");
  const long = `${head}x = 1${"+1".repeat(28_000)}\nplot(x, "x")\n`;
  const before = process.cpuUsage();
  assert.match((await check(unknown)).message, /The check stopped there/);
  assert.match((await check(long)).message, /nested/);
  const used = process.cpuUsage(before);
  assert.ok((used.user + used.system) / 1000 < 1000);
});

test("a key in the script is never repeated", async () => {
  const key = "0f".repeat(32);
  const result = await check(`version 1\nstudy("a ${key}")\napikey = "${key}"\nplot(clse, "x")\nplot(req.timeframe("${key}", close), "y")\n`);
  assert.match(result.secret_found, /replace it/);
  assert.ok(!JSON.stringify(result).includes(key));
});

test("functions that call each other again and again cannot fill the memory", async () => {
  const doubling = (steps: number) =>
    `version 1\nstudy("a")\nfn f0(x) => sma(x, 14)\n${Array.from({ length: steps }, (_, i) => `fn f${i + 1}(x) => f${i}(x) + f${i}(x + 1)`).join("\n")}\nplot(f${steps}(close), "x")\n`;
  assert.equal((await check(doubling(5))).ok, true);
  const before = process.cpuUsage();
  const result = await check(doubling(30));
  const used = process.cpuUsage(before);
  assert.equal(result.checked, false);
  assert.match(result.message, /call each other so often/);
  assert.ok((used.user + used.system) / 1000 < 300);
});

test("a script in another language is named as such", async () => {
  const pine = await check('//@version=5\nindicator("My EMA", overlay=true)\nlen = input.int(20, "Length")\nx = 0.0\nx := x + 1\nplot(ta.ema(close, len), "EMA")\n');
  assert.match(pine.message, /This is Pine Script, not OpenScript/);
  assert.match(pine.next, /Assign with = everywhere.*without a prefix/);
  const habit = await check('version 1\nstudy("x")\nx = 0\nx := 1\nplot(x, "x")\n');
  assert.match(habit.message, /Some lines are written as in Pine Script/);
  const afl = await check('_SECTION_BEGIN("EMA");\nBuy = Cross(EMA(C,10), EMA(C,20));\n_SECTION_END();');
  assert.match(afl.message, /This is AmiBroker AFL/);
  // A comment about another language is not the language itself.
  const plain = await check('version 1\nstudy("x")\n// ported from ta.ema\nplot(clse, "x")\n');
  assert.doesNotMatch(plain.message, /Pine/);
});

test("OS6018 is left out beside the error that caused it", async () => {
  const result = await check('version 1\nstudy("x")\nsignal(close > open, color = close > open ? lime : red)\n');
  assert.deepEqual(result.errors.map((one: any) => one.code), ["OS3011", "OS3003"]);
  assert.equal(result.error_count, 2);
});
