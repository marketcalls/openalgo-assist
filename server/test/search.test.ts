import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { PageFile } from "../src/search/pages.ts";
import { ORDER_MARK, orderBody, sendsOrders } from "../src/orders.ts";
import { MAX_CHARS } from "../src/result.ts";
import { pinsFor } from "../src/search/pins.ts";
import { call, connect } from "./helper.ts";

interface Found { results: { id: string; title: string; url: string }[] }
interface Doc { id: string; title: string; text: string; url: string; metadata: Record<string, string> }
interface Question { question: string; group: string; answers: string[]; holdout?: boolean }

const CORPUS = new URL("../data/corpus/", import.meta.url);
const questions = JSON.parse(readFileSync(new URL("questions.json", import.meta.url), "utf8")) as Question[];
const allPages = (readdirSync(new URL("pages/", CORPUS), { recursive: true }) as string[])
  .filter((file) => file.endsWith(".json"))
  .map((file) => JSON.parse(readFileSync(new URL(`pages/${file}`, CORPUS), "utf8")) as PageFile);

let client: Client;
before(async () => {
  client = await connect();
});
const search = async (query: string) => (await call<Found>(client, "search", { query })).results;
const pagesFor = async (query: string) => (await search(query)).map((result) => result.id.split("#")[0]!);
const read = (id: string) => call<Doc>(client, "fetch", { id });

test("search returns exactly id, title and url, at most ten and one of each page", async () => {
  for (const { question } of questions.slice(0, 40)) {
    const results = await search(question);
    assert.ok(results.length > 0 && results.length <= 10, question);
    for (const result of results) assert.deepEqual(Object.keys(result), ["id", "title", "url"]);
    const pages = results.map((result) => result.id.split("#")[0]);
    assert.equal(new Set(pages).size, pages.length, question);
  }
});

test("an exact name finds its page", async () => {
  const names: [name: string, page: string, within: number][] = [
    ["placesmartorder", "docs/api-documentation/v1/orders-api/placesmartorder", 1],
    ["PlaceSmartOrder", "docs/api-documentation/v1/orders-api/placesmartorder", 1],
    ["place smart order", "docs/api-documentation/v1/orders-api/placesmartorder", 3],
    ["/api/v1/optionchain", "docs/api-documentation/v1/data-api/option-chain", 3],
    ["NSE_INDEX", "docs/symbol-format", 3],
    ["bt.walk_forward", "docs/trading-platform/python/backtesting/walk-forward", 1],
    ["PERPFUT", "docs/crypto/exchanges/delta-exchange", 1],
    ["DISABLE_SESSION_EXPIRY", "docs/crypto/exchanges/delta-exchange", 3],
    ["OS2001", "web/script/errors/names-and-types", 1],
    ["req.timeframe", "web/script/reference/request", 3],
    ["webhookTrigger", "docs/flow-editor/flow-editor/node-reference", 3],
    ["openalgo doctor", "docs/cli/troubleshooting", 5],
  ];
  for (const [name, page, within] of names) {
    const place = (await pagesFor(name)).indexOf(page);
    assert.ok(place >= 0 && place < within, `${name}: ${page} is at ${place + 1}`);
  }
});

test("misspelled words and trader words still find the page", async () => {
  assert.ok((await pagesFor("chartnik")).slice(0, 3).some((page) => page.endsWith("/chartink") || page.endsWith("/chartink-integration")));
  assert.ok((await pagesFor("bactesting startegy pyhton")).slice(0, 5).some((page) => page.includes("/backtesting")));
  assert.ok((await pagesFor("paper trading")).slice(0, 3).includes("docs/new-features/api-analyzer"));
  assert.ok((await pagesFor("coindcx se bitcoin kaise kharide")).slice(0, 3).includes("docs/crypto/exchanges/coindcx"));
});

