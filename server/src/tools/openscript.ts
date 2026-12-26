import type { AstNode, CompiledProgram, Diagnostic, Script } from "openalgo-script";
import { z } from "zod";
import { findSecrets, redact, SECRET_ADVICE } from "../flow/secrets.ts";
import { answer, READ_ONLY } from "../result.ts";
import type { Register } from "./index.ts";

const MAX_SOURCE = 60_000;
/** The compiler looks for the nearest name at every unknown one, so a text full of them would take seconds. */
const MAX_ERRORS = 60;
/**
 * The compiler writes a function out once for every way that leads to a call of it, so a few lines can fill the memory.
 * This counts the parts of the script with all these copies; the largest script of the library has 17,000.
 */
const MAX_WRITTEN = 60_000;
const SHOW_ERRORS = 15;
const SHOW_WARNINGS = 10;

const DOCS = "https://openalgo.in/script";
/** The page of the website for each group of codes. Every code is a heading on it. */
const ERROR_PAGES: Record<string, string> = {
  OS1: "syntax", OS2: "names-and-types", OS3: "arguments", OS4: "runtime", OS5: "limits",
  OS6: "data", OS7: "orders", OS8: "warnings", OS9: "import",
};

const NOT_RUN =
  "This is only what the compiler says: names, types and calls are right or wrong. No bar was run, so it says nothing about whether the values or signals are what you meant, or whether a strategy earns money.";
const NEXT_STUDY = "Paste it into the script editor on the /trading page of your OpenAlgo, add it to a chart and compare its values with a chart you trust.";
const NEXT_STRATEGY =
  "Backtest it on the /trading page and read the list of trades, not only the curve. Connecting it to orders is your own step: try it first in Analyzer mode, OpenAlgo's sandbox.";

const finding = z.object({
  code: z.string(),
  line: z.number(),
  column: z.number(),
  message: z.string(),
  fix: z.string(),
  source_line: z.string(),
  docs: z.string(),
});
type Finding = z.infer<typeof finding>;

const runnerNote = z.object({
  what: z.string(),
  line: z.number().nullable(),
  effect: z.enum(["will not start", "may not start", "ignored", "orders refused", "backtest is wrong"]),
  note: z.string(),
  instead: z.string(),
});
type RunnerNote = z.infer<typeof runnerNote>;

const ANSWER = z.object({
  ok: z.boolean(),
  checked: z.boolean(),
  kind: z.enum(["study", "strategy"]).nullable(),
  title: z.string().nullable(),
  message: z.string(),
  error_count: z.number(),
  errors: z.array(finding),
  warning_count: z.number(),
  warnings: z.array(finding),
  running_it: z.array(runnerNote),
  secret_found: z.string().optional(),
  compiler: z.string(),
  next: z.string(),
  docs: z.string(),
});

export const register: Register = (server) => {
  server.registerTool(
    "check_openscript",
    {
      title: "Check an OpenScript",
      description:
        "Use this when you have OpenScript code (.oscript, starts with \"version 1\") and want to know if it compiles, before you give it to the user. It compiles the text with OpenAlgo's own compiler and returns every error and warning with line, message and fix, and for a strategy what OpenAlgo's server will not run although it compiles. It does not run a bar, backtest, install or save anything.",
      inputSchema: {
        source: z.string().describe("The whole OpenScript text, at most 60,000 characters. Leave out keys and passwords."),
      },
      outputSchema: ANSWER.shape,
      annotations: READ_ONLY,
    },
    async ({ source }) => answer(await check(source)),
  );
};

