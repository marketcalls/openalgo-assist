import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { call, connect } from "./helper.ts";

let client: Client;
before(async () => { client = await connect(); });
after(() => client.close());

const GOALS = ["strategy", "indicator", "scanner", "alert", "review"];

test("every goal has the guide and an interview of its own kind", async () => {
  const words: Record<string, RegExp> = { strategy: /What do you want to test it on/, indicator: /know at one glance/, scanner: /Which symbols/, alert: /Where should the message arrive/, review: /How many versions did you try/ };
  for (const goal of GOALS) {
    const { guide, interview } = await call(client, "get_quant_guide", { goal });
    assert.match(interview, words[goal]!, goal);
    for (const rule of [/One question per message/, /Research only/, /No advice/, /Never invent a result/, /Your plan in simple words/, /In simple words/]) assert.match(guide, rule);
  }
});

test("the guide names only tools that the server has, and no files or skills of the plugin", async () => {
  const known = new Set((await client.listTools()).tools.map(({ name }) => name));
  for (const goal of GOALS) {
    const { guide, interview } = await call(client, "get_quant_guide", { goal });
    const text = guide + interview;
    for (const [, name] of text.matchAll(/`((?:get|check|build|explain)_[a-z_]+)`/g)) assert.ok(known.has(name!), `${goal} names ${name}`);
    assert.doesNotMatch(text, /references\/|\.md\)/);
    assert.doesNotMatch(text, /`openalgo-[a-z-]+`/);
  }
});

test("after 'you choose the rest' nobody is asked for a yes, and optimizing is not refused for want of a result", async () => {
  const { guide } = await call(client, "get_quant_guide", { goal: "strategy" });
  const example = (guide as string).slice((guide as string).indexOf("## How it sounds"));
  assert.match(example, /You choose the rest\.[\s\S]*complete script in the\s+(?:> )?same message/);
  assert.doesNotMatch(example, /asks for a yes/);
  assert.match(guide, /have not run it yet, give them what they ask for now/);
});

test("the building table keeps its rows in shape", async () => {
  const { guide } = await call(client, "get_quant_guide", { goal: "strategy" });
  const table = (guide as string).split("\n").filter((row, i, all) => row.startsWith("|") && all.slice(0, i).some((r) => r.startsWith("| Build |")) || row.startsWith("| Build |"));
  assert.ok(table.length >= 8);
  for (const row of table) assert.equal(row.split("|").length, 4, row);
});

test("never asks for money matters of a person, and gives no order code", async () => {
  for (const goal of GOALS) {
    const { interview } = await call(client, "get_quant_guide", { goal });
    assert.doesNotMatch(interview, /\b(?:your (?:income|savings|age)|risk appetite|net worth)\b/i);
    assert.doesNotMatch(interview, /placeorder|place_order/i);
  }
});

test("the prompt starts the interview and carries the idea", async () => {
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map(({ name }) => name), ["quant"]);
  const text = async (args: Record<string, string>) => ((await client.getPrompt({ name: "quant", arguments: args })).messages[0]!.content as { text: string }).text;
  assert.match(await text({}), /one question at a time/);
  assert.match(await text({ idea: "buy the dip in SBIN" }), /My idea: buy the dip in SBIN$/);
  // Claude Code hands over only the first word of what was typed after the command.
  assert.match(await text({ idea: "I" }), /My idea \(my app may have passed on only its first word\): I$/);
});
