import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SOURCES } from "../build/lib.ts";
import { MEANS } from "../src/tools/cli.ts";
import { call, connect, diskData } from "./helper.ts";

const client = await connect();
const ask = (command?: string) => call(client, "get_cli_command", command === undefined ? {} : { command });
const index = await diskData().need<any>("cli/index.json");

test("without a command: install on three systems, login, exit codes and every command", async () => {
  const { overview, commands } = await ask();
  assert.match(overview.install.macos, /^curl -fsSL https:\/\/raw\.githubusercontent\.com\/marketcalls\/openalgo-cli\/main\/install\.sh \| sh$/);
  assert.equal(overview.install.linux, overview.install.macos);
  assert.match(overview.install.windows, /^irm .*install\.ps1 \| iex/);
  assert.deepEqual(overview.exit_codes.map((one: any) => one.code), [0, 1, 2]);
  assert.equal(commands.length, index.commands.length);
  assert.ok(commands.length > 90);
  assert.deepEqual(overview.for_a_person.map((one: any) => one.command), ["openalgo tui", "openalgo scalp"]);
});

const tree = `${SOURCES.cli}/internal/cmd/testdata/command_tree.golden`;
test("every command and flag of the program is here, with a description", { skip: !existsSync(tree) }, async () => {
  let path = "";
  let flags: any[] = [];
  for (const line of (await readFile(tree, "utf8")).trim().split("\n")) {
    if (!line.startsWith(" ")) {
      path = line.replace(/^openalgo ?/, "");
      if (!path) continue;
      const result = await ask(path);
      assert.equal(result.command?.command, `openalgo ${path}`);
      flags = result.command.flags;
    } else if (path) {
      const flag = flags.find((one) => one.flag === `--${/--([\w-]+)/.exec(line)![1]}`);
      assert.ok(flag?.description, `${path} ${line}`);
    }
  }
});

test("a command that sends an order is flagged and its examples only preview", async () => {
  const result = await ask("order place");
  assert.equal(result.command.can_send_orders, true);
  assert.ok(result.command.examples.every((line: string) => line.includes("--dry-run")));
  assert.match(result.note, /user's own step/);
  assert.match(result.note, /sandbox mode, also called Analyzer mode/);
  assert.deepEqual(result.command.flags.find((one: any) => one.flag === "--pricetype").allowed_values, ["MARKET", "LIMIT", "SL", "SL-M"]);
  assert.equal(result.command.flags.find((one: any) => one.flag === "--symbol").required, true);
  assert.equal(result.command.flags.find((one: any) => one.flag === "--strategy").required, false);
});

test("every order command is flagged, and no reading command is", () => {
  const orders = index.commands.filter((one: any) => one.orders).map((one: any) => one.command);
  for (const name of ["order place", "order cancel-all", "position close-all", "gtt place", "option multi-order", "strategy start", "strategy stop", "scalp", "tui", "api"]) {
    assert.ok(orders.includes(name), name);
  }
  assert.ok(!orders.some((name: string) => / (list|get|status|quote|history|chain|backtest)$/.test(name)), orders.join());
});

test("crypto: the exchange and how to find the symbol are named", async () => {
  for (const command of ["data history", "data quote", "order place", "option chain"]) assert.match((await ask(command)).note, /--exchange CRYPTO/, command);
  assert.equal((await ask("market holidays")).note, undefined);
});

test("the programs for a person", async () => {
  const scalp = await ask("openalgo scalp");
  assert.equal(scalp.command.for_a_person, true);
  assert.match(scalp.command.about, /do not run after you close it/);
  assert.match(scalp.note, /80 by 24/);
  assert.equal(scalp.docs, "https://docs.openalgo.in/cli/scalper");
  assert.equal((await ask("tui")).docs, "https://docs.openalgo.in/cli/terminal");
});

test("a question in the words of a user finds its command or its part", async () => {
  assert.equal((await ask("$ openalgo order place --symbol SBIN --exchange NSE")).command.command, "openalgo order place");
  assert.equal((await ask("Data History")).command.command, "openalgo data history");
  assert.equal((await ask("telegram config set")).command.command, "openalgo telegram config set");
  assert.equal((await ask("options")).commands.length, 7);
  assert.ok((await ask("strategies")).commands.length > 5);
  assert.ok((await ask("install")).overview.install);
  assert.ok((await ask("how do I install it on Windows")).overview.install);
  assert.ok((await ask("exit codes")).overview.exit_codes);
});

test("everyday words lead to the command that does it", async () => {
  const names = new Set(index.commands.map((one: any) => one.command));
  for (const [phrase, commands] of MEANS) for (const name of commands) assert.ok(names.has(name), `${phrase}: ${name}`);

  const first = async (question: string) => {
    const { command, commands } = await ask(question);
    return (command?.command ?? commands?.[0].split(":")[0] ?? "").replace("openalgo ", "");
  };
  for (const [question, command] of [
    ["live prices", "stream ltp"], ["price of a stock", "data quote"], ["historical data", "data history"], ["how do I cancel all orders", "order cancel-all"], ["square off", "position close-all"],
    ["balance", "account funds"], ["lot size", "symbol get"], ["is the market open", "market timings"], ["shell completion", "completion"], ["send a message", "telegram notify"], ["place order", "order place"], ["not working", "doctor"],
  ]) assert.equal(await first(question!), command, question);
  // "api" is a command that can send orders. Who asks for the key wants to log in.
  assert.deepEqual(Object.keys((await ask("api key")).overview), ["log_in"]);
});

test("removing the program: every step, and what stays", async () => {
  for (const question of ["uninstall", "remove the cli"]) {
    const { overview, docs } = await ask(question);
    assert.deepEqual(Object.keys(overview), ["remove"], question);
    assert.match(JSON.stringify(overview.remove), /openalgo skill uninstall.*LOCALAPPDATA.*Path.*command -v openalgo.*API key.*rm -r ~\/\.config\/openalgo.*cli\/installation#remove/);
    assert.ok(docs);
  }
  assert.equal((await ask("skill uninstall")).command.command, "openalgo skill uninstall");
});

test("the streams name the fields of a message", async () => {
  const fields = async (command: string) => (await ask(command)).command.returns.map((one: any) => one.field);
  assert.deepEqual(await fields("stream ltp"), [".type", ".symbol", ".exchange", ".mode", ".broker", ".data", ".data.ltp", ".data.timestamp"]);
  assert.ok((await fields("stream quote")).includes(".data.volume"));
  assert.ok((await fields("stream depth")).includes(".data.depth.buy[].price"));
  assert.ok((await fields("stream orders")).includes(".order_status"));
});

test("an unknown command gives suggestions and no invention", async () => {
  const unknown = await ask("history");
  assert.equal(unknown.found, false);
  assert.match(unknown.message, /For a topic use search/);
  assert.ok(unknown.suggestions.includes("data history"));
  for (const odd of ["frobnicate", "'; rm -rf /", "x".repeat(5000), "--", "[]"]) assert.equal(typeof (await ask(odd)).found, "boolean");
});