async function check(source: string) {
  const result: z.infer<typeof ANSWER> = {
    ok: false,
    checked: true,
    kind: null,
    title: null,
    message: "",
    error_count: 0,
    errors: [],
    warning_count: 0,
    warnings: [],
    running_it: [],
    compiler: "openalgo-script",
    next: "Fix the first error and check again: one mistake often causes several messages.",
    docs: `${DOCS}/getting-started/language-basics`,
  };
  const refused = (message: string) => ({ ...result, checked: false, message });
  if (!source.trim()) return refused("The script is empty. An OpenScript file starts with \"version 1\" and then study(...) or strategy(...).");
  if (source.length > MAX_SOURCE) {
    return refused(`The script has ${source.length} characters. This check takes at most ${MAX_SOURCE}. The editor on the /trading page of OpenAlgo compiles longer ones.`);
  }
  if (findSecrets(source).length) result.secret_found = `The script holds something that looks like a key or a password. ${SECRET_ADVICE}`;

  // Loaded here, because it is large and most requests do not need it.
  const compiler = await import("openalgo-script");
  result.compiler = `openalgo-script ${compiler.VERSION}`;
  const stop = new Error("enough errors");
  class Bag extends compiler.DiagnosticBag {
    #errors = 0;
    override report(...report: Parameters<InstanceType<typeof compiler.DiagnosticBag>["report"]>): void {
      super.report(...report);
      if (compiler.entryFor(report[0]).severity === "error" && ++this.#errors >= MAX_ERRORS) throw stop;
    }
  }
  const text = compiler.normaliseSource(source);
  const bag = new Bag();
  let tree: Script | undefined;
  let program: CompiledProgram | undefined;
  let stopped = false;
  try {
    const file = compiler.sourceFile("script.oscript", text);
    tree = compiler.parse(file, bag);
    if (writtenOut(tree) > MAX_WRITTEN) {
      return refused("The functions of this script call each other so often that it becomes too large to check here. Put a value that you need several times into a name, so that each function is called once, and check again.");
    }
    program = compiler.emit(file, compiler.check(file, tree, bag), bag).program;
  } catch (error) {
    if (error instanceof RangeError) {
      return refused("One expression in this script is so long or so deeply nested that it cannot be checked here. Split it into several named steps and check again.");
    }
    if (error !== stop) throw error;
    stopped = true;
  }

  const lines = text.split("\n");
  const said = bag.ordered();
  // OS6018 beside another error only says once more that the program is not whole, and its fix leads away from the cause.
  const all = said.filter((one) => one.severity === "error");
  const errors = all.some((one) => one.code !== "OS6018") ? all.filter((one) => one.code !== "OS6018") : all;
  const warnings = said.filter((one) => one.severity !== "error");
  result.error_count = errors.length;
  result.warning_count = warnings.length;
  result.errors = errors.slice(0, SHOW_ERRORS).map((one) => describe(one, lines));
  result.warnings = warnings.slice(0, SHOW_WARNINGS).map((one) => describe(one, lines));
  if (errors.length || !program || !tree) {
    const more = stopped ? "The check stopped there; there may be more. " : errors.length > SHOW_ERRORS ? `The first ${SHOW_ERRORS} are listed. ` : "";
    result.message = `It does not compile: ${count(errors.length, "error")}. ${more}`.trim();
    const other = OTHER_LANGUAGES.find(({ sign }) => sign.test(text));
    if (other && /^version 1\b/m.test(text)) {
      result.message += ` Some lines are written as in ${other.name}.`;
      result.next = `${other.habits} Then check again.`;
    } else if (other) {
      result.message += ` This is ${other.name}, not OpenScript, so the fixes below do not lead to a working script.`;
      result.next = `Write it anew in OpenScript, line by line, starting with "version 1" and study(...) or strategy(...). ${other.habits} Then check again.`;
    }
    return result;
  }

  result.ok = true;
  result.kind = program.meta.kind as "study" | "strategy";
  result.title = redact(String(program.meta.title ?? "")).slice(0, 200);
  const warned = warnings.length ? ` It has ${count(warnings.length, "warning")}: the script runs, but tell the user about them.` : "";
  result.message = `It compiles as a ${result.kind}.${warned} ${NOT_RUN}`;
  result.running_it = [...silentTraps(tree), ...(result.kind === "strategy" ? serverRun(program, tree) : [])];
  result.next = result.kind === "strategy" ? NEXT_STRATEGY : NEXT_STUDY;
  result.docs = result.kind === "strategy" ? `${DOCS}/strategies/sandbox-and-live` : `${DOCS}/getting-started/quickstart`;
  return result;
}

/** Looked at only when a script does not compile. */
const OTHER_LANGUAGES = [
  {
    name: "Pine Script",
    sign: /^[ \t]*\/\/ ?@version *=|^[^/"'\n]*(?:\bta\.\w|\bstrategy\.(?:entry|exit|close)\b|\binput\.(?:int|float|bool|string|source)\b|\bindicator\s*\(|:=)/m,
    habits: "Assign with = everywhere (there is no :=) and call names without a prefix, such as sma(close, 20) for ta.sma(close, 20). The page https://openalgo.in/script/writing/importing-a-script has a table of the names.",
  },
  {
    name: "AmiBroker AFL",
    sign: /\b_SECTION_BEGIN\b|\b_N\s*\(|\bSetBarsRequired\b|^[ \t]*(?:Buy|Sell|Short|Cover)\s*=.*;/m,
    habits: "Leave out the semicolons and use the names of OpenScript, which are in lower case, such as ema(close, 10) for EMA(C, 10).",
  },
];

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function describe(one: Diagnostic, lines: string[]): Finding {
  const { line, column } = one.span;
  const from = Math.max(0, column - 100);
  return {
    code: one.code,
    line,
    column,
    message: redact(one.message).slice(0, 400),
    fix: redact(one.fix ?? "").slice(0, 400),
    source_line: redact(lines[line - 1] ?? "").slice(from, from + 200).trimEnd(),
    docs: `${DOCS}/errors/${ERROR_PAGES[one.code.slice(0, 3)] ?? "overview"}#${one.code.toLowerCase()}`,
  };
}

/** The written name of a reference: `exit`, `order.bracket`, `session.isIn`. */
function written(node: AstNode): string {
  if (node.kind === "nameReference") return node.name;
  if (node.kind === "member" && node.object.kind === "nameReference") return `${node.object.name}.${node.member.text}`;
  return "";
}

/** How many parts the script has once the compiler has written every function out for each way that leads to it. */
function writtenOut(tree: Script): number {
  const functions = new Map(tree.items.flatMap((one) => (one.kind === "functionDeclaration" ? [[one.name.text, one] as const] : [])));
  const known = new Map<string, number>();
  const size = (parts: AstNode[]): number => {
    let sum = 0;
    for (const part of parts) {
      for (const node of nodesOf(part)) {
        sum++;
        if (node.kind === "call" && node.callee.kind === "nameReference" && functions.has(node.callee.name)) sum += sizeOf(node.callee.name);
      }
    }
    return sum;
  };
  const sizeOf = (name: string): number => {
    if (!known.has(name)) {
      // A function that calls itself is an error of the script, which the compiler reports.
      known.set(name, 0);
      known.set(name, size([functions.get(name)!]));
    }
    return known.get(name)!;
  };
  return size(tree.items.filter((one) => one.kind !== "functionDeclaration"));
}

/** The first line where each name stands. A call is `close()`, because `close` alone is also the price. */
function firstLines(compiled: Script): Map<string, number> {
  const lines = new Map<string, number>();
  for (const node of nodesOf(compiled)) {
    const name = node.kind === "call" ? `${written(node.callee)}()` : written(node);
    if (!lines.has(name)) lines.set(name, node.span.line);
  }
  return lines;
}

/** The first line with a close() or order.reverse() that leaves its size to the engine. */
function unsizedExit(compiled: Script): number | null {
  for (const node of nodesOf(compiled)) {
    if (node.kind !== "call") continue;
    const place = { close: 1, "order.reverse": 0 }[written(node.callee)];
    if (place === undefined) continue;
    const unlabelled = node.args.filter((one) => !one.label).length;
    if (unlabelled <= place && !node.args.some((one) => one.label?.text === "qty")) return node.span.line;
  }
  return null;
}

/** The first size written as a number that is not whole, in the declaration or in an order. */
function partOfAUnit(compiled: Script, declared: unknown, declaration: number | null): { size: number; line: number | null } | null {
  if (typeof declared === "number" && !Number.isInteger(declared)) return { size: declared, line: declaration };
  for (const node of nodesOf(compiled)) {
    if (node.kind !== "call" || !/^(?:buy|sell|close|order\.\w+)$/.test(written(node.callee))) continue;
    const size = node.args.find((one) => one.label?.text === "qty")?.value;
    if (size?.kind === "numberLiteral" && !Number.isInteger(size.value)) return { size: size.value, line: node.span.line };
  }
  return null;
}

/** Every node, without recursion: a deep script must not end the check here. */
function* nodesOf(root: AstNode): Generator<AstNode> {
  const waiting: unknown[] = [root];
  while (waiting.length) {
    const value = waiting.pop();
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) waiting.push(value[i]);
    } else if (value && typeof value === "object") {
      if ("kind" in value && "span" in value) yield value as AstNode;
      const parts = Object.values(value);
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i] && typeof parts[i] === "object") waiting.push(parts[i]);
    }
  }
}

