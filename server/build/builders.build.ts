/**
 * Writes `data/cli/` and `data/flow/`: what get_cli_command, get_flow_nodes and check_flow_workflow know.
 *
 * Both come from code: the command tree and the operations of the openalgo CLI, and the Flow validator, executor and
 * editor of the OpenAlgo server. The build stops when a command or a node type has no entry, or a source changed shape.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FLAG_AS_NUMBER } from "../src/flow/settings.ts";
import { cleanMarkdown, docsUrl, PROJECT, prove, read, SOURCES, writeFolder } from "./lib.ts";

const fail = (message: string): never => {
  throw new Error(message);
};

// ---------------------------------------------------------------------------------------------------- command line

/** Reads one Go value, such as `Op{Name: "x", Flags: []FlagDef{{...}}}`, as plain JavaScript. */
function goValue(text: string, start: number): [value: any, end: number] {
  let at = start;
  const blank = () => {
    at += /^(?:\s|\/\/[^\n]*)*/.exec(text.slice(at, at + 4000))![0].length;
  };
  blank();
  if (text[at] === '"' || text[at] === "`") {
    let value = "";
    for (;;) {
      const quoted = text[at] === "`" ? text.slice(at, text.indexOf("`", at + 1) + 1) : /^"(?:[^"\\]|\\.)*"/.exec(text.slice(at))![0];
      value += quoted[0] === "`" ? quoted.slice(1, -1) : JSON.parse(quoted);
      at += quoted.length;
      const more = /^\s*\+\s*(?=["`])/.exec(text.slice(at, at + 200));
      if (!more) return [value, at];
      at += more[0].length;
    }
  }
  if (text.startsWith("func", at)) {
    at = text.indexOf("{\n", at) + 1;
    for (let depth = 1; depth; at++) {
      if (text.startsWith("//", at)) at = text.indexOf("\n", at);
      else if (text[at] === "`") at = text.indexOf("`", at + 1);
      else if (text[at] === '"') at += /^"(?:[^"\\]|\\.)*"/.exec(text.slice(at))![0].length - 1;
      else if (text[at] === "'") at += /^'(?:[^'\\]|\\.)*'/.exec(text.slice(at))![0].length - 1;
      else depth += text[at] === "{" ? 1 : text[at] === "}" ? -1 : 0;
    }
    return [undefined, at];
  }
  const word = /^[&[\]\w.]*/.exec(text.slice(at, at + 200))![0];
  at += word.length;
  if (!word && text[at] !== "{") fail(`cannot read this Go value: ${text.slice(at, at + 60)}`);
  if (text[at] === "(") at = text.indexOf(")", at) + 1;
  if (text[at] !== "{") return [word === "true" ? true : word === "false" ? false : /^-?\d+$/.test(word) ? Number(word) : word, at];
  at++;
  const items: any[] = [];
  const fields: Record<string, any> = {};
  let named = false;
  for (;;) {
    blank();
    if (text[at] === "}") return [named ? fields : items, at + 1];
    const key = /^"?([\w-]+)"?:\s*/.exec(text.slice(at, at + 100));
    if (key) at += key[0].length;
    const [value, end] = goValue(text, at);
    if (key) {
      named = true;
      fields[key[1]!] = value;
    } else items.push(value);
    at = end;
    blank();
    if (text[at] === ",") at++;
  }
}

/** Every `var <name> = <type>{` of a Go file. */
function goVariables(text: string, type: string): Map<string, any> {
  const found = new Map<string, any>();
  for (const match of text.matchAll(new RegExp(`^var (\\w+) = &?(?:\\w+\\.)?${type}(?=\\{)`, "gm"))) {
    found.set(match[1]!, goValue(text, match.index + match[0].length)[0]);
  }
  return found;
}

interface Command {
  path: string;
  short: string;
  long: string;
  examples: string[];
  usage: string;
  op?: any;
  /** Flags described by an operation. */
  known: any[];
  file?: string;
  variable?: string;
}

/** Files with commands written by hand, and the group that their commands belong to. */
const HAND_WRITTEN: Record<string, string> = {
  "tui.go": "", "scalp.go": "", "root.go": "", "doctor.go": "", "api.go": "", "update.go": "",
  "stream.go": "stream", "skill.go": "skill", "profile.go": "profile", "chart_open.go": "chart",
};

/**
 * What a command changes. Orders can move money, so these are flagged in every answer. The build stops when the CLI
 * gains an operation with side effects that is not listed here.
 */
const PLACES = "It sends an order. In live mode the order is real and goes to the broker at once, without a question.";
const CHANGES = "It changes or cancels orders. In live mode that happens at the broker at once, without a question.";
const CLOSES = "It closes positions with market orders. In live mode they are real and go out at once, without a question.";
const ORDERS: Record<string, string> = {
  tui: "A person can send orders in it, each one after a review, with Enter.",
  scalp: "A person trades with it: once scalping is turned on, one key sends a market order at once, without a review.",
  api: "It calls any endpoint of the server, also those that send orders, and it has no --dry-run.",
  "order place": PLACES, "order smart": PLACES, "order basket": PLACES, "order split": PLACES,
  "option order": PLACES, "option multi-order": PLACES,
  "gtt place": "It places a trigger that sends an order later. In live mode the order is real.",
  "order modify": CHANGES, "order cancel": CHANGES, "gtt modify": CHANGES, "gtt cancel": CHANGES,
  "order cancel-all": `${CHANGES} It covers every open order of the account, not only those of the command line.`,
  "position close-all": `${CLOSES} It covers every open position of the account.`,
  "strategy start": "It starts a strategy that sends orders. With --mode live they are real, also while the server is in sandbox mode.",
  "strategy stop": CLOSES, "strategy close-all": CLOSES, "strategy close-leg": CLOSES,
};
const OTHER_EFFECTS: Record<string, string> = {
  "analyzer toggle": "It switches the whole server. With --mode=false the orders of every program that uses this server are real.",
};
for (const path of ["discord notify", "slack notify", "whatsapp notify", "telegram notify", "telegram broadcast"]) {
  OTHER_EFFECTS[path] = "It sends a message to people.";
}
for (const path of ["chart set", "telegram config set", "telegram preferences set", "telegram start", "telegram stop"]) {
  OTHER_EFFECTS[path] = "It changes a setting of the server.";
}