test("a question without a known word finds nothing and does not fail", async () => {
  for (const query of ["", "   ", "???", "how do I", "zzqxjv", "बैंकनिफ्टी", "'\"<script>{}[]"]) assert.ok(Array.isArray(await search(query)), query);
  assert.deepEqual(await search(""), []);
  assert.deepEqual(await search("zzqxjv"), []);
  assert.ok((await search("order ".repeat(5_000))).length > 0);
});

test("wrong input is refused", async () => {
  for (const [name, args] of [["search", {}], ["search", { query: 5 }], ["fetch", {}]] as const) {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, name);
  }
});

test("fetch takes an id, a section and every form of a page address", async () => {
  const same: [page: string, forms: string[]][] = [
    ["docs/symbol-format", ["docs/symbol-format", "symbol-format", "docs/symbol-format.md", "https://docs.openalgo.in/symbol-format", "https://docs.openalgo.in/symbol-format/", "https://docs.openalgo.in/symbol-format.md?x=1", "docs.openalgo.in/Symbol-Format"]],
    ["web/faq", ["web/faq", "https://openalgo.in/faq", "https://www.openalgo.in/faq/", "/faq"]],
    ["web/script/language/warmup", ["https://openalgo.in/script/language/warmup", "script/language/warmup"]],
    ["charts/docs/drawing-tools", ["https://marketcalls.github.io/openalgo-charts/docs/drawing-tools/", "charts/docs/drawing-tools"]],
    ["docs/trading-platform/.net", ["https://docs.openalgo.in/trading-platform/.net", "docs/trading-platform/.net"]],
    ["docs/installation-guidelines/getting-started/docker-+-custom-domain", ["https://docs.openalgo.in/installation-guidelines/getting-started/docker-+-custom-domain", "docs/installation-guidelines/getting-started/docker-%2B-custom-domain"]],
    // The file in the docs folder has another path than the page on the site.
    ["docs/flow-editor/flow-editor/node-reference", ["flow-editor/node-reference.md", "https://docs.openalgo.in/flow-editor/node-reference", "https://docs.openalgo.in/flow-editor/flow-editor/node-reference"]],
    ["docs/what-is-openalgo", ["https://docs.openalgo.in", "https://docs.openalgo.in/"]],
  ];
  for (const [page, forms] of same) for (const form of forms) assert.equal((await read(form)).id, page, form);

  const section = await read("docs/symbol-format#future-symbol-format");
  assert.equal(section.id, "docs/symbol-format#future-symbol-format");
  assert.match(section.title, /: Future Symbol Format$/);
  assert.match(section.text, /FUT/);
  assert.equal((await read("https://docs.openalgo.in/symbol-format#future-symbol-format")).id, section.id);
  assert.equal((await read("docs/symbol-format#Future Symbol Format")).id, section.id);
  assert.match((await read("docs/symbol-format#no-such-part")).text, /^This page has no section "no-such-part"/);
});

test("a short answer is the whole page, a long page gives its outline, its start and the way to the rest", async () => {
  const short = await read("docs/api-documentation/v1/order-constants");
  for (const word of ["CNC", "NRML", "MIS", "SL-M", "CRYPTO"]) assert.match(short.text, new RegExp(word));

  const long = await read("docs/trading-platform/matlab");
  assert.match(long.text, /too long for one answer/);
  assert.match(long.text, /Outline:\n- /);
  const example = /for example "([^"]+)"/.exec(long.text)![1]!;
  assert.equal((await read(example)).id, example);
});