const WINDOW = /^(?:[01]\d|2[0-3])[0-5]\d-(?:(?:[01]\d|2[0-3])[0-5]\d|2400)(?::[1-7]{1,7})?$/;

/** What compiles without a word and then never does anything. */
function silentTraps(tree: Script): RunnerNote[] {
  const notes: RunnerNote[] = [];
  for (const node of nodesOf(tree)) {
    if (node.kind !== "call" || written(node.callee) !== "session.isIn") continue;
    const first = node.args[0]?.value;
    if (first?.kind === "stringLiteral" && !WINDOW.test(first.value) && notes.length < 5) {
      notes.push({
        what: "session.isIn with a window that is not written right",
        line: node.span.line,
        effect: "ignored",
        note: "The compiler does not check the window. A wrong one is never true, so whatever waits for it never happens and nothing says why.",
        instead: "Write four digits, a dash and four digits, such as \"0915-1515\". Days may follow, such as \"0915-1515:12345\".",
      });
    }
  }
  return notes;
}

/** What a strategy may hold that compiles, and that OpenAlgo's strategy runner on the server refuses or ignores. */
function serverRun(program: CompiledProgram, tree: Script): RunnerNote[] {
  const lines = firstLines(tree);
  const lineOf = (...names: string[]) => {
    const known = names.map((name) => lines.get(name)).filter((line) => line !== undefined);
    return known.length ? Math.min(...known) : null;
  };
  const called = new Set(program.lib.functions.map((one) => one.name));
  const needs = new Set<string>(program.requires);
  const declared = program.meta.strategy as Record<string, unknown> | undefined;
  const declaration = tree.items.find((one) => one.kind === "scriptDeclaration")?.span.line ?? null;
  const notes: RunnerNote[] = [];
  const say = (effect: RunnerNote["effect"], what: string, line: number | null, note: string, instead: string) =>
    notes.push({ what, line, effect, note, instead });

  const attached = ["exit", "order.bracket"].filter((name) => called.has(name));
  if (attached.length) {
    const names = attached.join(" and ");
    const attachedAt = lineOf(...attached.map((name) => `${name}()`));
    say("will not start", names, attachedAt, "OpenAlgo's strategy runner cannot send a stop and a target as one order, so it refuses the script before the first order.", "Test the stop and the target on each bar and call close() yourself.");
    say("backtest is wrong", names, attachedAt, "The backtest does not fill the stop or the target that this sets: the position stays open past them, so the result is not that of the strategy you mean.", "Compare close with your own stop and target price on each bar and call close().");
  }
  if (called.has("session.isLastBar")) {
    say("will not start", "session.isLastBar", lineOf("session.isLastBar"), "OpenAlgo's strategy runner does not know the last bar of a session and refuses the script.", "Leave on the clock with session.isIn and a window that ends before the last bar begins, so that the exit still fills today. For NSE: if not session.isIn(\"0915-1510\", \"Asia/Kolkata\") on bars up to 10 minutes; end at 1500 on 15m, 1445 on 30m and 1415 on 1h.");
  }
  if (called.has("session.isFirstBar")) {
    say("may not start", "session.isFirstBar", lineOf("session.isFirstBar"), "It is refused on an exchange for which OpenAlgo's market calendar holds no session.", "Use a session.isIn window if the start is refused.");
  }
  if (needs.has("req.symbol")) {
    say("will not start", "req.symbol", lineOf("req.symbol()"), "OpenAlgo's strategy runner serves only the instrument it is deployed on (code OS6006 in its log).", "Keep the read for charts and backtests, or work from the deployed instrument alone.");
  }
  if (needs.has("objects") || needs.has("tables")) {
    const names = [...lines.keys()].filter((name) => /^(?:draw\.\w+|table)\(\)$/.test(name));
    say("will not start", names.join(", ") || "drawings and tables", lineOf(...names), "OpenAlgo's strategy runner does not serve drawings or tables (code OS6006 in its log). plot, fill and signal are fine.", "Take them out of the strategy, or keep a study of its own for the drawing.");
  }

  const sizing = declared?.qtyType;
  if (typeof sizing === "string" && sizing !== "units" && sizing !== "lots") {
    say("will not start", `qtyType = "${sizing}"`, declaration, "Neither the backtest nor the strategy runner can turn money or a share of the capital into a quantity.", "Declare the size in units and work it out in the script, for example floor(risk / stopDistance).");
  }
  const unsized = sizing === "lots" ? unsizedExit(tree) : null;
  if (unsized) {
    say("backtest is wrong", "close() or order.reverse() without a size, with qtyType = \"lots\"", unsized, "The backtest multiplies the size by the lot size a second time, so it sells far more than the position holds and opens the other side.", "Count in units with chart.lotSize, or give close a size in lots, such as close(qty = 2).");
  }
  const part = sizing === "units" ? partOfAUnit(tree, declared?.qty, declaration) : null;
  if (part) {
    say("orders refused", `qty = ${part.size}`, part.line, "OpenAlgo's strategy runner sends whole numbers only, so an order for a part of a unit is refused. This matters for crypto, where a part of a coin is a normal size.", "Use a whole number of units or contracts if it is to run on the server. The backtest accepts the part.");
  }
  if (declared?.product === "overnight") {
    say("may not start", "product = \"overnight\"", declaration, "OpenAlgo has two overnight products and does not choose for you.", "Choose CNC (shares) or NRML (futures and options) in the deployment.");
  }
  if (declared?.closeOnSessionEnd === true) {
    say("ignored", "closeOnSessionEnd = true", declaration, "It is accepted, but neither the backtest nor the strategy runner acts on it: the position is carried over.", "Close on the clock with a session.isIn window.");
  }

  const reads = new Set<string>();
  for (const request of program.requests) {
    const at = request.timeframe as unknown;
    if (request.read !== "timeframe") continue;
    if (typeof at !== "string") reads.add("a timeframe from an input");
    else if (/^\d+[mh]?$/.test(at)) reads.add(/\d$/.test(at) ? `${at} minutes` : at);
  }
  if (reads.size) {
    say("may not start", `req.timeframe: ${[...reads].slice(0, 6).join(", ")}`, lineOf("req.timeframe()"), "Within the day, the strategy runner reads only whole multiples of the interval that you deploy on. Others are refused with OS6015 or OS6002, although a chart and a backtest draw them.", "Deploy on an interval that divides every timeframe the script reads, for example 5 minutes for a 15 minute read.");
  }
  return notes;
}