async function commandLine(): Promise<void> {
  const go = (name: string) => read("cli", `internal/cmd/${name}`);
  const operations = goVariables(await read("cli", "internal/api/descriptions.gen.go"), "Op");
  const generated = await go("commands.gen.go");
  const groups = goVariables(generated, "Command");

  // The group of each generated command, and its operation.
  const commands = new Map<string, Command>();
  const parents = new Map([...generated.matchAll(/^\t(\w+)\.AddCommand\((\w+)\)$/gm)].map((m) => [m[2]!, m[1]!]));
  const pathOf = (variable: string): string => {
    const parent = parents.get(variable);
    return `${parent ? `${pathOf(parent)} ` : ""}${groups.get(variable)?.Use ?? used.get(variable)}`;
  };
  const used = new Map<string, string>();
  const uses = [...generated.matchAll(/^var (\w+) = fetchCmd\("([\w-]+)", api\.(\w+),/gm)];
  for (const [, variable, use] of uses) used.set(variable!, use!);
  const add = (command: Command) => {
    if (commands.has(command.path)) fail(`two commands named ${command.path}`);
    commands.set(command.path, command);
  };
  const lines = (example = "") => example.split("\n").map((line) => line.trim()).filter(Boolean);
  const generatedCommand = (path: string, operation: string) => {
    const op = operations.get(operation) ?? fail(`no operation ${operation}`);
    add({ path, short: op.Summary, long: op.Long ?? "", examples: lines(op.Example), usage: `openalgo ${path}`, op, known: op.Flags ?? [] });
  };
  for (const [, variable, , operation] of uses) generatedCommand(pathOf(variable!), operation!);
  for (const [, variable, operation] of generated.matchAll(/^\tattachCmd\((\w+), api\.(\w+),/gm)) generatedCommand(pathOf(variable!), operation!);

  const files = new Map<string, string>();
  for (const [file, group] of Object.entries(HAND_WRITTEN)) {
    files.set(file, await go(file));
    for (const [variable, one] of goVariables(files.get(file)!, "Command")) {
      const [name] = one.Use.split(" ");
      if (name === group || name === "openalgo") continue;
      const path = `${group} ${name}`.trim();
      const borrowed = new RegExp(`RegisterFlags\\(${variable}, api\\.(\\w+)\\.Flags`).exec(files.get(file)!)?.[1];
      add({ path, known: borrowed ? operations.get(borrowed).Flags : [], short: one.Short, long: one.Long ?? "", examples: lines(one.Example), usage: `openalgo ${group} ${one.Use}`.replace("  ", " "), file, variable });
    }
  }

  // The tree that the CLI's own test pins: every command and flag must be known here, and nothing else.
  const tree = new Map<string, { name: string; type: string; fallback: string | null }[]>();
  for (const line of (await go("testdata/command_tree.golden")).trim().split("\n")) {
    const flag = /^ {2}--([\w-]+) \((\w+)(?:, default=(.*))?\)$/.exec(line);
    if (flag) [...tree.values()].at(-1)!.push({ name: flag[1]!, type: flag[2]!, fallback: flag[3] ?? null });
    else tree.set((/^openalgo ?(.*)$/.exec(line) ?? fail(`command_tree.golden: ${line}`))[1]!, []);
  }
  const everywhere = tree.get("")!;
  tree.delete("");
  const missing = [...tree.keys()].filter((path) => !commands.has(path));
  const unknown = [...commands.keys()].filter((path) => !tree.has(path));
  if (missing.length || unknown.length) fail(`commands differ from command_tree.golden: missing ${missing}; unknown ${unknown}`);

  // The table of the docs has the plainest words for what a command does.
  const reference = await read("docs", "cli/command-reference.md");
  const page = docsUrl("cli/command-reference.md") ?? fail("no web address for the command reference");
  const purposes = new Map<string, { text: string; section: string }>();
  let section = "";
  for (const line of reference.split("\n")) {
    if (line.startsWith("## ")) section = line.slice(3).trim();
    const row = /^\| `([a-z][a-z -]*)` \| ([^|]+) \|/.exec(line);
    if (row && section !== "All Commands") purposes.set(row[1]!, { text: plain(row[2]!), section });
  }

  const usageOf = (command: Command, name: string): string => {
    if (name === "dry-run") return "Show the request without sending it. No API key is needed.";
    const text = files.get(command.file!)!;
    const flag = (owner: string) => new RegExp(`${owner}(?:\\.Flags\\(\\))?\\.\\w+\\("${name}", [^\\n]*?, ("(?:[^"\\\\]|\\\\.)*"(?: ?\\+ ?[\\w.]+ ?\\+ ?"[^"]*")?)\\)`).exec(text)?.[1];
    const raw = flag(command.variable!) ?? flag("(?:\\bc|\\bf)") ?? fail(`no description of --${name} of ${command.path}`);
    const constants: Record<string, string> = { "config.DefaultHost": "http://127.0.0.1:5000", "config.DefaultProfileName": "default" };
    return raw.replace(/" ?\+ ?([\w.]+) ?\+ ?"/g, (_, name) => constants[name] ?? fail(`unknown constant ${name}`)).replace(/^"|"$/g, "").replace(/\\"/g, '"');
  };

  const streams = streamFields(files.get("stream.go")!);
  const out = new Map<string, unknown>();
  const listed: { group: string; command: string; purpose: string; orders: boolean }[] = [];
  for (const [path, flags] of tree) {
    const command = commands.get(path)!;
    const purpose = { ...(purposes.get(path) ?? fail(`no line for "${path}" in cli/command-reference.md`)) };
    // "The same for several symbols" needs the line above it, so the program's own words are better there.
    if (purpose.text.startsWith("The same ")) purpose.text = command.short;
    purpose.text = purpose.text.replace(/\. See [^.]+$/, "");
    const orders = path in ORDERS;
    const effect = ORDERS[path] ?? OTHER_EFFECTS[path] ?? null;
    if (command.op?.Mutating && !effect) fail(`"${path}" changes something: say what in ORDERS or OTHER_EFFECTS`);
    const preview = flags.some((flag) => flag.name === "dry-run");
    listed.push({ group: purpose.section, command: path, purpose: purpose.text, orders });
    out.set(`commands/${path.replaceAll(" ", "-")}.json`, {
      command: `openalgo ${path}`,
      usage: command.usage,
      group: purpose.section,
      purpose: purpose.text,
      about: command.long.replace(/([^\n])\n(?![\n ])/g, "$1 "),
      for_a_person: path === "tui" || path === "scalp",
      can_send_orders: orders,
      effect,
      dry_run: preview,
      flags: flags.map(({ name, type, fallback }) => {
        const known = command.known.find((one) => one.Name === name);
        if (command.op && !known && name !== "dry-run") fail(`operation of ${path} has no flag ${name}`);
        return {
          flag: `--${name}`,
          type: { json: "JSON", array: "JSON list", object: "JSON object" }[known?.Type as string] ?? known?.Type ?? type,
          required: Boolean(known?.Required && !known.CLIDefault),
          default: known?.Default ?? fallback,
          ...(known?.Completions ? { [known.Open ? "known_values" : "allowed_values"]: known.Completions } : {}),
          description: known?.Description ?? usageOf(command, name),
        };
      }),
      // An order never goes out by copying a line from here.
      examples: [...new Set(command.examples.map((line) => (orders && preview && !line.includes("--dry-run") ? `${line} --dry-run` : line)))],
      endpoint: command.op ? `${command.op.Method} /api/v1${command.op.Path}` : null,
      returns: fieldsOf(command.op?.Response ?? streams[path] ?? []),
      timeout_seconds: command.op?.TimeoutSeconds || null,
      docs: path === "tui" ? docsUrl("cli/terminal.md") : path === "scalp" ? docsUrl("cli/scalper.md") : `${page}#${anchor(purpose.section)}`,
    });
  }

  // The library behind the program adds these two, so they are not in its list of commands.
  const ADDED = {
    completion: {
      usage: "openalgo completion bash|zsh|fish|powershell",
      about: "With completion, the Tab key completes commands, flags and values such as NSE or LIMIT. The command prints the script for your shell, and its help says where to save it.",
      examples: ["zsh", "bash", "fish", "powershell"].map((shell) => `openalgo completion ${shell} --help`),
      docs: `${docsUrl("cli/installation.md")}#shell-completion`,
    },
    help: { usage: "openalgo help [command]", about: "", examples: ["openalgo help order place", "openalgo order place --help", "openalgo --help-all"], docs: `${page}#utilities` },
  };
  for (const [path, more] of Object.entries(ADDED)) {
    const { text, section } = purposes.get(path) ?? fail(`no line for "${path}" in cli/command-reference.md`);
    listed.push({ group: section, command: path, purpose: text, orders: false });
    out.set(`commands/${path}.json`, {
      command: `openalgo ${path}`, group: section, purpose: text, for_a_person: false, can_send_orders: false, effect: null, dry_run: false, flags: [], endpoint: null, returns: [], timeout_seconds: null, ...more,
    });
  }

  const globalFlags = [...section_(reference, "Global Flags").matchAll(/^\| (`.*?) \| (.*?) \|$/gm)].map((m) => ({ flag: plain(m[1]!), description: plain(m[2]!) }));
  for (const { name } of everywhere) if (!globalFlags.some((one) => one.flag.includes(`--${name}`))) fail(`global flag --${name} is not in the docs`);
  const automation = await read("docs", "cli/output-and-automation.md");
  const exitCodes = [...section_(automation, "Exit Codes").matchAll(/^\| `(\d)` \| (.*?) \|$/gm)].map((m) => ({ code: Number(m[1]), meaning: plain(m[2]!) }));
  if (exitCodes.length !== 3) fail("the exit codes of the CLI changed");

  await prove([
    { source: "docs", file: "cli/installation.md", quote: SHELL_INSTALL },
    { source: "docs", file: "cli/installation.md", quote: WINDOWS_INSTALL },
    { source: "docs", file: "cli/installation.md", quote: GO_INSTALL },
    { source: "cli", file: "docs/openalgo-cli.md", quote: SHELL_INSTALL },
    { source: "cli", file: "docs/openalgo-cli.md", quote: WINDOWS_INSTALL },
    { source: "docs", file: "cli/installation.md", quote: "Windows 10 or newer, macOS 12 or newer, or Linux, on a 64-bit Intel, AMD or ARM processor." },
    { source: "docs", file: "cli/installation.md", quote: "`openalgo update --yes` does not ask, and `openalgo update --check` only looks." },
    { source: "docs", file: "cli/installation.md", quote: "A Homebrew formula is not published yet." },
    { source: "docs", file: "cli/installation.md", quote: "Only these ways need Go, version 1.26 or newer" },
    { source: "docs", file: "cli/installation.md", quote: "With completion, the Tab key completes commands, flags and values such as `NSE` or `LIMIT`. `openalgo completion` prints the script for your shell, and its help says where to save it:" },
    { source: "docs", file: "cli/installation.md", quote: "openalgo completion powershell --help" },
    { source: "docs", file: "cli/installation.md", quote: "Remove the [agent skill](#agent-skill). A skill that you edited stays:" },
    { source: "docs", file: "cli/installation.md", quote: "delete the folder `%LOCALAPPDATA%\\Programs\\openalgo`. Then open Settings, search for \"Edit environment variables for your account\", and remove this folder from `Path`." },
    { source: "docs", file: "cli/installation.md", quote: "`command -v openalgo` prints where the program is. Delete that file." },
    { source: "docs", file: "cli/installation.md", quote: "Your settings stay, with the **API key** and the saved stops." },
    { source: "docs", file: "cli/installation.md", quote: "Remove-Item -Recurse $HOME\\.config\\openalgo" },
    { source: "docs", file: "cli/installation.md", quote: "rm -r ~/.config/openalgo" },
    { source: "docs", file: "cli/installation.md", quote: "The API key itself stays valid until you make a new one in OpenAlgo. Nothing changes on the server: open orders, positions and strategies go on." },
    { source: "docs", file: "cli/installation.md", quote: "For `openalgo tui` and `openalgo scalp` use Windows Terminal" },
    { source: "docs", file: "cli/authentication.md", quote: "export OPENALGO_HOST=http://127.0.0.1:5000 # optional, this is the default" },
    { source: "docs", file: "cli/authentication.md", quote: "Avoid `--key` on a shared computer, because the shell then keeps the key in its history." },
    { source: "docs", file: "cli/README.md", quote: "After a review, with Enter" },
    { source: "docs", file: "cli/README.md", quote: "At once: one key is one market order" },
    { source: "docs", file: "cli/ai-agents.md", quote: "Those are for a person and end with an error in a script." },
    { source: "docs", file: "cli/output-and-automation.md", quote: "Every command that changes something accepts `--dry-run`." },
    { source: "docs", file: "cli/output-and-automation.md", quote: "The raw `openalgo api` has no `--dry-run`." },
    { source: "cli", file: "internal/cmd/scalp.go", quote: "They do not run after you close it, while the computer sleeps, or without a connection." },
    { source: "cli", file: "internal/cmd/scalp.go", quote: "openalgo scalp --symbol BTCUSDFUT --exchange CRYPTO --no-chart" },
    { source: "cli", file: "internal/cmd/tui.go", quote: "Every order is shown for review first, and only Enter sends it." },
    { source: "cli", file: ".agents/skills/openalgo-cli/SKILL.md", quote: "An order was placed only if the reply has an `orderid`" },
  ]);

  out.set("index.json", {
    about:
      "openalgo is one program for macOS, Linux and Windows. It connects to the user's own OpenAlgo server; the broker login stays there. " +
      "It has commands that print JSON, for scripts and AI agents, and two full-screen programs for a person.",
    install: {
      needs: "macOS 12 or newer, Linux, or Windows 10 or newer, on a 64-bit Intel, AMD or ARM processor, and a running OpenAlgo server.",
      macos: SHELL_INSTALL,
      linux: SHELL_INSTALL,
      windows: `${WINDOWS_INSTALL}   (in PowerShell)`,
      with_go: `${GO_INSTALL}   (Go 1.26 or newer; then run openalgo skill install if a coding agent will use it)`,
      homebrew: "Not published yet.",
      check: ["openalgo version", "openalgo doctor"],
      update: "openalgo update (asks first; --check only looks). Close openalgo tui and openalgo scalp before.",
      docs: docsUrl("cli/installation.md"),
    },
    remove: {
      before: "Close openalgo tui and openalgo scalp. A stop that openalgo scalp watches ends with the program: first close the position, or leave a stop order at the broker.",
      agent_skill: "openalgo skill uninstall (a skill that you edited stays)",
      program_windows: "Delete the folder %LOCALAPPDATA%\\Programs\\openalgo. Then open Settings, search for \"Edit environment variables for your account\", and remove this folder from Path.",
      program_macos_and_linux: "command -v openalgo prints where the program is. Delete that file.",
      settings: "They stay, with the API key and the saved stops. To delete them too: Remove-Item -Recurse $HOME\\.config\\openalgo in PowerShell, rm -r ~/.config/openalgo on macOS and Linux.",
      after: "The API key stays valid until a new one is made in OpenAlgo. Nothing changes on the server: open orders, positions and strategies go on.",
      docs: `${docsUrl("cli/installation.md")}#remove`,
    },
    log_in: {
      command: "openalgo profile login",
      note:
        "It asks for the address of the OpenAlgo server and for the API key, which is not shown while it is pasted. Type the key only there: never into a chat, " +
        "and not after --key, because the shell keeps it in its history. For scripts and agents set OPENALGO_API_KEY, and OPENALGO_HOST when the server is not http://127.0.0.1:5000.",
      docs: docsUrl("cli/authentication.md"),
    },
    for_a_person: [
      {
        command: "openalgo tui",
        what: "The trading terminal: watchlists, charts, option chains, orders and positions on a full screen. Every order is shown for review, and only Enter sends it.",
        docs: docsUrl("cli/terminal.md"),
      },
      {
        command: "openalgo scalp",
        what:
          "The keyboard scalper: once scalping is turned on, one arrow key is one market order, sent at once. Its stops and targets run only while the program is open, " +
          "not after it is closed, while the computer sleeps or without a connection. Crypto works too: openalgo scalp --symbol BTCUSDFUT --exchange CRYPTO.",
        docs: docsUrl("cli/scalper.md"),
      },
    ],
    person_note: "Both need a terminal of at least 80 by 24 and end with an error in a script. On Windows use Windows Terminal. An AI agent uses the other commands.",
    orders: {
      rule:
        "Commands ask nothing before they act, and an order is real when the server is in live mode. Sending orders is the user's own step: look at the request with --dry-run first, " +
        "then try it in sandbox mode, which is also called Analyzer mode.",
      see_the_mode: "openalgo analyzer status",
      sandbox_mode: "openalgo analyzer toggle --mode=true",
      result: "An order was placed only if the reply has an orderid (trigger_id for gtt place). Exit code 0 alone does not prove it.",
    },
    exit_codes: exitCodes,
    global_flags: globalFlags,
    help: ["openalgo --help-all", "openalgo order place --help", "openalgo order place --schema"],
    commands: listed,
    docs: docsUrl("cli/README.md"),
    reference: page,
  });
  await writeFolder("cli", out);
  console.log(`cli: ${tree.size} commands, ${listed.filter((one) => one.orders).length} of them can send or change orders`);
}

const SHELL_INSTALL = "curl -fsSL https://raw.githubusercontent.com/marketcalls/openalgo-cli/main/install.sh | sh";
const WINDOWS_INSTALL = "irm https://raw.githubusercontent.com/marketcalls/openalgo-cli/main/install.ps1 | iex";
const GO_INSTALL = "go install github.com/marketcalls/openalgo-cli/cmd/openalgo@latest";

/** Markdown of a table cell as plain text. */
const plain = (text: string) => text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replaceAll("`", "").replaceAll("\\|", "|").trim();

/** The address of a heading on the docs site. */
const anchor = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/ +/g, "-");

/** The text below a heading, up to the next one of the same or a higher level. */
function section_(markdown: string, heading: string): string {
  const start = new RegExp(`^(#+) ${heading}$`, "m").exec(markdown) ?? fail(`no heading "${heading}"`);
  const rest = markdown.slice(start.index + start[0].length);
  const end = new RegExp(`^#{1,${start[1]!.length}} `, "m").exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

/** What --schema prints for a stream. The program puts its table together from four functions, and so does this. */
function streamFields(text: string): Record<string, any[]> {
  const after = (start: string) => goValue(text, (text.includes(start) ? text.indexOf(start) : fail(`stream.go changed: ${start}`)) + start.length);
  const [level] = after("func depthLevel() []api.ResponseField {\n\treturn ");
  const [around] = after("data = append(data, api.ResponseField{Name: \"timestamp\", Type: \"number\", Description: \"tick time in epoch milliseconds\"})\n\treturn ");
  const [quote] = after("func quoteFields() []api.ResponseField {\n\tvar out []api.ResponseField\n\tfor _, f := range ");
  const market = (fields: any[]) => around.map((one: any) => (one.Fields === "data" ? { ...one, Fields: [...fields, { Name: "timestamp", Type: "number", Description: "tick time in epoch milliseconds" }] } : one));
  const [ltp, next] = after("\"depth\": marketDataSchema(\n");
  const [depth] = goValue(text, text.indexOf(",", next) + 1);
  for (const side of depth.Fields) side.Fields = side.Fields === "depthLevel" ? level : fail("stream.go changed: depthLevel");
  if (!text.includes('"quote": marketDataSchema(quoteFields()...)') || ltp.Name !== "ltp") fail("stream.go changed: quote or ltp");
  return {
    "stream ltp": market([ltp]),
    "stream quote": market(quote.map(([Name, Description]: string[]) => ({ Name, Type: "number", Description }))),
    "stream depth": market([ltp, depth]),
    "stream orders": after('"orders": ')[0],
  };
}

/** The fields of an answer as paths, such as `data.lotsize`, for use with --jq. */
function fieldsOf(fields: any[], above = ""): { field: string; type: string; description: string }[] {
  return fields.flatMap((one) => {
    const field = `${above}${one.Name}${one.Type.startsWith("[]") ? "[]" : ""}`;
    return [{ field: `.${field}`, type: one.Type, description: one.Description ?? "" }, ...fieldsOf(one.Fields ?? [], `${field}.`)];
  });
}

// ----------------------------------------------------------------------------------------------------- Flow editor

const VALIDATOR = "services/flow_workflow_validator.py";
const CONTRACTS = "services/flow_node_contracts.py";
const EXECUTOR = "services/flow_executor_service.py";
const PRICE_MONITOR = "services/flow_price_monitor_service.py";
const SCHEDULER = "services/flow_scheduler_service.py";
const INDICATORS = "services/indicator_service.py";
const EDITOR = "frontend/src/lib/flow/constants.ts";
const OPTION_CHAIN_PAGE = "api-documentation/v1/data-api/option-chain.md";
const IMPORT_FORMAT = "docs/prompt/flow-import-format.md";
const NODE_PAGE = "flow-editor/node-reference.md";

/** Reads constants of a Python module that are plain values. `elsewhere` knows the names the module imports. */
function python(source: string, elsewhere: (name: string) => any = (name) => fail(`no constant ${name}`)): (name: string) => any {
  const constant = (name: string): any => {
    const found = new RegExp(`^ *${name}(?:: [^=\\n]+)? = `, "m").exec(source);
    return found ? value(found.index + found[0].length)[0] : elsewhere(name);
  };
  const blank = (at: number) => at + /^(?:\s|#[^\n]*)*/.exec(source.slice(at, at + 4000))![0].length;
  const value = (start: number): [any, number] => {
    const at = blank(start);
    const rest = source.slice(at, at + 400);
    const text = /^"[^"\n]*"/.exec(rest);
    if (text) return [JSON.parse(text[0]), at + text[0].length];
    const number = /^\d[\d_]*/.exec(rest);
    if (number) return [Number(number[0].replaceAll("_", "")), at + number[0].length];
    if (rest.startsWith("frozenset(")) {
      const [inside, end] = value(at + "frozenset(".length);
      return [inside, blank(end) + 1];
    }
    const word = /^[A-Z_]+/.exec(rest);
    if (word) return [constant(word[0]), at + word[0].length];
    if (!/^[([{]/.test(rest)) fail(`cannot read this Python value: ${rest.slice(0, 60)}`);
    const items: any[] = [];
    const pairs: [string, any][] = [];
    for (let next = blank(at + 1); ; next = blank(next)) {
      if (/[)\]}]/.test(source[next]!)) return [pairs.length ? Object.fromEntries(pairs) : items, next + 1];
      const [one, end] = value(next);
      next = blank(end);
      if (source[next] === ":") {
        const [other, after] = value(next + 1);
        pairs.push([one, other]);
        next = blank(after);
      } else items.push(one);
      if (source[next] === ",") next++;
    }
  };
  return constant;
}

const KEY = '"([a-zA-Z_]+)"';
const all = (text: string, pattern: string): string[] => [...text.matchAll(new RegExp(pattern, "g"))].map((match) => match[1]!);

/** The `data` keys a piece of the executor reads: the same patterns as `generate_reference.py` of the flow-builder skill. */
function keysIn(code: string): Set<string> {
  const keys = new Set([
    ...all(code, `get_(?:str|int|float|bool)\\(\\s*node_data,\\s*${KEY}`),
    ...all(code, `node_data\\.get\\(\\s*${KEY}`),
    ...all(code, `\\bvalues\\.(?:text|enum|integer|number|value)\\(\\s*${KEY}`),
    ...all(code, `_optional_leg_text\\(\\s*values,\\s*${KEY}`),
    ...all(code, `\\bcommon_value\\(\\s*${KEY}`),
    ...all(code, `self\\.\\w+\\(\\s*node_data,\\s*${KEY}`),
  ]);
  for (const names of all(code, "self\\._supplied\\(\\s*node_data,([^)]*)\\)")) for (const key of all(names, KEY)) keys.add(key);
  for (const names of all(code, "\\bvalues\\.\\w+\\([^)]*?aliases=\\(([^)]*)\\)")) for (const key of all(names, KEY)) keys.add(key);
  return keys;
}

/** What the executor uses when a key is missing: `{ operator: ">" }`. An empty default is left out. */
function defaultsIn(code: string): Record<string, unknown> {
  const found: Record<string, unknown> = {};
  const literal = '("[^"]*"|-?\\d[\\d.]*|True|False)';
  for (const pattern of [
    `get_(?:str|int|float|bool)\\(\\s*node_data,\\s*${KEY},\\s*${literal}\\)`,
    `node_data\\.get\\(\\s*${KEY},\\s*${literal}\\)`,
    `\\bvalues\\.\\w+\\(\\s*${KEY}[^)]*?default=${literal}`,
    `\\bcommon_value\\(\\s*${KEY},\\s*${literal}\\)`,
  ]) {
    for (const [, key, text] of code.matchAll(new RegExp(pattern, "g"))) {
      const value = text === "True" ? true : text === "False" ? false : JSON.parse(text!.replace(/^(-?\d+)\.0+$/, "$1"));
      if (value !== "") found[key!] ??= value;
    }
  }
  return found;
}

/** Fields of the triggers. The executor does not read them: the scheduler and the two monitors do, at activation. */
const TRIGGER_FIELDS: Record<string, string[]> = {
  start: ["scheduleType", "time", "days", "executeAt", "intervalValue", "intervalUnit", "marketHoursOnly", "marketHoursStart", "marketHoursEnd", "marketHoursExchange"],
  priceAlert: ["symbol", "exchange", "condition", "price", "priceLower", "priceUpper", "percentage", "trigger", "expiration", "outputVariable"],
  orderUpdateTrigger: ["orderId", "symbol", "exchange", "status", "trigger"],
  webhookTrigger: [],
};

/** What a trigger does when a key is missing. */
const TRIGGER_DEFAULTS: Record<string, Record<string, unknown>> = {
  start: { marketHoursOnly: false, marketHoursExchange: "NSE", intervalValue: 1 },
  priceAlert: { trigger: "once", expiration: "none" },
  orderUpdateTrigger: { status: "complete", trigger: "once" },
};

const PRICES = ["price above 0, when priceType is LIMIT or SL", "triggerPrice above 0, when priceType is SL or SL-M"];
const EXPIRY = "expiryDate, unless underlying already names an expiry (NIFTY28OCT25FUT) or is a {{variable}}";

/** Fields that only some settings need. The importer checks them, except those marked "at run time". */
const NEEDED_WHEN: Record<string, string[]> = {
  start: [
    "time as HH:MM, when scheduleType is daily or weekly",
    "days as a list of numbers (0 = Monday, 6 = Sunday), when scheduleType is weekly",
    "executeAt as a date and time, when scheduleType is once",
    "intervalValue and intervalUnit, when scheduleType is interval",
  ],
  orderUpdateTrigger: ["orderId (a fixed order id, no {{variable}}) or symbol"],
  placeOrder: PRICES,
  smartOrder: PRICES,
  splitOrder: PRICES,
  basketOrder: PRICES,
  optionsOrder: PRICES,
  optionsMultiOrder: [
    "legs as a list with at least one leg, when strategy is custom",
    "in each leg: optionType, action, quantity, and either offset or strike together with strikeMode STRIKE",
    PRICES[0]!,
    "triggerPrice above 0, when a custom leg uses SL or SL-M; the ready-made structures accept only MARKET and LIMIT",
  ],
  indicator: ["symbol and exchange, unless sourceSeries is set"],
  optionSymbol: [EXPIRY],
  optionChain: [EXPIRY],
  syntheticFuture: ["expiryDate, always"],
  variable: ["sourceVariable, when operation is get or stringify", "value, when operation is add, subtract, multiply, divide or parse_json"],
  fundCheck: ["minAvailable (an old workflow may have threshold instead)"],
  margin: ["positionsJson, or symbol for a single position"],
  varCondition: ["rightValue, at run time: an empty value takes neither branch"],
  unsubscribe: ["symbol, at run time, unless streamType is all"],
};

const OPERATORS = [">", "<", ">=", "<=", "==", "!="];
const WORD_OPERATORS = ["gt", "lt", "gte", "lte", "eq", "neq"];

/** Values that only some nodes know. `also` are old spellings that still work. Each list has its proof below. */
const VALUES: Record<string, Record<string, { values: string[]; also?: string[] }>> = {
  start: {
    scheduleType: { values: ["once", "daily", "weekly", "interval", "manual"] },
    intervalUnit: { values: ["seconds", "minutes", "hours"] },
  },
  priceAlert: { trigger: { values: ["once", "every_time"] }, expiration: { values: ["none", "1h", "4h", "1d", "1w"] } },
  orderUpdateTrigger: { trigger: { values: ["once", "every_time"] } },
  positionCheck: { condition: { values: ["exists", "not_exists", "quantity_above", "quantity_below", "pnl_above", "pnl_below"] } },
  varCondition: { operator: { values: OPERATORS, also: WORD_OPERATORS } },
  timeCondition: { operator: { values: [">=", "<=", ">", "<", "=="] }, conditionType: { values: ["entry", "exit", "custom"] } },
  optionsMultiOrder: { strategy: { values: ["straddle", "strangle", "iron_condor", "bull_call_spread", "bear_put_spread", "custom"] } },
  priorPeriodOhlc: { period: { values: ["previous_hour", "previous_day", "previous_week", "previous_month"] }, source: { values: ["api", "db"] } },
  barOffset: { source: { values: ["api", "db"] } },
  indicator: { source: { values: ["api", "db"] } },
  unsubscribe: { streamType: { values: ["all", "ltp", "quote", "depth"] } },
  delay: { delayUnit: { values: ["seconds", "minutes", "hours"] } },
  log: { level: { values: ["info", "warn", "error"] } },
  expiry: { instrumenttype: { values: ["options", "futures"] } },
};

/** What the monitor makes of other spellings of a price alert condition. */
const CONDITION_ALIASES = {
  above: "greater_than",
  price_above: "greater_than",
  below: "less_than",
  price_below: "less_than",
  crosses_above: "crossing_up",
  cross_above: "crossing_up",
  crosses_below: "crossing_down",
  cross_below: "crossing_down",
  crosses: "crossing",
};

/** Keys that older exports carry and that nothing reads. */
const IGNORED: Record<string, Record<string, string>> = {
  start: { intervalMinutes: "use intervalValue together with intervalUnit; without them the schedule runs every minute" },
  priceAlert: { enabled: "activate or deactivate the whole workflow instead" },
  timeWindow: { days: "compare {{weekday_num}} (1 = Monday) in a varCondition node, or use marketHoursOnly on the start node" },
  getOrderStatus: { waitForCompletion: "the node asks once and does not wait; use an orderUpdateTrigger in a second workflow to react to a fill" },
  splitOrder: { delayMs: "the pause between the parts comes from the server setting ORDER_RATE_LIMIT" },
  placeOrder: { disclosedQuantity: "Flow never sends a disclosed quantity" },
  telegramAlert: { username: "the message always goes to the owner of the workflow" },
  webhookTrigger: {
    symbol: "the trigger does not filter by symbol; read {{webhook.symbol}} in the nodes after it",
    exchange: "the trigger does not filter by exchange; read {{webhook.exchange}} in the nodes after it",
  },
};

const WHOLE_NUMBERS =
  "The node cuts the quantity to a whole number: 1.5 becomes 1, and anything below 1 fails when the workflow runs. A crypto size such as 0.01 cannot be sent with this node.";
const INDIA_OPTIONS =
  "Made for Indian options. The node knows the option segments NFO, BFO, MCX, CDS, BCD, NCDEX and NCO. It has no entry for CRYPTO: with that exchange it looks for the option on NFO.";

const DAILY_BARS = "Write D for daily bars.";
const SKIPPED = "With marketHoursOnly true a run outside the hours is skipped without an error. A daily workflow at 18:00 needs marketHoursOnly false, or later hours.";

const FIXED_DATE =
  "A date that you write yourself does not move on: soon after that day the contracts are gone, every run fails, and no message comes. Tell the user to change it, or use the list of dates that the expiry node describes.";
/** Python's json.loads keeps the last of two equal keys. That is the only way to turn 04-AUG-26 into 04AUG26 in a workflow. */
const EXPIRY_LIST =
  'To follow the nearest expiry, keep a list of dates in a variable node: operation parse_json, variableName list, value {"a": {"04-AUG-26": "", "{{exp.data[0]}}": "04AUG26"}, "b": {"11-AUG-26": "", "{{exp.data[0]}}": "11AUG26"}}. ' +
  "Of two equal keys the last one counts, so {{list.a.04-AUG-26}}{{list.b.11-AUG-26}} is the nearest date without dashes. Put that text into a second variable node with operation set, and use its name in expiryDate. " +
  "It is empty when the nearest date is not in the list, and then the option node fails and no message comes. Take the dates from the answer of this node in the user's own execution log, and tell the user when the list ends.";

/** Facts of the code that the docs page does not say, each proved below. */
const NOTES: Record<string, string[]> = {
  start: [SKIPPED],
  priceAlert: [
    "OpenAlgo looks at the price every 5 seconds. moving_up, moving_down and the two with _percent compare with the look before, not with the start of the day. For \"3 percent up today\" use a start node with an interval and a priceCondition node with field change_percent.",
    "With trigger every_time only crossing_up and crossing_down wait for a new crossing. Every other condition starts the workflow again about every 5 seconds, as long as it is true.",
    "entering_channel means the same as inside_channel: the price is between priceLower and priceUpper. exiting_channel means the same as outside_channel. crossing is true within 0.1 percent of the price.",
  ],
  history: [`${DAILY_BARS} The dropdown of the editor offers 1d, which most brokers refuse.`, "The editor fills in 5m."],
  indicator: [
    DAILY_BARS,
    "vwap is not the VWAP of the day here: it does not start again each morning, but covers all bars that the node loaded, up to 200. No Flow node gives the VWAP of the day. For an alert with it use the OpenScript study openscript-supertrend-vwap-study from get_strategy_templates.",
  ],
  barOffset: [
    DAILY_BARS,
    "Two of these nodes with offsetBars 0 and 1 give the value now and the value before, also for something that you calculate from several symbols, such as a call plus a put. With both, a message comes once at the crossing and not on every run. A crossing after the last run of a day is never told, so set marketHoursEnd to the close of the exchange (get_market_rules has the hours).",
    "One symbol can get its newest bar later than another. Before you calculate with bars of two symbols, compare their timestamp in a varCondition, such as {{c0.timestamp}} == {{p0.timestamp}}. Otherwise a price of today is added to one of yesterday in the first run of a day.",
  ],
  expiry: ["The dates have dashes, such as 04-AUG-26. optionSymbol, optionChain and syntheticFuture read only 04AUG26, and no node takes the dashes out.", EXPIRY_LIST],
  optionSymbol: [FIXED_DATE, "Each optionSymbol node asks for the price again, so a call and a put from two nodes can have different strikes. For a straddle use one optionChain node."],
  optionChain: [
    FIXED_DATE,
    "ce and pe have symbol, label, ltp, bid, ask, open, high, low, prev_close, volume, oi, lotsize and tick_size. With strikeCount 1 the at-the-money call and put are {{oc.chain[1].ce.symbol}} and {{oc.chain[1].pe.symbol}}, because one strike below comes first.",
    "The strike that is at the money now was often not at the money yesterday. So a straddle that is compared with its value one bar before can send the same message again in the first run of the next day. Tell the user.",
  ],
  syntheticFuture: [FIXED_DATE],
  placeOrder: [WHOLE_NUMBERS],
  smartOrder: [WHOLE_NUMBERS.replace("anything below 1 fails when the workflow runs", "0.5 becomes 0")],
  splitOrder: [WHOLE_NUMBERS],
  basketOrder: [WHOLE_NUMBERS],
  modifyOrder: ["The new quantity is cut to a whole number: 1.5 becomes 1, and 0.5 is refused."],
  optionsOrder: ["The quantity is whole lots: 1.5 becomes 1, and anything below 1 fails when the workflow runs.", INDIA_OPTIONS],
  optionsMultiOrder: [
    "Set strategy yourself. When it is missing, the importer checks the node as a straddle, but the run treats it as custom and then fails without legs.",
    "The quantity is whole lots: 1.5 becomes 1, and anything below 1 fails when the workflow runs.",
    INDIA_OPTIONS,
  ],
  positionCheck: ["The node reads the position as a whole number, so it can miss a crypto position smaller than 1, or fail on it."],
  varCondition: [`It compares only numbers. A result that is true or false, such as {{cal.is_new_month}}, makes it fail. ${FLAG_AS_NUMBER}`],
  httpRequest: [
    "The importer refuses a timeout below 1000 or above 60000 milliseconds.",
    "Write outputVariable yourself: the editor fills in response, but in a pasted workflow without it the answer is not stored.",
  ],
  andGate: ["Write inputCount as a number, not as text. As text the run does not compare it with the wires."],
  orGate: ["Write inputCount as a number, not as text. As text the run does not compare it with the wires."],
  notGate: ["Connect exactly one condition. With more, only the first counts."],
  calendar: [
    `Its is_... results are true or false, and a varCondition node compares only numbers. ${FLAG_AS_NUMBER}`,
    "The holiday calendar is the Indian exchange calendar. Crypto trades every day, so do not use this node to stop a crypto workflow.",
  ],
};

/** Sentences of the docs that the code contradicts, and what is true. */
const CORRECTIONS: Record<string, [wrong: string, right: string]> = {
  history: [
    "A fixed dropdown on this node: `1m`, `5m`, `15m`, `1h`, `1d`. Editor default `1d`.",
    "A fixed dropdown on this node: `1m`, `5m`, `15m`, `1h`, `1d`. Editor default `5m`. For daily bars write `D` in the workflow file, because most brokers refuse `1d`.",
  ],
  optionsMultiOrder: [
    "A leg carrying `strike` and no mode is read as `STRIKE`.",
    "Always write `STRIKE` on a leg that has a `strike`: without the mode the importer accepts the leg, but the run looks for `offset` and fails.",
  ],
};

/** Indicators that return several lines, measured with openalgo 2.4.1, the version the server pins. All others return one. */
const LINES: Record<string, number> = {
  alligator: 3, ckstop: 2, ichimoku: 5, ma_envelopes: 3, supertrend: 2, elderray: 2, fisher: 2, macd: 3, ppo: 3, stochastic: 2,
  stochf: 2, stochrsi: 2, bbands: 3, chandelier_exit: 2, donchian: 3, keltner: 3, rvi: 2, starc: 3, kvo: 2, nvi_with_ema: 2,
  pvi_with_signal: 2, gator_oscillator: 2, kst: 2, tsi: 2, adx: 3, aroon: 2, dmi: 2, fractals: 2, pivot_points: 7, rwi: 2,
};

const EXAMPLE = {
  name: "Reliance RSI alert",
  nodes: [
    {
      id: "node_1", type: "start", position: { x: 300, y: 0 },
      data: { scheduleType: "interval", intervalValue: 5, intervalUnit: "minutes", marketHoursOnly: true, marketHoursStart: "09:15", marketHoursEnd: "15:30", marketHoursExchange: "NSE" },
    },
    {
      id: "node_2", type: "indicator", position: { x: 300, y: 150 },
      data: { symbol: "RELIANCE", exchange: "NSE", interval: "5m", indicatorName: "rsi", params: '{"period": 14}', outputVariable: "rsi" },
    },
    // Only the bar that goes below 30 sends a message. With the second check alone it would repeat every 5 minutes.
    { id: "node_3", type: "varCondition", position: { x: 300, y: 300 }, data: { leftValue: "{{rsi.previous.value}}", operator: ">=", rightValue: "30" } },
    { id: "node_4", type: "varCondition", position: { x: 300, y: 450 }, data: { leftValue: "{{rsi.latest.value}}", operator: "<", rightValue: "30" } },
    { id: "node_5", type: "telegramAlert", position: { x: 300, y: 600 }, data: { message: "RELIANCE RSI went below 30: {{rsi.latest.value}}" } },
  ],
  edges: [
    { id: "edge-1", source: "node_1", target: "node_2" },
    { id: "edge-2", source: "node_2", target: "node_3" },
    { id: "edge-3", source: "node_3", target: "node_4", sourceHandle: "true" },
    { id: "edge-4", source: "node_4", target: "node_5", sourceHandle: "true" },
  ],
};

const RULES = [
  "A workflow file is JSON with name, nodes and edges. Each node has id, type, position {x, y} and data. Each edge has id, source and target.",
  "Exactly one trigger: start, priceAlert, webhookTrigger or orderUpdateTrigger. Every other node must be reachable from it, and the graph has no loop.",
  "An edge that leaves a condition or a gate needs sourceHandle \"true\" or \"false\" (\"yes\" and \"no\" also work). Without it the edge is followed whatever the result.",
  "A node writes its result to the name in outputVariable. Later nodes read it as {{name.path}}. Variables do not survive the run.",
  "Because nothing is remembered, a message behind a condition is sent again on every interval while the condition is true. Check the value before too, as the example does with {{rsi.previous.value}}.",
  "A key that no code reads is ignored without a message, so check the names with check_flow_workflow before importing.",
  "On the Flow page choose Import and paste the JSON. The workflow is stored as \"<name> (imported)\" and is not active until you activate it.",
];

/** The name of each recipe of the skill in `get_flow_nodes`, and how its heading starts. */
const RECIPES: Record<string, string> = {
  "supertrend-adx": "Supertrend turns up in a strong trend",
  "breakout-retest": "Breakout above yesterday's high",
  "crypto-supertrend": "Supertrend turns on hourly bars",
  "price-level": "Price reaches a level",
  "tradingview-message": "TradingView alert becomes a message",
  "month-start": "First trading day of the month",
  "evening-summary": "Market summary in the evening",
  "option-straddle": "NIFTY straddle in percent",
};

/** The checked workflows. They are written in the skill only; a client that has just the server gets the same text. */
async function recipes(): Promise<{ recipe: string; title: string; about: string; workflow: unknown; notes: string }[]> {
  const page = await readFile(join(PROJECT, "plugin", "skills", "openalgo-flow-builder", "references", "recipes.md"), "utf8");
  const sections = page.split(/^## \d+\. /m).slice(1);
  if (sections.length !== Object.keys(RECIPES).length) fail(`the skill has ${sections.length} recipes: give each a name in RECIPES`);
  return Object.entries(RECIPES).map(([recipe, start]) => {
    const section = sections.find((one) => one.startsWith(start)) ?? fail(`no recipe of the skill starts with "${start}"`);
    const [, title, about, json, notes] = /^(.+)\n([\s\S]*?)\n```json\n([\s\S]*?)\n```\n([\s\S]*)$/.exec(section) ?? fail(`the recipe ${recipe} changed shape`);
    return { recipe, title: title!, about: about!.trim(), workflow: JSON.parse(json!), notes: notes!.trim() };
  });
}

/** `{status, data: {ltp, bids: [{price}], ...}}` as a nested object. 0 is a value, 1 is "anything", "..." means more keys. */
function shape(text: string): unknown {
  let at = 0;
  const blank = () => {
    while (/[\s,]/.test(text[at] ?? "")) at++;
  };
  const one = (): unknown => {
    blank();
    if (text[at] === "{") {
      const out: Record<string, unknown> = {};
      for (at++, blank(); text[at] !== "}"; blank()) {
        const name = /^(?:\.\.\.|\w+)/.exec(text.slice(at))?.[0] ?? fail(`cannot read the shape ${text}`);
        at += name.length;
        blank();
        out[name] = 0;
        if (name === "...") out[name] = 1;
        else if (text[at] === ":") {
          at++;
          out[name] = one();
        }
      }
      at++;
      return Object.keys(out).join() === "..." ? 1 : out;
    }
    if (text[at] === "[") {
      at++;
      blank();
      const inside = text.startsWith("...", at) ? 1 : one();
      at = text.indexOf("]", at) + 1;
      return [inside];
    }
    const word = /^(?:"[^"]*"|[\w-]+)/.exec(text.slice(at))?.[0] ?? fail(`cannot read the shape ${text}`);
    at += word.length;
    return 0;
  };
  return one();
}

/** Two shapes of one node, such as an options order with and without splitting: every key of both. */
const merge = (a: any, b: any): any => (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) ? { ...a, ...b } : a);

async function flow(): Promise<void> {
  const [validatorCode, contractsCode, constantsCode, code, page, importFormat] = await Promise.all([
    read("server", VALIDATOR),
    read("server", CONTRACTS),
    read("server", "utils/constants.py"),
    read("server", EXECUTOR),
    read("docs", NODE_PAGE),
    read("server", IMPORT_FORMAT),
  ]);
  const shared = python(constantsCode);
  const contracts = python(contractsCode);
  const validator = python(validatorCode, (name) => shared(name.replace(/^SHARED_/, "")));
  const executor = python(code);
  const editor = await import(pathToFileURL(join(SOURCES.server, EDITOR)).href);

  await prove([
    { source: "docs", file: NODE_PAGE, quote: "| `scheduleType` | `once`, `daily`, `weekly`, `interval`, `manual` |" },
    { source: "docs", file: NODE_PAGE, quote: "| `intervalValue` + `intervalUnit` | number + `seconds` / `minutes` / `hours` |" },
    { source: "docs", file: NODE_PAGE, quote: "| `trigger` | `once`, `every_time` | Default `once`. |" },
    { source: "docs", file: NODE_PAGE, quote: "| `expiration` | `none`, `1h`, `4h`, `1d`, `1w` |" },
    { source: "docs", file: NODE_PAGE, quote: "| `marketHoursExchange` | exchange code, default `NSE` |" },
    { source: "docs", file: NODE_PAGE, quote: "`above`, `below`, `crosses_above`, and `crosses_below` are accepted as aliases of `greater_than`, `less_than`, `crossing_up`, and `crossing_down`." },
    { source: "docs", file: NODE_PAGE, quote: "`days` appears in older exports and is read by nothing here" },
    { source: "docs", file: NODE_PAGE, quote: "`delayMs` appears in older exports and is read by nothing here" },
    { source: "docs", file: NODE_PAGE, quote: "`intervalMinutes` appears in older exports and is read by nothing" },
    { source: "docs", file: NODE_PAGE, quote: "The `enabled` field exists in older exports and is read by nothing" },
    { source: "docs", file: NODE_PAGE, quote: "`waitForCompletion` appears in older exports" },
    { source: "docs", file: NODE_PAGE, quote: "`disclosedQuantity` appears in the frontend node type definition but the executor never sends it" },
    { source: "docs", file: NODE_PAGE, quote: "`level` (`info`, `warn`, `error`)" },
    { source: "docs", file: NODE_PAGE, quote: "**`source` selects where the history comes from**: `api` (the broker, the default) or `db`" },
    { source: "server", file: EXECUTOR, quote: '{">", "gt", "<", "lt", "==", "eq", "!=", "neq", ">=", "gte", "<=", "lte"}' },
    { source: "server", file: EXECUTOR, quote: "is not one of >=, <=, >, <, ==" },
    { source: "server", file: EXECUTOR, quote: 'elif strategy_type == "bear_put_spread":' },
    { source: "server", file: EXECUTOR, quote: 'mode_map = {"ltp": "LTP", "quote": "Quote", "depth": "Depth"}' },
    { source: "server", file: EXECUTOR, quote: 'raise ValueError(f"{key} must be {qualifier}, got {number}") return int(number)' },
    { source: "server", file: EXECUTOR, quote: 'quantity = int(number(quantity_value, "quantity"))' },
    { source: "server", file: EXECUTOR, quote: "int(float(quantity_text))" },
    { source: "server", file: EXECUTOR, quote: 'quantity = int(result.get("quantity", 0) or 0)' },
    { source: "server", file: EXECUTOR, quote: 'DEFAULT_OPTION_EXCHANGES = ("NSE_INDEX", "NFO")' },
    { source: "server", file: EXECUTOR, quote: '"strategy", default="custom", aliases=("strategyType",)' },
    { source: "server", file: VALIDATOR, quote: 'strategy = data.get("strategy", "straddle")' },
    { source: "server", file: EXECUTOR, quote: "if isinstance(declared, int) and declared > len(incoming_edges):" },
    { source: "server", file: EXECUTOR, quote: 'default="OFFSET"' },
    { source: "docs", file: NODE_PAGE, quote: '`{status, message, data: ["04-AUG-26", ...]}`, nearest first' },
    { source: "server", file: CONTRACTS, quote: 'EXPIRY_DATE_PATTERN = re.compile(r"\\d{2}[A-Z]{3}\\d{2}")' },
    { source: "server", file: EXECUTOR, quote: "needs a resolved expiryDate in DDMMMYY format before it can run." },
    { source: "server", file: EXECUTOR, quote: "result = json.loads(var_value)" },
    { source: "docs", file: OPTION_CHAIN_PAGE, quote: '"label": "ITM2", "ltp": 490, "bid": 490, "ask": 491,' },
    { source: "docs", file: OPTION_CHAIN_PAGE, quote: "Number of strikes above and below ATM" },
    // Together these make a flag usable: str(True) is no number, but "get" keeps the raw value and "add" makes it one.
    { source: "server", file: EXECUTOR, quote: 'text = self.context.interpolate(str(raw if raw is not None else "")).strip()' },
    { source: "server", file: EXECUTOR, quote: "current = float(self.context.get_variable(var_name, 0))" },
    { source: "server", file: EXECUTOR, quote: 'output_var = node_data.get("outputVariable") if output_var and output_var.strip():' },
    { source: "server", file: EXECUTOR, quote: 'self.store_output(node_data, {"ltp": ltp, "condition_met": True})' },
    { source: "server", file: PRICE_MONITOR, quote: "self._poll_interval = 5  # seconds" },
    { source: "server", file: PRICE_MONITOR, quote: "pct_change = ((current_price - last_price) / last_price) * 100" },
    { source: "server", file: PRICE_MONITOR, quote: "return abs(current_price - target) <= tolerance" },
    { source: "server", file: PRICE_MONITOR, quote: "tolerance = current_price * 0.001" },
    { source: "server", file: PRICE_MONITOR, quote: 'elif condition in ["entering_channel", "inside_channel"]:' },
    { source: "server", file: PRICE_MONITOR, quote: 'elif condition in ["exiting_channel", "outside_channel"]:' },
    { source: "server", file: SCHEDULER, quote: "return start_minutes <= minutes <= end_minutes" },
    // Numbers are read as billionths of a second, so all bars fall on one day of 1970, and a VWAP by session never starts again.
    { source: "server", file: INDICATORS, quote: 'df = df.set_index(pd.to_datetime(df["timestamp"]))' },
    { source: "server", file: INDICATORS, quote: "return this as **epoch seconds**" },
    { source: "docs", file: NODE_PAGE, quote: "an absent key is read as off" },
    { source: "docs", file: NODE_PAGE, quote: "schedules at the default of one minute" },
    { source: "docs", file: NODE_PAGE, quote: "**A specific stream type with no symbol is refused.**" },
    { source: "docs", file: NODE_PAGE, quote: "An operand that is blank, unresolved, or not a number errors and takes neither branch" },
  ]);

  const types: string[] = validator("VALID_NODE_TYPES");
  const triggers: string[] = validator("TRIGGER_NODE_TYPES");
  const branching: string[] = validator("BRANCHING_NODE_TYPES");
  const required: Record<string, string[]> = validator("REQUIRED_NODE_FIELDS");
  const gates: string[] = executor("GATE_NODE_TYPES");
  const conditions: Record<string, string[]> = validator("CONDITIONAL_REQUIRED_FIELDS").priceAlert.condition;
  const enums: Record<string, string[]> = { ...validator("ENUM_FIELDS"), optionType: validator("VALID_OPTION_TYPES") };
  const statuses: string[] = contracts("VALID_STATUSES");
  if (editor.DEFAULT_NODE_DATA.history.interval !== "5m") fail("the history node has another interval at the start: correct its texts");
  if (types.length < 60 || enums.exchange!.length < 10 || Object.keys(conditions).length < 13) fail("the Flow validator changed shape");
  for (const field of validator("TRIGGER_CONFIG_FIELDS") as string[]) {
    if (field !== "intervalMinutes" && !Object.values(TRIGGER_FIELDS).some((known) => known.includes(field))) fail(`new trigger field ${field}`);
  }
  // CANCEL ALL reaches the broker too; the executor leaves it out of its list because it has no field to check.
  const orders = new Set<string>([...executor("ORDER_NODE_TYPES"), "cancelAllOrders"]);
  const titles = new Map<string, any>(Object.values<any[]>(editor.NODE_DEFINITIONS).flat().map((one) => [one.type, one]));

  // --- what the executor reads
  const bodies = new Map(code.split(/^(?= {4}def \w+\()/m).map((part) => [/^ {4}def (\w+)\(/.exec(part)?.[1] ?? "", part]));
  const methods = new Map([...code.matchAll(/node_type == "([a-zA-Z]+)":\s*\n\s*result = executor\.(\w+)\(/g)].map((match) => [match[1]!, match[2]!]));
  const gateKeys = keysIn(/elif node_type in GATE_NODE_TYPES:([\s\S]*?)\n {4}else:/.exec(code)?.[1] ?? fail("no gate block in the executor"));
  const reads = (type: string): { keys: Set<string>; defaults: Record<string, unknown>; stores: boolean } => {
    if (triggers.includes(type)) return { keys: new Set(TRIGGER_FIELDS[type]), defaults: TRIGGER_DEFAULTS[type] ?? {}, stores: type === "priceAlert" };
    if (gates.includes(type)) return { keys: gateKeys, defaults: {}, stores: false };
    if (type === "group") return { keys: new Set(["color"]), defaults: {}, stores: false };
    const body = bodies.get(methods.get(type) ?? fail(`the executor does not run the node type ${type}`)) ?? fail(`no method for ${type}`);
    const helpers = [...new Set(all(body, "self\\.(\\w+)\\((?:[^()]*,)?\\s*node_data\\b"))].map((name) => bodies.get(name) ?? "");
    const keys = new Set([body, ...helpers].flatMap((part) => [...keysIn(part)]));
    if (type === "margin") for (const key of ["positionsJson", "positions"]) keys.add(key);
    return { keys, defaults: Object.assign({}, ...[...helpers, body].map(defaultsIn)), stores: keys.has("outputVariable") };
  };

  const multi = /def execute_options_multi_order\([\s\S]*?\n {4}def /.exec(code)?.[0] ?? fail("no options multi order in the executor");
  const legKeys = [
    ...new Set([
      ...all(multi, `\\bleg_values\\.(?:text|enum|integer|number|value)\\(\\s*${KEY}`),
      ...all(multi, `_optional_leg_text\\(\\s*leg_values,\\s*${KEY}`),
      ...all(multi, "\\bleg_values\\.\\w+\\([^)]*?aliases=\\(([^)]*)\\)").flatMap((names) => all(names, KEY)),
    ]),
  ];
  const builtins = all(/def _get_builtin_variable\([\s\S]*?\n {8}return builtins/.exec(code)?.[0] ?? fail("no built-in variables"), `\\n\\s*${KEY}:`);
  if (legKeys.length < 12 || builtins.length < 12) fail("the executor changed shape");

  // --- the docs
  const groups = new Map<string, string>();
  for (const [, group, , names] of page.matchAll(/^\| ([A-Z][^|*]+) \| (\d+) \| (`[^|]+) \|$/gm)) for (const name of all(names!, "`(\\w+)`")) groups.set(name, group!);
  for (const type of ["slackAlert", "discordAlert"]) groups.set(type, "Utilities");
  const base = docsUrl(NODE_PAGE)!;
  const link = (target: string) => {
    if (/^https?:/.test(target)) return target;
    const [file, part] = target.split("#");
    const address = file ? docsUrl(`flow-editor/${file}`) : base;
    return address && (part ? `${address}#${part}` : address);
  };
  const guide = (type: string): { text: string; url: string } => {
    const heading =
      new RegExp(`^### (?:\`\\w+\` / )*\`${type}\`(?:$|:| /).*$`, "m").exec(page)?.[0].slice(4) ?? (type.startsWith("subscribe") ? "Streaming" : null);
    if (heading) {
      const own = section_(page, heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).split(/^#{2,3} /m)[0]!;
      const [wrong, right] = CORRECTIONS[type] ?? ["", ""];
      if (!own.replace(/\s+/g, " ").includes(wrong)) fail(`the docs of ${type} changed; check the correction`);
      const text = wrong ? own.replace(new RegExp(wrong.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+")), () => right) : own;
      return { text: cleanMarkdown(text, link).trim().replace(/\n+---$/, ""), url: `${base}#${anchor(heading)}` };
    }
    const format = new RegExp(`^#### ${type} - .*$`, "m").exec(importFormat)?.[0].slice(5) ?? fail(`no page describes the node type ${type}`);
    const text = section_(importFormat, format).trim();
    return { text, url: `https://github.com/marketcalls/openalgo/blob/main/${IMPORT_FORMAT}#${format.toLowerCase().replace(/[^a-z0-9 -]/g, "").replaceAll(" ", "-")}` };
  };

  // --- one file for each node
  const out = new Map<string, unknown>();
  const nodes: Record<string, unknown> = {};
  const listed: any[] = [];
  const byExchange = "NRML on NFO, BFO, CDS, BCD, MCX, NCDEX and NCO; MIS on every other exchange";
  for (const type of types) {
    const known = titles.get(type) ?? fail(`the editor has no node type ${type}`);
    const group = groups.get(type) ?? fail(`the docs give no group for the node type ${type}`);
    const kind = triggers.includes(type) ? "trigger" : gates.includes(type) ? "gate" : branching.includes(type) ? "condition" : orders.has(type) ? "order" : "action";
    const { keys, defaults, stores } = reads(type);
    const must = [...(required[type] ?? []), ...(type === "syntheticFuture" ? ["expiryDate"] : [])];
    for (const field of must) if (!keys.has(field)) fail(`${type} needs ${field}, but nothing seems to read it`);
    const { text, url } = guide(type);

    const editorDefaults: Record<string, unknown> = editor.DEFAULT_NODE_DATA[type] ?? {};
    const own = VALUES[type] ?? {};
    const fields = [...must, ...[...keys].filter((key) => !must.includes(key)).sort()].map((field) => {
      const special = own[field];
      const values =
        type === "priceAlert" && field === "condition" ? Object.keys(conditions)
        : type === "orderUpdateTrigger" && field === "status" ? statuses
        : type === "priceCondition" && field === "field" ? executor("PRICE_CONDITION_FIELDS")
        : type === "priceCondition" && field === "operator" ? OPERATORS
        : type === "httpRequest" && field === "method" ? validator("HTTP_METHODS")
        : field === "expiryType" ? [...contracts("VALID_EXPIRY_TYPES"), "or a date such as 28OCT25"]
        : field === "offset" || field === "strangleWidth" ? ["ATM", "ITM1 to ITM50", "OTM1 to OTM50"]
        : special ? special.values
        : enums[field];
      const missing = field === "product" && kind !== "trigger" && !type.startsWith("options") && type !== "modifyOrder" ? byExchange : defaults[field];
      return {
        field,
        required: must.includes(field),
        ...(values ? { values } : {}),
        ...(editorDefaults[field] !== undefined && editorDefaults[field] !== "" ? { editor_default: editorDefaults[field] } : {}),
        ...(missing !== undefined && !must.includes(field) ? { when_missing: missing } : {}),
      };
    });

    const shapes = [...text.matchAll(/`(\{status[^`]*\})`/g)].map((match) => match[1]!);
    const streamRow = new RegExp(`^\\| \`${type}\` \\| \`(\\{status[^\`]*\\})\``, "m").exec(text)?.[1];
    const results = !stores ? [] : type === "priceAlert" ? ["{ltp, condition_met}"] : streamRow ? [streamRow] : shapes;
    out.set(`nodes/${type.toLowerCase()}.json`, {
      type,
      title: known.label,
      what_it_does: known.description,
      group,
      kind,
      sends_orders: orders.has(type),
      fields,
      needed_when: [
        ...(type === "priceAlert" ? Object.entries(conditions).filter(([, fields]) => fields.length).map(([name, fields]) => `${fields.join(" and ")}, when condition is ${name}`) : []),
        ...(NEEDED_WHEN[type] ?? []),
      ],
      ...(type === "optionsMultiOrder" ? { leg_fields: legKeys } : {}),
      ...(type === "indicator" ? { indicator_names: editor.INDICATOR_CATALOG.map((one: any) => one.value) } : {}),
      ignored_fields: Object.entries(IGNORED[type] ?? {}).map(([field, instead]) => ({ field, instead })),
      stores_result: type === "variable" ? "under variableName" : stores ? "under outputVariable" : "no",
      result: results,
      branches: !branching.includes(type) ? [] : ["timeCondition", "notGate"].includes(type) ? ["yes", "no"] : ["true", "false"],
      notes: NOTES[type] ?? [],
      guide: text,
      url,
    });
    listed.push({ type, title: known.label, what_it_does: known.description, group, kind, required: must, sends_orders: orders.has(type) });
    nodes[type] = {
      kind,
      required: required[type] ?? [],
      fields: [...keys],
      ...(stores ? { result: results.length ? results.map(shape).reduce(merge) : 1 } : {}),
      ...(VALUES[type] ? { values: Object.fromEntries(Object.entries(own).map(([field, one]) => [field, [...one.values, ...(one.also ?? [])]])) } : {}),
      ...(IGNORED[type] ? { ignored: IGNORED[type] } : {}),
    };
  }

  const indicators = Object.fromEntries(
    editor.INDICATOR_CATALOG.map(({ value }: any) => [value, { lines: LINES[value] ?? 1, params: editor.INDICATOR_PARAMS[value].map((one: any) => one.name) }]),
  );
  for (const name of Object.keys(LINES)) if (!indicators[name]) fail(`${name} is no longer an indicator of the Flow editor`);

  out.set("contract.json", {
    types: nodes,
    triggers,
    branching,
    gates,
    orders: [...orders],
    decorative: validator("DECORATIVE_NODE_TYPES"),
    conditions,
    condition_aliases: CONDITION_ALIASES,
    enums,
    priced: validator("PRICED_ORDER_NODE_TYPES"),
    positive: validator("POSITIVE_NUMBER_FIELDS"),
    statuses,
    http_methods: validator("HTTP_METHODS"),
    http_timeout: [validator("HTTP_TIMEOUT_MIN_MS"), validator("HTTP_TIMEOUT_MAX_MS")],
    expiry_types: contracts("VALID_EXPIRY_TYPES"),
    leg_fields: legKeys,
    price_fields: executor("PRICE_CONDITION_FIELDS"),
    operators: [...OPERATORS, ...WORD_OPERATORS],
    builtins,
    indicators,
    intervals: shared("SUPPORTED_INTERVALS"),
    limits: {
      nodes: validator("MAX_NODES"),
      edges: validator("MAX_EDGES"),
      depth: executor("MAX_NODE_DEPTH"),
      visits: executor("MAX_NODE_VISITS"),
      delay: executor("DELAY_MAX_SECONDS"),
      wait: executor("WAIT_UNTIL_MAX_SECONDS"),
    },
  });
  const start = await recipes();
  for (const one of start) out.set(`recipes/${one.recipe}.json`, one);
  const order = [...new Set([...groups.values()])];
  out.set("index.json", {
    groups: order.map((group) => ({ group, nodes: listed.filter((one) => one.group === group).map(({ group: _, ...one }) => one) })),
    recipes: start.map(({ recipe, title }) => ({ recipe, title })),
    rules: RULES,
    example: EXAMPLE,
    url: docsUrl("flow-editor/README.md"),
    format_url: docsUrl("flow-editor/json-format.md"),
  });
  await writeFolder("flow", out);
  console.log(`flow: ${types.length} node types, ${orders.size} of them send, change or cancel orders, ${start.length} recipes`);
}

await commandLine();
await flow();