test("the metadata names the site, the sections and the market", async () => {
  const crypto = await read("docs/crypto/exchanges/coindcx");
  assert.equal(crypto.metadata.source, "docs.openalgo.in");
  assert.equal(crypto.metadata.market, "crypto");
  assert.match(crypto.metadata.sections!, /#order-types-and-leverage/);
  assert.equal((await read("docs/symbol-format")).metadata.market, undefined);
});

test("an unknown id gives an answer that says so and names near pages", async () => {
  const missing = await read("docs/api-documentation/v1/orders-api/place-smart-ordr");
  assert.deepEqual(Object.keys(missing), ["id", "title", "text", "url", "metadata"]);
  assert.equal(missing.metadata.found, "false");
  assert.match(missing.text, /docs\/api-documentation\/v1\/orders-api\/placesmartorder/);
  for (const id of ["", "#", "https://example.com/faq", "../../package", "docs/../../../etc/passwd", "%E0%A4%A", "x".repeat(5_000)]) {
    assert.equal((await read(id)).metadata.found, "false", id.slice(0, 40));
  }
});

test("every page and section can be read, in the length limit, with an address of an OpenAlgo site", async () => {
  assert.ok(allPages.length > 1_000);
  const long = allPages.filter((page) => JSON.stringify(page.sections).length > 15_000);
  const ids = [...allPages.map((page) => page.id), ...long.flatMap((page) => page.sections.filter((s) => s.id && s.text.length > 5_000).map((s) => `${page.id}#${s.id}`))];
  for (const id of ids) {
    const doc = await read(id);
    assert.equal(doc.id, id);
    assert.ok(doc.text.trim(), `${id} is empty`);
    assert.ok(JSON.stringify(doc).length <= MAX_CHARS, `${id} has ${JSON.stringify(doc).length} characters`);
    assert.match(doc.url, /^https:\/\/(docs\.openalgo\.in|openalgo\.in|marketcalls\.github\.io\/openalgo-charts)(\/|$)/);
  }
});

test("the corpus has clean text and only the pages it should have", () => {
  for (const page of allPages) {
    assert.doesNotMatch(page.id, /(^|\/)(contributors|openalgo-gpt|learn|blog|porting|authoring)(\/|$)/i);
    for (const section of page.sections) {
      const prose = section.text.replace(/^[ \t>*-]*(```|~~~)[\s\S]*?^[ \t]*\1/gm, "").replace(/`[^`\n]*`/g, "");
      assert.doesNotMatch(prose, /\{% ?\w+|<figure|<\/?(?:td|tr|table|Callout|Tabs?)\b|\.gitbook\//, `${page.id}#${section.id}`);
      assert.doesNotMatch(section.text, /(?<!your-email)@(?:gmail|yahoo|outlook|hotmail)\.\w+/i, `${page.id}#${section.id}`);
    }
  }
});

test("everyday questions get the answer that was chosen for them first", async () => {
  const first = async (question: string) => (await search(question))[0]!.id;
  for (const question of ["what is openalgo", "OpenAlgo kya hai?", "Tell me about OpenAlgo"]) assert.equal(await first(question), "docs/what-is-openalgo");
  for (const question of ["my order got rejected", "Order rejected!", "why was my order rejected"]) assert.equal(await first(question), "docs/cli/troubleshooting#an-order-is-refused");
  for (const question of ["history empty", "history api no data", "Why does history return empty data?"]) assert.equal(await first(question), "docs/api-documentation/v1/data-api/history#notes");
  assert.equal(await first("how do I uninstall the cli"), "docs/cli/installation#remove");
  assert.equal(await first("how do I connect Delta Exchange to OpenAlgo?"), "docs/crypto/exchanges/delta-exchange#save-the-keys-in-openalgo");
  assert.equal(await first("coindcx setup"), "docs/crypto/exchanges/coindcx#step-4-save-the-api-key-and-secret");
  // The key of a broker is another key.
  assert.match(await first("how do i get zerodha api key"), /brokers\/zerodha/);
  const start = performance.now();
  for (const word of ["how ", "order ", "api ", "history ", "sandbox ", "a"]) pinsFor(word.repeat(400).slice(0, 400));
  assert.ok(performance.now() - start < 50);
});

test("code that sends orders is marked, and a page with it says what to do", async () => {
  const page = await read("docs/api-documentation/v1/orders-api/placeorder");
  assert.match(page.text.split("\n")[0]!, /sends, changes or cancels orders.*Do not copy, adapt or complete/);
  assert.equal(page.metadata.orders, "true");
  assert.deepEqual(Object.keys(page).sort(), ["id", "metadata", "text", "title", "url"]);
  const plain = await read("docs/api-documentation/v1/data-api/quotes");
  assert.equal(plain.metadata.orders, undefined);
  assert.ok(!plain.text.includes("order code"));
  // The long scripts for a trading platform are not repeated.
  assert.match((await read("docs/trading-platform/amibroker/line-trading-module")).text, /\[order code left out: it is on https:/);
  let marked = 0;
  for (const { id, sections } of allPages) {
    for (const section of sections) {
      marked += section.text.split(ORDER_MARK).length - 1;
      for (const [, before, language, code] of section.text.matchAll(/(.*)\n[ \t]*```(\w*)[^\n]*\n([\s\S]*?)\n[ \t]*```/g)) {
        if (!/^(python|javascript|go|java|rust|csharp|cpp|r|matlab)$/.test(language!) || before!.includes(ORDER_MARK) || /[\u2500-\u257f]/.test(code!)) continue;
        assert.ok(!sendsOrders(code!) && !orderBody(code!), `${id}#${section.id} has order code without a mark`);
      }
    }
  }
  assert.ok(marked > 300, `only ${marked} blocks are marked`);
});

test("a wrong statement of the docs has its correction beside it and at the top of the page", async () => {
  const page = await read("docs/crypto/exchanges/delta-exchange");
  assert.match(page.text.slice(0, 300), /^Correction by OpenAlgo Assist: OpenAlgo has two crypto plugins/);
  const step = (await read("docs/crypto/exchanges/delta-exchange#step-4-save-the-api-key-and-secret")).text;
  assert.ok(!step.includes("BROKER_API_KEY") && step.includes("There is no browser login step"));
  assert.match((await read("docs/symbol-format#exchange-codes")).text, /NCDEX.*MCX_INDEX.*CRYPTO/);
  const all = JSON.stringify(allPages);
  assert.ok(!all.includes("\\u0003"), "a sign of the build is left in a text");
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i.test(JSON.stringify(allPages.filter((p) => p.id.startsWith("docs/connect-brokers")))), "a broker page has something like a real token");
});

/** A little under what the search reached on 26 December 2026, in percent. */
const FLOOR = { at3: 90, at10: 97 };

test("real questions find their page", async (t) => {
  assert.ok(questions.length >= 120);
  const pages = new Set(allPages.map((page) => page.id));
  const counts = new Map<string, { asked: number; at3: number; at10: number }>();
  for (const { question, group, answers, holdout } of questions) {
    for (const id of answers) assert.ok(pages.has(id), `${id}, the answer to "${question}", is not a page`);
    const place = (await pagesFor(question)).findIndex((page) => answers.includes(page));
    const half = holdout ? "holdout" : "tuned";
    for (const key of [half, `${half} ${group}`]) {
      const count = counts.get(key) ?? { asked: 0, at3: 0, at10: 0 };
      count.asked++;
      if (place >= 0 && place < 3) count.at3++;
      if (place >= 0) count.at10++;
      counts.set(key, count);
    }
  }
  const percent = (part: number, of: number) => Math.round((100 * part) / of);
  for (const [key, { asked, at3, at10 }] of [...counts].sort()) t.diagnostic(`${key}: ${asked} questions, in the first 3: ${percent(at3, asked)}%, in the first 10: ${percent(at10, asked)}%`);
  for (const half of ["tuned", "holdout"]) {
    const { asked, at3, at10 } = counts.get(half)!;
    assert.ok(percent(at3, asked) >= FLOOR.at3, `${half}: only ${percent(at3, asked)}% in the first 3`);
    assert.ok(percent(at10, asked) >= FLOOR.at10, `${half}: only ${percent(at10, asked)}% in the first 10`);
  }
});

test("the install commands can be copied as they stand", async () => {
  const page = await call(client, "fetch", { id: "docs/installation-guidelines/getting-started#install-commands" });
  assert.match(page.text, /irm https:\/\/openalgo\.in\/install\.ps1 \| iex/);
  assert.match(page.text, /curl -fsSL https:\/\/openalgo\.in\/install\.sh \| bash/);
});
