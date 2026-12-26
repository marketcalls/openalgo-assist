/**
 * Writes `data/sdk/`, `data/examples/`, `data/indicators/` and `data/releases/`.
 *
 * Python facts come from the installed `openalgo` library, which is asked offline: names, signatures, defaults and one
 * call of every indicator with made-up bars. The docs add the words, the examples and the page.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { check, DiagnosticBag, emit, parse, sourceFile } from "openalgo-script";
import { orderBody, sendsOrders } from "../src/orders.ts";
import { nearest, simple } from "../src/result.ts";
import { TOPICS, wordList, words, type ExampleCode, type ExampleEntry, type ExampleIndex, type ExampleList } from "../src/tools/examples.ts";
import type { BuiltinStudy, IndicatorIndex, LibraryStudy, PythonIndicator } from "../src/tools/indicators.ts";
import type { Release, ReleaseIndex, ReleaseRow } from "../src/tools/releases.ts";
import type { SdkEntry, SdkIndex, SdkLanguage, SdkList } from "../src/tools/sdk.ts";
import { markCorrections, takeNotes, wrongExample } from "./corrections.ts";
import { cleanMarkdown, docsUrl, htmlToMarkdown, list, PROJECT, read, SOURCES, writeFolder } from "./lib.ts";

const PYTHON = join(PROJECT, ".venv-test", "bin", "python");
const DOCS = "trading-platform";

/* ---- The date of a source ---- */

function committed(folder: string): string {
  const run = spawnSync("git", ["-C", folder, "log", "-1", "--format=%cs"], { encoding: "utf8" });
  const date = run.stdout.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`no date for ${folder}: ${run.stderr}`);
  return date;
}

/* ---- Markdown pages as sections with code ---- */

interface Block {
  language: string;
  code: string;
  /** The paragraph above the code. */
  before: string;
}

interface Section {
  /** The titles above it and its own, from the page title down. */
  trail: string[];
  title: string;
  anchor: string;
  /** The words of the section without its code. */
  text: string;
  blocks: Block[];
}

const PLAIN = /^(json|text|output|http|env|toml|markdown|csv|sql|ini|yaml|)$/;

/** A page address for a relative link of a docs file. */
const docsLink = (file: string) => (target: string) => {
  const [path, anchor] = target.split("#");
  const page = docsUrl(path ? posix.normalize(posix.join(posix.dirname(file), path)) : file);
  return page && anchor ? `${page}#${anchor}` : page;
};

function sectionsOf(markdown: string, link?: (target: string) => string | null): Section[] {
  const marked = markdown
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/<!--\s*output\s*-->\s*\n([ \t]*)```\w*/g, "\n$1```output")
    .replace(/<!--[\s\S]*?-->/g, "");
  const sections: Section[] = [];
  const above: string[] = [];
  const anchors = new Map<string, number>();
  let section: Section = { trail: [], title: "", anchor: "", text: "", blocks: [] };
  let block: Block | null = null;
  let indent = 0;
  const open = (title: string, depth: number) => {
    const plain = title.replace(/[`*]/g, "").replace(/\s*\{#[^}]*\}\s*$/, "").trim();
    const base = plain.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-");
    const seen = anchors.get(base) ?? 0;
    anchors.set(base, seen + 1);
    above.length = depth - 1;
    above[depth - 1] = plain;
    section = { trail: above.filter(Boolean), title: plain, anchor: seen ? `${base}-${seen}` : base, text: "", blocks: [] };
    sections.push(section);
  };
  for (const line of cleanMarkdown(marked, link).split("\n")) {
    const fence = /^([ \t]*)(?:[-*] |> )?```+\s*([\w#+.-]*)/.exec(line);
    if (block) {
      if (/^[ \t]*```+\s*$/.test(line)) {
        block.code = noPictures(block.code.replace(/\s+$/, ""));
        section.blocks.push(block);
        block = null;
      } else block.code += (line.slice(0, indent).trim() ? line : line.slice(indent)) + "\n";
      continue;
    }
    if (fence) {
      indent = fence[1]!.length;
      block = { language: fence[2]!.toLowerCase(), code: "", before: section.text.trim().split(/\n\s*\n/).at(-1)?.trim() ?? "" };
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) open(heading[2]!, heading[1]!.length);
    else section.text += line + "\n";
  }
  for (const s of sections) s.text = s.text.replace(/^\s*(\*\*\*|---)\s*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return sections;
}

/** The sections of a docs page. A wrong statement has the right one before it, and an example with wrong code is left out. */
async function docsSections(file: string): Promise<Section[]> {
  const sections = sectionsOf(markCorrections("docs", file, await read("docs", file)), docsLink(file));
  return sections.map((s) => {
    const { text, notes } = takeNotes(s.text);
    const broken = s.blocks.map((b) => takeNotes(b.code).notes);
    const right = [...new Set([...notes, ...broken.flat()])];
    return { ...s, text: [...right, text].join("\n\n").trim(), blocks: s.blocks.filter((_, i) => !broken[i]!.length).map((b) => ({ ...b, before: takeNotes(b.before).text })) };
  });
}

const noPictures = (text: string) => text.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}](?<![©®™])[ ]?/gu, "");

/** The first sentences of a text, at most `max` characters. */
function short(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const end = flat.slice(0, max).search(/[.!?:](?= [^.!?]*$)/);
  return end > max * 0.4 ? flat.slice(0, end + 1) : `${flat.slice(0, flat.lastIndexOf(" ", max - 3))}...`;
}

/* ---- Keys and names never reach the data ---- */

/**
 * The placeholder of a key becomes a read of the environment, as it should be in the user's code. The name of the
 * variable itself is a placeholder too, unless a function reads the variable: api(api_key="OPENALGO_API_KEY").
 */
function readKeyFromEnvironment(code: string, language: string): string {
  const placeholder = /(["'])(?:<?your[-_ ]?(?:openalgo[-_ ]?)?(?:app[-_ ]?)?api[-_ ]?key(?:[-_ ]here)?>?|YOUR_OPENALGO_API_KEY)\1|(?<!(?:env|environ|get|getenv|var|variable|setenv)\s*[([]\s*)(["'])OPENALGO_API_KEY\2/gi;
  const from: Record<string, string> = {
    python: 'os.environ["OPENALGO_API_KEY"]',
    javascript: "process.env.OPENALGO_API_KEY",
    java: 'System.getenv("OPENALGO_API_KEY")',
    csharp: 'System.Environment.GetEnvironmentVariable("OPENALGO_API_KEY")',
    r: 'Sys.getenv("OPENALGO_API_KEY")',
    matlab: 'getenv("OPENALGO_API_KEY")',
    go: 'os.Getenv("OPENALGO_API_KEY")',
    rust: '&std::env::var("OPENALGO_API_KEY").unwrap()',
    bash: '"$OPENALGO_API_KEY"',
    // An Expert Advisor cannot read the environment. Its key is an input, which the trader fills in.
    mql5: "ApiKey",
  };
  const inside = (from[language] ? code.replace(/^\s*(?:#|\/\/|%).*\bReplace\b.*\bapi[ _]?key\b.*\n/gim, "") : code)
    .replace(/<your_app_apikey>|<your-openalgo-apikey>/g, language === "bash" ? "$OPENALGO_API_KEY" : "your_api_key")
    .replace(/\b[0-9a-f]{40,64}\b/gi, "your_api_key");
  // Between single quotes the shell does not fill in a variable, so the quotes end before it and start again after it.
  if (language === "bash") return inside.replace(placeholder, () => from.bash!).replace(/'[^']*'/g, (part) => part.replaceAll("$OPENALGO_API_KEY", `'"$OPENALGO_API_KEY"'`));
  if (!from[language] || !placeholder.test(inside)) return inside;
  const changed = inside.replace(placeholder, () => from[language]!).replace(/^(import \(\n)(?![\s\S]*?"os"\n)/m, language === "go" ? '$1    "os"\n' : "$1");
  if (language === "mql5" && !/\binput\s+string\s+ApiKey\b/.test(changed)) {
    const input = 'input string ApiKey = "";   // OpenAlgo API key, entered in the Inputs tab\n';
    const last = [...changed.matchAll(/^#include.*\n+/gm)].at(-1);
    return last ? `${changed.slice(0, last.index + last[0].length)}${input}\n${changed.slice(last.index + last[0].length)}` : `${input}${changed}`;
  }
  if (language === "python" && !/^\s*import\s+(?:[\w, ]*\b)?os\b/m.test(changed)) {
    const future = /^from __future__.*\n/m.exec(changed);
    return future ? changed.replace(future[0], `${future[0]}import os\n`) : `import os\n${changed}`;
  }
  return changed;
}

/* ---- Facts from the installed Python library ---- */

interface Param { name: string; type: string; default: string | null }
interface Fact { name: string; kind: string; doc: string; call?: string | null; params?: Param[]; default?: string }
interface IndicatorFact extends Fact {
  call: string;
  params: Param[];
  missing: string[];
  error?: string;
  result?: { type: string; kind: string; length: number; empty: number }[];
  outputs: string[];
  /** The setting with which it returns all of its outputs, when the defaults give fewer. */
  setting?: string;
  ahead: Record<string, string>;
  notes: string;
}
interface Facts {
  version: string;
  client: { constructor: Fact; methods: Fact[] };
  webhook: Fact[];
  bt: Fact[];
  ta: IndicatorFact[];
  supertrend: { rising: number; falling: number };
}
interface CodeCheck { error: string | null; wrong: string[]; undefined: string[] }

function python<T>(script: string, input: unknown = null): T {
  if (!existsSync(PYTHON)) throw new Error(`${PYTHON} is missing: it needs openalgo, pandas and vectorbt`);
  // The input goes through a file: a large one through the standard input has left Python waiting for its end.
  const folder = mkdtempSync(join(tmpdir(), "openalgo-library-"));
  try {
    writeFileSync(join(folder, "input.json"), JSON.stringify(input));
    const run = spawnSync(PYTHON, ["-I", "-c", script, join(folder, "input.json")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
    if (run.status !== 0) throw new Error(`python: ${run.error?.message ?? run.stderr.slice(-2000)}`);
    return JSON.parse(run.stdout) as T;
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Compares the OpenAlgo calls of Python examples with the library. An empty text passes. */
const checkCode = (codes: string[], facts: Facts) => python<CodeCheck[]>(CHECK_CODE, { codes, outputs: Object.fromEntries(facts.ta.map((f) => [f.name, f.outputs])) });

interface ReadDoc { text: string; about: Map<string, { type: string; text: string }>; returns: string }

/** Takes a docstring apart: what the function does, its parameters and what it returns. Examples are cut off. */
function readDoc(doc: string, params: Param[] = []): ReadDoc {
  const names = new Set(params.map((p) => p.name.replace(/^\*+/, "")));
  const about: ReadDoc["about"] = new Map();
  const parts: Record<string, string[]> = { text: [], returns: [] };
  let part = "text";
  let current: { type: string; text: string }[] = [];
  let depth = 0;
  for (const raw of noPictures(doc).split("\n")) {
    const line = raw.trimEnd();
    const head = /^\s*\**(Parameters|Args|Arguments|Returns?|Response|Example|Examples|Usage|Raises|Notes?)\b[^:]{0,40}:?\**\s*$/i.exec(line);
    if (head || /^\s*(?:Example|Usage)[^:]{0,30}:/i.test(line)) {
      const name = head?.[1]?.toLowerCase() ?? "example";
      part = /^(param|arg)/.test(name) ? "params" : /^(return|response)/.test(name) ? "returns" : /^(example|usage)/.test(name) ? "skip" : "text";
      current = [];
      continue;
    }
    if (/^\s*[-=]{4,}\s*$/.test(line) || part === "skip") continue;
    const item =
      /^(\s*)[-*]\s+\**([\w, ]+?)\**\s*(?:\(([^)]*)\))?\s*:\s*(.*)$/.exec(line) ?? (part === "params" || part === "text" ? /^(\s*)([\w, *]+?)()\s*:\s+(.*)$/.exec(line) : null);
    const listed = item?.[2]!.split(",").map((n) => n.trim().replace(/^\*+/, "")) ?? [];
    if (item && part !== "returns" && listed.every((n) => names.has(n))) {
      depth = item[1]!.length;
      const numpy = /\s:\s/.test(line) && part === "params" && !item[3];
      current = listed.map(() => ({ type: item[3] || (numpy ? item[4]! : ""), text: numpy ? "" : item[4]! }));
      listed.forEach((n, i) => about.set(n, current[i]!));
      continue;
    }
    const indent = line.length - line.trimStart().length;
    if (current.length && line.trim() && indent > depth) {
      for (const c of current) c.text = `${c.text} ${line.trim()}`.trim();
      continue;
    }
    if (line.trim()) current = [];
    parts[part === "params" ? "text" : part]!.push(line);
  }
  const tidy = (lines: string[]) => lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text: tidy(parts.text!), about, returns: tidy(parts.returns!) };
}

/** Remarks for the people who maintain the library say nothing to its users. */
const publicDoc = (doc: string) =>
  doc
    .replace(/ ?\([^()]*(?:\bdesign \d|`_\w+|\bmodule docstring|\bfixed by the contract)[^()]*\)/g, "")
    .replace(/ ?See (?:the module docstring|`_[\w.]+`)[^.]*\./g, "")
    .replace(/ ?Implements `[^`]+`\./g, "");

/* ---- SDK reference ---- */

/** `bool subscribe_ltp(OAJson &instruments);`: how a function is declared, not how it is used. */
const isDeclaration = (code: string) => /;\s*$/.test(code) && !/[{]|=\s*new |client[.;(]|Print\(|#include/.test(code) && /\w+\s+[*&]?\w+\s*\(/.test(code);

interface LanguagePages { id: string; title: string; kind: "sdk" | "functions" | "guide"; files: string[]; aliases: string[] }

const pagesIn = async (folder: string) => (await list("docs", `${DOCS}/${folder}`, ".md")).map((f) => f.slice(DOCS.length + 1));

async function languagePages(): Promise<LanguagePages[]> {
  const mt5 = await pagesIn("metatrader-5");
  const nt8 = await pagesIn("ninjatrader-8");
  return [
    { id: "nodejs", title: "Node.js", kind: "sdk", files: ["nodejs.md"], aliases: ["node", "node.js", "javascript", "js", "typescript", "ts"] },
    { id: "go", title: "Go", kind: "sdk", files: ["go.md"], aliases: ["golang"] },
    { id: "rust", title: "Rust", kind: "sdk", files: ["rust.md"], aliases: ["rs"] },
    { id: "dotnet", title: ".NET (C#)", kind: "sdk", files: [".net.md"], aliases: [".net", "c#", "csharp", "c sharp", "net", "vb.net"] },
    { id: "java", title: "Java", kind: "sdk", files: ["java.md"], aliases: ["kotlin"] },
    { id: "r", title: "R", kind: "sdk", files: ["r.md"], aliases: ["rlang", "rstudio"] },
    { id: "matlab", title: "MATLAB", kind: "sdk", files: ["matlab.md"], aliases: [] },
    { id: "mql5", title: "MetaTrader 5 (MQL5)", kind: "sdk", files: mt5.sort((a, b) => Number(b.includes("functions")) - Number(a.includes("functions"))), aliases: ["mql", "metatrader", "metatrader5", "metatrader 5", "mt5"] },
    { id: "ninjatrader", title: "NinjaTrader 8 (NinjaScript)", kind: "sdk", files: nt8.sort((a, b) => Number(b.includes("functions")) - Number(a.includes("functions"))), aliases: ["ninjascript", "nt8", "ninja trader", "ninjatrader 8"] },
    { id: "excel", title: "Excel add-in", kind: "functions", files: ["excel.md"], aliases: ["ms excel", "xll", "vba"] },
    { id: "googlesheets", title: "Google Sheets", kind: "guide", files: ["google-spreadsheets.md"], aliases: ["google sheets", "sheets", "google spreadsheet", "google spreadsheets", "apps script"] },
    { id: "amibroker", title: "AmiBroker (AFL)", kind: "guide", files: await pagesIn("amibroker"), aliases: ["afl"] },
    { id: "tradingview", title: "TradingView", kind: "guide", files: ["tradingview.md", ...(await pagesIn("tradingview"))], aliases: ["pine", "pine script", "pinescript", "trading view"] },
    { id: "chartink", title: "Chartink", kind: "guide", files: ["chartink.md"], aliases: [] },
    { id: "gocharting", title: "GoCharting", kind: "guide", files: ["gocharting.md"], aliases: [] },
    { id: "n8n", title: "n8n", kind: "guide", files: ["n8n.md"], aliases: [] },
    { id: "telegram", title: "Telegram", kind: "guide", files: ["telegram.md"], aliases: [] },
    { id: "whatsapp", title: "WhatsApp", kind: "guide", files: ["whatsapp.md"], aliases: [] },
  ];
}

const FENCE_LANGUAGE: Record<string, string> = {
  js: "javascript", javascript: "javascript", typescript: "javascript", node: "javascript", python: "python", py: "python", go: "go", rust: "rust", csharp: "csharp", "c#": "csharp", java: "java", groovy: "groovy",
  r: "r", matlab: "matlab", cpp: "mql5", mql5: "mql5", bash: "bash", sh: "bash", shell: "bash", powershell: "powershell", clike: "afl", c: "afl", afl: "afl", coffeescript: "pine", openscript: "openscript", xml: "xml",
};

const INTERNAL = /Design Document/;
const NOT_FOR_READERS = /^(license|licence|links|disclaimer|support and contributions|references|contributors|examples)$/i;
const ORDER_NOTE = "This sends or changes orders, or decides whether they are real. This assistant explains it and does not write code that calls it. The page has the docs' own example; try it first in sandbox (Analyzer) mode.";

const refused = (code: string) => sendsOrders(code) !== null || orderBody(code);

/** Every section of the pages of one language, as an entry of its reference. */
async function sectionEntries(language: LanguagePages): Promise<SdkEntry[]> {
  const entries: SdkEntry[] = [];
  for (const file of language.files) {
    const path = `${DOCS}/${file}`;
    const page = docsUrl(path);
    if (!page) throw new Error(`no address for ${path}`);
    for (const s of joinAnswers(await docsSections(path))) {
      if (!s.title || NOT_FOR_READERS.test(s.title) || INTERNAL.test(s.trail.join(" ")) || (!s.blocks.length && s.text.length < 60)) continue;
      entries.push(sectionEntry(s, language, page));
    }
  }
  return entries;
}

/** "Quotes Response" below "Quotes Example" is a part of it. */
function joinAnswers(sections: Section[]): Section[] {
  const joined: Section[] = [];
  for (const s of sections) {
    const last = joined.at(-1);
    if (last && / Response$/i.test(s.title)) {
      last.blocks.push(...s.blocks.map((b) => ({ ...b, language: b.language === "" ? "output" : b.language })));
      if (s.text) last.text += `\n\n${s.text}`;
    } else joined.push(s);
  }
  return joined;
}

function sectionEntry(s: Section, language: LanguagePages, page: string): SdkEntry {
  const title = s.title.replace(/\s+Examples?$/i, "").replace(/\s*\(Streaming Web[sS]ocket\)$/, " (streaming)").trim();
  const isCode = (b: Block) => !PLAIN.test(b.language) || (b.language === "" && language.kind !== "sdk");
  const declaration = s.blocks.find((b) => isCode(b) && isDeclaration(b.code));
  const code = s.blocks.filter((b) => isCode(b) && b !== declaration);
  const called = [...code, ...(declaration ? [declaration] : [])].flatMap((b) =>
    [...b.code.matchAll(language.kind === "functions" ? /\b(oa_\w+)\s*\(/g : /\b(?:client|ws|subscriber|feed|strategy|s)\s*(?:\.|->|\$|::)\s*(\w+)\s*\(|^\s*(?:static\s+)?[\w<>[\]]+\s+(\w+)\s*\(/gm)].map((m) => m[1] ?? m[2]!),
  );
  const functionLine = /\*\*Functions?:\*\*\s*`?=?(oa_\w+\([^`]*\))`?/.exec(s.text)?.[1];
  const plain = simple(title);
  const own = called.find((c) => simple(c).replace(/^oa/, "") === plain || simple(c) === `get${plain}`) ?? called.find((c) => plain.includes(simple(c).replace(/^oa/, "")) && c.length > 3);
  const name = functionLine?.replace(/\(.*/, "") ?? own ?? title;
  const orderName = sendsOrders(name) !== null || (name === title && refused(`${plain}(`));
  const clean = code.filter((b) => !refused(b.code));
  const orders = orderName || (code.length > 0 && !clean.length) || (language.kind === "guide" && s.blocks.some((b) => orderBody(b.code)) && !clean.length);
  const first = clean[0];
  const answered = first ? s.blocks.slice(s.blocks.indexOf(first) + 1).find((b) => PLAIN.test(b.language) && b.language !== "env") : undefined;
  const others = code.length - clean.length;
  const text = s.text.replace(/\*\*Functions?:\*\*[^\n]*\n?/, "").replace(/^[A-Z][^.:|\n*]{0,80}$/gm, "").replace(/^\**[\w /-]+ Response\**:?$/gim, "").replace(/\n{3,}/g, "\n\n").trim();
  return {
    name,
    ...(title !== name ? { title } : {}),
    group: s.trail.length > 2 ? s.trail[1]! : language.kind === "guide" ? s.trail[0]! : (s.trail.at(-2) ?? language.title),
    ...(functionLine ? { signature: functionLine } : declaration ? { signature: declaration.code } : {}),
    text: text.slice(0, 2400),
    ...(orders
      ? { orders: true as const, note: ORDER_NOTE }
      : {
          ...(first ? { example: readKeyFromEnvironment(clean.map((b) => b.code).slice(0, 3).join("\n\n"), FENCE_LANGUAGE[first.language] ?? "").slice(0, 3500) } : {}),
          ...(answered && !refused(answered.code) ? { response: cut(answered.code, 900) } : {}),
          ...(others ? { note: `${others} code ${others === 1 ? "block" : "blocks"} on the page that send orders are left out here.` } : {}),
        }),
    page: s.anchor && s.trail.length > 1 ? `${page}#${s.anchor}` : page,
  };
}

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, text.lastIndexOf("\n", max) > max / 2 ? text.lastIndexOf("\n", max) : max)}\n... (cut, the page has all of it)`);

/** Every method of the Python client, by what it does. A method that is in no list stops the build. */
const PYTHON_GROUPS: Record<string, string> = {
  "Market data": "quotes multiquotes depth history intervals interval get_ltp get_quotes get_depth",
  Symbols: "symbol search expiry instruments",
  Options: "optionchain optiongreeks optionsymbol syntheticfuture",
  Account: "funds margin charges holdings orderbook tradebook positionbook orderstatus openposition gttorderbook ping analyzerstatus",
  Calendar: "holidays timings",
  Alerts: "telegram whatsapp discord slack",
  "WebSocket stream":
    "connect disconnect close subscribe_ltp unsubscribe_ltp subscribe_quote unsubscribe_quote subscribe_depth unsubscribe_depth subscribe_orders unsubscribe_orders get_orders get_subscriptions " +
    "on_connect on_disconnect on_error on_reconnect remove_hook",
  "Strategies on the server (reading)": "strategylist strategystatus strategyruns strategyorders strategyevents",
  "Orders (not written by this assistant)":
    "placeorder placesmartorder basketorder splitorder modifyorder cancelorder cancelallorder closeposition optionsorder optionsmultiorder placegttorder modifygttorder cancelgttorder " +
    "strategystart strategystop strategycloseall strategycloseleg analyzertoggle",
};
const ORDERS_GROUP = "Orders (not written by this assistant)";

const BACKTEST_PAGES = [
  "backtesting/README.md", "backtesting/writing-strategies.md", "backtesting/orders-and-risk.md", "backtesting/results-and-reports.md", "backtesting/costs-slippage-and-margin.md",
  "backtesting/optimization.md", "backtesting/walk-forward.md", "backtesting/robustness.md", "backtesting/several-strategies.md", "backtesting/data.md", "backtesting/futures.md",
  "backtesting/custom-tearsheets.md", "backtesting/tearsheet.md", "backtesting/support-functions/cost-calculator.md", "backtesting/support-functions/calendar.md",
  "backtesting/support-functions/metrics.md", "backtesting/support-functions/reference-data.md", "backtesting/support-functions/resampling.md", "backtesting/support-functions/data-loading.md",
  "backtesting/how-to.md", "live-trading/07-recording-ticks.md",
];

/** Where the docs explain a part of `openalgo.backtest`: the start of its name, the group and the page to look at first. */
const BACKTEST_PARTS: [RegExp, string, string][] = [
  [/^bt\.(backtest|from_signals|from_arrays|param|rebalance)$/, "Backtesting: run", "backtesting/README.md"],
  [/^bt\.(optimize|OptimizeResult)\b/, "Backtesting: optimization", "backtesting/optimization.md"],
  [/^bt\.(walk_forward|WalkForwardResult)\b/, "Backtesting: walk-forward", "backtesting/walk-forward.md"],
  [/^bt\.(robustness|RobustnessReport|CheckResult)\b/, "Backtesting: robustness", "backtesting/robustness.md"],
  [/^bt\.Strategy\b/, "Backtesting: strategy class", "backtesting/writing-strategies.md"],
  [/^bt\.PortfolioResult\b/, "Backtesting: several strategies", "backtesting/several-strategies.md"],
  [/^bt\.Result\b/, "Backtesting: result", "backtesting/results-and-reports.md"],
  [/^bt\.size\b/, "Backtesting: position size", "backtesting/orders-and-risk.md"],
  [/^bt\.slippage\b/, "Backtesting: slippage", "backtesting/costs-slippage-and-margin.md"],
  [/^bt\.costs\b/, "Backtesting: charges", "backtesting/support-functions/cost-calculator.md"],
  [/^bt\.calendar\b/, "Backtesting: calendar", "backtesting/support-functions/calendar.md"],
  [/^bt\.metrics\b/, "Backtesting: metrics", "backtesting/support-functions/metrics.md"],
  [/^bt\.reference\b/, "Backtesting: instruments", "backtesting/support-functions/reference-data.md"],
  [/^bt\.resample\b/, "Backtesting: resampling", "backtesting/support-functions/resampling.md"],
  [/^bt\.data\b/, "Backtesting: data", "backtesting/support-functions/data-loading.md"],
  [/^bt\.report\b/, "Backtesting: tearsheets", "backtesting/custom-tearsheets.md"],
  [/^bt\.(record|read_ticks)$/, "Backtesting: recorded ticks", "live-trading/07-recording-ticks.md"],
  [/^bt\.(live|SessionResult)\b/, ORDERS_GROUP, "live-trading/README.md"],
  [/^bt\.(atr|trail\w*|pct|points|rupees|ticks|breakeven|lock|time_between|weekday)$/, "Backtesting: stops, targets and times", "backtesting/orders-and-risk.md"],
];

function described(fact: Fact): { text: string; returns: string; parameters: SdkEntry["parameters"] } {
  const doc = readDoc(publicDoc(fact.doc), fact.params);
  const parameters = (fact.params ?? []).map((p) => {
    const about = doc.about.get(p.name.replace(/^\*+/, ""));
    return {
      name: p.name,
      ...(p.default !== null ? { default: p.default } : p.name.startsWith("*") ? {} : { required: true as const }),
      ...(p.type || about?.type ? { type: (about?.type || p.type).replace(/^['"]|['"]$/g, "") } : {}),
      ...(about?.text ? { text: about.text } : {}),
    };
  });
  return { text: doc.text, returns: doc.returns, parameters: parameters.length ? parameters : undefined };
}

/** Fields of the server that the Python function takes without naming them. */
const OTHER_FIELDS: Record<string, string> = {
  optionchain: "Other fields of the endpoint: with_greeks=True gives IV and the Greeks for every strike in this one request, interest_rate the yearly rate in percent for them.",
};

async function pythonEntries(facts: Facts): Promise<SdkEntry[]> {
  const file = `${DOCS}/python/README.md`;
  const page = docsUrl(file)!;
  const sections = joinAnswers(await docsSections(file));
  const groupOf = new Map(Object.entries(PYTHON_GROUPS).flatMap(([group, names]) => names.split(" ").map((n) => [n, group] as const)));
  const unknown = facts.client.methods.filter((m) => !groupOf.has(m.name)).map((m) => m.name);
  const gone = [...groupOf.keys()].filter((n) => !facts.client.methods.some((m) => m.name === n));
  if (unknown.length || gone.length) throw new Error(`Python client changed: new ${unknown.join(", ") || "-"}, gone ${gone.join(", ") || "-"}; sort them into PYTHON_GROUPS`);

  const entries: SdkEntry[] = [];
  const used = new Set<Section>();
  const calls = (s: Section, name: string) => s.blocks.some((b) => b.language === "python" && new RegExp(`\\bclient\\.${name}\\s*\\(`).test(b.code));
  for (const [name, group] of groupOf) {
    const method = facts.client.methods.find((m) => m.name === name)!;
    const own = sections.find((s) => simple(s.title.replace(/ (Alert )?Example$/i, "")) === simple(name) && calls(s, name)) ?? sections.find((s) => calls(s, name));
    const orders = group === ORDERS_GROUP;
    const doc = described(method);
    const others = doc.parameters?.find((p) => p.name === "**kwargs");
    if (others && !others.text) others.text = OTHER_FIELDS[name] ?? "Other fields of the endpoint, by the names that get_api_reference shows.";
    const shown = own && !orders ? sectionEntry(own, { id: "python", title: "Python", kind: "sdk", files: [], aliases: [] }, page) : undefined;
    if (own && simple(own.title).startsWith(simple(name))) used.add(own);
    entries.push({
      name: `client.${name}`,
      group,
      signature: `client.${name}${method.call ?? "()"}`,
      text: orders ? doc.text.split("\n\n")[0]! : [doc.text, shown?.text && shown.text.length > 80 && simple(own!.title).startsWith(simple(name)) ? shown.text : ""].filter(Boolean).join("\n\n"),
      ...(doc.parameters ? { parameters: orders ? doc.parameters.map(({ name: n, default: d, required, type }) => ({ name: n, ...(d ? { default: d } : {}), ...(required ? { required } : {}), ...(type ? { type } : {}) })) : doc.parameters } : {}),
      ...(doc.returns ? { returns: doc.returns } : {}),
      ...(orders ? { orders: true as const, note: ORDER_NOTE } : { ...(shown?.example ? { example: shown.example } : {}), ...(shown?.response ? { response: shown.response } : {}) }),
      page: own ? `${page}#${own.anchor}` : page,
      ...(own ? {} : { undocumented: true as const }),
    });
  }
  for (const s of sections) {
    if (used.has(s) || NOT_FOR_READERS.test(s.title) || s.trail.length < 2 || (!s.blocks.length && s.text.length < 60)) continue;
    const e = sectionEntry(s, { id: "python", title: "Python", kind: "sdk", files: [], aliases: [] }, page);
    if (entries.some((known) => simple(known.name) === simple(`client.${e.name}`))) e.name = e.title ?? s.title.replace(/ Examples?$/, "");
    if (e.name === "Strategy Webhook") {
      e.text = `${e.text}\n\nMethods of openalgo.Strategy: ${facts.webhook.map((m) => `${m.name}${m.call}`).join(", ")}.`;
    }
    delete e.title;
    entries.push({ ...e, group: s.trail.length > 2 ? s.trail[1]! : "Start and settings" });
  }
  entries.unshift({
    name: "api",
    group: "Start and settings",
    signature: `openalgo.api${facts.client.constructor.call}`,
    text: `The client. One object for the REST API, the alerts and the WebSocket stream.\n\n${described(facts.client.constructor).text}`.trim(),
    parameters: described(facts.client.constructor).parameters,
    example: 'import os\nfrom openalgo import api\n\nclient = api(api_key=os.environ["OPENALGO_API_KEY"], host="http://127.0.0.1:5000")',
    page: `${page}#getting-started-with-openalgo`,
  });
  return [...entries, ...(await backtestEntries(facts))];
}

async function backtestEntries(facts: Facts): Promise<SdkEntry[]> {
  const pages: { file: string; url: string; sections: Section[] }[] = [];
  for (const f of BACKTEST_PAGES) {
    const file = `${DOCS}/python/${f}`;
    pages.push({ file: f, url: docsUrl(file)!, sections: await docsSections(file) });
  }
  const entries: SdkEntry[] = [];
  const errors = facts.bt.filter((f) => /^bt\.errors\.\w+$/.test(f.name));
  const live = facts.bt.filter((f) => /^bt\.SessionResult\./.test(f.name));
  for (const fact of facts.bt) {
    if (/^bt\.(errors|run|result|strategy|session_result|portfolio_result|units|RecordSummary)\b/.test(fact.name) || live.includes(fact)) continue;
    const part = BACKTEST_PARTS.find(([start]) => start.test(fact.name));
    if (!part) throw new Error(`openalgo.backtest has a new part: ${fact.name}; sort it into BACKTEST_PARTS`);
    const [, group, main] = part;
    const orders = group === ORDERS_GROUP;
    const member = fact.name.split(".").at(-1)!;
    const spoken = /^bt\.(Strategy)\.\w/.test(fact.name)
      ? new RegExp(`\\bself\\.${member}\\b|\`${member}[\`(]|^    ${member} = `, "m")
      : /^bt\.\w*(Result|Report)\.\w/.test(fact.name)
        ? new RegExp(`\\b(?:result|run|sweep|walk|report|check|best|wf|portfolio)\\w*\\.${member}\\b|\`\\.?${member}[\`(]`)
        : new RegExp(`\\b${fact.name.replaceAll(".", "\\.")}\\b|\\b${fact.name.split(".").slice(-2).join("\\.")}\\s*\\(`);
    const order = [...pages.filter((p) => p.file === main), ...pages.filter((p) => p.file !== main)];
    let best: { url: string; section: Section; score: number } | undefined;
    for (const [i, p] of order.entries()) {
      for (const s of p.sections) {
        const inText = (s.text.match(new RegExp(spoken.source, "gm")) ?? []).length;
        const inCode = s.blocks.filter((b) => b.language === "python" && spoken.test(b.code)).length;
        if (!inText && !inCode) continue;
        const score = (i === 0 ? 3 : 0) + (spoken.test(s.title) ? 5 : 0) + Math.min(inText, 3) + Math.min(inCode, 2) - i * 0.05;
        if (!best || score > best.score) best = { url: p.url, section: s, score };
      }
    }
    const example = orders
      ? undefined
      : order
          .flatMap((p) => p.sections.flatMap((s) => s.blocks))
          .filter((b) => b.language === "python" && b.code.length < 2600 && spoken.test(b.code) && !refused(b.code))
          .sort((a, b) => a.code.length - b.code.length)[0];
    const doc = described(fact);
    const url = order[0]!.url;
    entries.push({
      name: fact.name,
      group,
      ...(fact.call && fact.kind !== "class" ? { signature: `${fact.name}${fact.call}` } : fact.kind === "setting" ? { signature: `${member} = ${fact.default}` } : {}),
      text: (fact.kind === "setting" ? `A class attribute of your strategy. Default ${fact.default}.${best ? ` ${mention(best.section, member)}` : ""}` : orders ? doc.text.split("\n\n")[0]! : doc.text).trim(),
      ...(doc.parameters && !orders && fact.kind !== "class" ? { parameters: doc.parameters } : {}),
      ...(doc.returns ? { returns: doc.returns } : {}),
      ...(orders ? { orders: true as const, note: ORDER_NOTE } : { ...(example ? { example: readKeyFromEnvironment(example.code, "python") } : {}) }),
      page: best ? (best.section.trail.length > 1 ? `${best.url}#${best.section.anchor}` : best.url) : url,
      ...(best ? {} : { undocumented: true as const }),
    });
  }
  entries.push({
    name: "bt.errors",
    group: "Backtesting: run",
    text: `The errors and warnings of openalgo.backtest:\n${errors.map((e) => `- ${e.name.slice(10)}: ${short(readDoc(publicDoc(e.doc)).text, 220)}`).join("\n")}`,
    page: docsUrl(`${DOCS}/python/backtesting/README.md`)!,
  });
  return entries;
}

/** The sentence or table row of a section that speaks of a name. */
function mention(section: Section, name: string): string {
  const line = section.text.split("\n").find((l) => l.includes(`\`${name}`));
  if (!line) return "";
  if (line.trim().startsWith("|")) return line.split(/(?<!\\)\|/).map((c) => c.trim()).filter((c) => c && c !== `\`${name}\``).join(". ").replace(/\.\./g, ".");
  return line.split(/(?<=[.!?])\s/).find((x) => x.includes(`\`${name}`))?.trim() ?? "";
}

async function buildSdk(facts: Facts, asOf: string): Promise<void> {
  const files = new Map<string, unknown>();
  const index: SdkIndex = { asOf, library: facts.version, languages: [], other: "Mobile app, TV app, Chrome extension and TradingView charts are apps, not libraries: use search for them." };
  const pages: LanguagePages[] = [{ id: "python", title: "Python", kind: "sdk", files: ["python/README.md"], aliases: ["py", "openalgo.backtest", "backtest"] }, ...(await languagePages())];
  const counts: string[] = [];
  for (const language of pages) {
    const entries = language.id === "python" ? await pythonEntries(facts) : await sectionEntries(language);
    const raw = await read("docs", `${DOCS}/${language.files[0]}`);
    const start = entries.find((e) => /^Getting Started/i.test(e.title ?? e.name) && e.example);
    const about: SdkLanguage = {
      id: language.id,
      title: language.title,
      aliases: language.aliases,
      kind: language.kind,
      page: docsUrl(`${DOCS}/${language.files[0]}`)!,
      ...(language.id === "python" ? { version: facts.version } : language.kind === "sdk" ? versionIn(raw) : {}),
      ...installIn(raw, language.id),
      ...(language.id === "python" ? { connect: entries[0]!.example! } : start ? { connect: start.example! } : {}),
    };
    index.languages.push(about);
    const taken = new Set<string>();
    const rows: SdkList["rows"] = [];
    for (const e of entries) {
      const base = simple(e.name).slice(0, 60) || "entry";
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
      taken.add(key);
      files.set(`${language.id}/${key}.json`, e);
      rows.push({
        key,
        name: e.name,
        ...(e.title ? { title: e.title } : {}),
        group: e.group,
        text: short(e.text.replace(/^[|\s-]+/, "").replace(/\*\*|`/g, "") || (e.example ? "Example on the page." : "See the page."), 110),
        ...(e.orders ? { orders: true as const } : {}),
        heads: wordList(words(`${e.name.replace(/[_.]/g, " ")} ${e.title ?? ""}`)),
        words: wordList(words(`${e.group} ${e.text} ${(e.parameters ?? []).map((p) => p.name).join(" ")}`).slice(0, 60)),
      });
    }
    files.set(`${language.id}.json`, { groups: [...new Set(entries.map((e) => e.group))], rows } satisfies SdkList);
    counts.push(`${language.id} ${entries.length}`);
  }
  files.set("index.json", index);
  await writeFolder("sdk", files);
  console.log(`  ${counts.join(", ")}`);
}

/** The version of an SDK, when its page says one. */
function versionIn(page: string): { version?: string } {
  const found = /openalgo\s*=\s*"(\d+\.\d+\.\d+)"|<version>(\d+\.\d+\.\d+)<\/version>|packageVersion[^']*'(\d+\.\d+\.\d+)'|openalgo-(?:matlab|MQL5|NT8)-v?(\d+\.\d+\.\d+)\b/i.exec(page);
  const version = found?.slice(1).find(Boolean);
  return version ? { version } : {};
}

/** The command that installs an SDK. R comes from GitHub until CRAN lists it, as its page says. */
function installIn(page: string, id: string): { install?: string } {
  if (id === "python") return { install: "pip install openalgo" };
  const commands: Record<string, RegExp> = {
    nodejs: /^npm install .*$/m, go: /^go get .*$/m, rust: /^cargo add .*$/m, dotnet: /^dotnet add package .*$/m, r: /^install\.packages\("remotes"\)\nremotes::install_github\(.*\)$/m,
    matlab: /^matlab\.addons\.install\(.*$/m, java: /^implementation '(.+)'$/m,
  };
  const found = commands[id]?.exec(page);
  const [group, artifact, version] = (id === "java" ? found?.[1] : undefined)?.split(":") ?? [];
  const command = group
    ? `Gradle: ${found![0]}\nMaven: <dependency><groupId>${group}</groupId><artifactId>${artifact}</artifactId><version>${version}</version></dependency>`
    : found?.[0];
  if (commands[id] && !command) throw new Error(`the page of ${id} has no install command any more`);
  return command ? { install: command } : {};
}

/* ---- Code examples ---- */

interface Candidate {
  title: string;
  language: string;
  code: string;
  about: string;
  url: string;
  /** Where it was found, for topics, search words and the name of its data file. */
  path: string;
  trail: string[];
  output?: string;
  fromSkill?: boolean;
}

const SKILLS: { repo: string; branch: string }[] = [
  { repo: "openalgo-skills", branch: "main" },
  { repo: "openalgo-indicator-skills", branch: "master" },
  { repo: "vectorbt-backtesting-skills", branch: "master" },
];

/** Headings that say nothing without the one above. */
const SMALL_TITLE = /^(usage|usage example|an example|example|examples|the code|rules|parameters|request|response|basic usage|template)$/i;

const DOC_FOLDERS = ["trading-platform", "api-documentation", "new-features", "crypto", "skills"];
const SDK_TITLES: Record<string, string> = {
  "nodejs.md": "Node.js SDK", "go.md": "Go SDK", "rust.md": "Rust SDK", ".net.md": ".NET SDK", "java.md": "Java SDK", "r.md": "R SDK", "matlab.md": "MATLAB SDK",
  "openalgo-mql5-functions.md": "MQL5", "openalgo-ninjascript-functions.md": "NinjaScript", "python/README.md": "Python SDK",
};

async function docExamples(): Promise<Candidate[]> {
  const found: Candidate[] = [];
  for (const folder of DOC_FOLDERS) {
    for (const file of await list("docs", folder, ".md")) {
      const page = docsUrl(file);
      if (!page) continue;
      const sections = joinAnswers(await docsSections(file));
      const pageTitle = sections.find((s) => s.trail.length === 1)?.title ?? "";
      const sdk = Object.entries(SDK_TITLES).find(([end]) => file.endsWith(`/${end}`))?.[1];
      let parent = sections[0];
      for (const s of sections) {
        const small = s.trail.length > 1 && SMALL_TITLE.test(s.title);
        if (!small) parent = s;
        const name = small ? parent!.title : s.title.replace(/\s+Examples?$/i, "");
        const title = sdk ? `${name} (${sdk})` : name === pageTitle || !pageTitle ? name : `${name} (${pageTitle})`;
        s.blocks.forEach((b, i) => {
          let language = FENCE_LANGUAGE[b.language];
          if (language === "mql5" && !file.includes("metatrader")) language = "afl";
          if (!language || /^(powershell|groovy|pine|xml)$/.test(language)) return;
          const next = s.blocks[i + 1];
          const output = next && /^(json|output|text)$/.test(next.language) ? next.code : undefined;
          found.push({ title, language, code: b.code, about: b.before, url: parent!.trail.length > 1 ? `${page}#${parent!.anchor}` : page, path: file, trail: s.trail, ...(output && !refused(output) ? { output } : {}) });
        });
      }
    }
  }
  return found;
}

async function skillExamples(): Promise<Candidate[]> {
  const found: Candidate[] = [];
  for (const { repo, branch } of SKILLS) {
    for (const file of [...(await list("skills", repo, ".md")), ...(await list("skills", repo, ".py"))]) {
      const inRepo = file.slice(repo.length + 1);
      const url = `https://github.com/marketcalls/${repo}/blob/${branch}/${inRepo}`;
      const text = await read("skills", file);
      if (file.endsWith(".py")) {
        const doc = /^(?:#.*\n|\s*\n)*(?:"""|''')\s*([\s\S]*?)(?:"""|''')/.exec(text)?.[1]?.trim() ?? "";
        const title = noPictures(doc.split("\n")[0]!.replace(/[.\s]+$/, "")) || posix.basename(inRepo, ".py").replaceAll("_", " ");
        // Helper modules are parts of a skill and not examples.
        if (/(^|\/)scripts\//.test(inRepo) || /__init__/.test(inRepo)) continue;
        found.push({ title: short(title, 110), language: "python", code: noPictures(text).trim(), about: short(noPictures(doc.split("\n").slice(1).join(" ")), 260), url, path: file, trail: [inRepo], fromSkill: true });
        continue;
      }
      const sections = sectionsOf(text);
      // The first heading of a SKILL.md is only its first section: the folder has the name.
      const skill = /([\w-]+)\/SKILL\.md$/.exec(file)?.[1]?.replaceAll("-", " ");
      const pageTitle = skill ? `${skill[0]!.toUpperCase()}${skill.slice(1)} skill` : (sections.find((s) => s.trail.length === 1)?.title ?? "").replace(/\s+[—–-]\s.*$/, "");
      let parent = "";
      for (const s of sections) {
        if (!SMALL_TITLE.test(s.title)) parent = s.title;
        const own = (SMALL_TITLE.test(s.title) && parent ? parent : s.title).replace(/^[\d.]+\s+/, "");
        for (const b of s.blocks) {
          const language = FENCE_LANGUAGE[b.language];
          if (!language || wrongExample("skills", file, b.code)) continue;
          found.push({ title: s.trail.length === 1 || own === pageTitle ? own : `${own} (${pageTitle})`, language, code: b.code, about: b.before, url: `${url}#${s.anchor}`, path: file, trail: s.trail, fromSkill: true });
        }
      }
    }
  }
  return found;
}

async function openScriptExamples(): Promise<{ found: Candidate[]; broken: number }> {
  const found: Candidate[] = [];
  const reference = JSON.parse(await read("web", "public/script/reference-v1.json")) as { html: Record<string, string> };
  let broken = 0;
  for (const file of await list("web", "content/script", ".md")) {
    const [, , folder, name] = file.split("/");
    if (!name || folder === "library" || !name.endsWith(".md")) continue;
    const raw = await read("web", file);
    const pageTitle = /^title:\s*"?(.*?)"?\s*$/m.exec(raw)?.[1] ?? name;
    let entry = "";
    // The page builder writes these headings from the reference; here they only name the example.
    const text = raw.replace(/\{\{entry: ([^}]+)\}\}/g, (_, n: string) => `### ${n}`).replace(/\[\[([^\]]+)\]\]/g, "`$1`");
    for (const s of sectionsOf(text.replace(/^```openscript +expect=.*$/gm, "```text"))) {
      if (/\(\)$/.test(s.title)) entry = s.title;
      for (const b of s.blocks) {
        if (b.language !== "openscript" || !/^\s*(?:study|strategy)\s*\(/m.test(b.code)) continue;
        if (!compile(b.code).ok) {
          broken++;
          continue;
        }
        const own = /^\s*(?:study|strategy)\s*\(\s*"([^"]+)"/m.exec(b.code)?.[1];
        const guide = s.title === entry ? /class="orv-guide" href="([^"]+)"/.exec(reference.html[`fn_${entry.slice(0, -2)}`] ?? "")?.[1] : undefined;
        const url = `https://openalgo.in${guide ?? `/script/${folder}/${name.slice(0, -3)}${s.title && s.title !== entry ? `#${s.anchor}` : ""}`}`;
        found.push({ title: `${own ?? s.title} (${s.title && s.title !== own ? s.title : pageTitle})`, language: "openscript", code: b.code, about: b.before, url, path: file, trail: [pageTitle, ...s.trail] });
      }
    }
  }
  return { found, broken };
}

function marketOf(c: Candidate): ExampleEntry["market"] {
  // The library's own backtester takes Indian exchanges only.
  if (/python\/(?:backtesting|live-trading)\//.test(c.path) || /\bbt\.\w|openalgo\.backtest/.test(c.code)) return "india";
  const text = `${c.code}\n${c.title}\n${c.path}`;
  const crypto = /\bCRYPTO\b|\bBTC|\bETH(?:-|\/|USD)|USDT|\bccxt\b|deltaexchange|crypto/i.test(text);
  const india = /\bNSE|\bBSE|\bNFO\b|\bBFO\b|\bMCX\b|\bCDS\b|NIFTY|SENSEX|RELIANCE|SBIN|INFY|\bMIS\b|\bCNC\b|\bNRML\b|openalgo\.backtest|\bSTT\b|indian/i.test(text);
  if (crypto && india) return "both";
  if (crypto) return "crypto";
  if (india) return "india";
  return /\^GSPC|\bSPY\b|\bAAPL\b|us-market|\bNASDAQ\b|\bNYSE\b/.test(text) ? "us" : "both";
}

const TOPIC_RULES: Record<string, RegExp> = {
  data: /\.history\(|\.quotes\(|multi_?quotes\(|\.depth\(|yf\.download|fetch_ohlcv|duckdb|read_csv|\/api\/v1\/(?:history|quotes|depth|multiquotes)|\bHistory\w*\(/i,
  symbols: /\.(?:search|symbol|expiry|instruments)\(|\/api\/v1\/(?:search|symbol|expiry|instruments)|parse_symbol|lot_size\(/i,
  account: /\.(?:holdings|positionbook|orderbook|tradebook|funds|margin|charges)\(|\/api\/v1\/(?:holdings|positionbook|orderbook|tradebook|funds|margin|charges)/i,
  indicators: /\bta\.\w+\(|\b(?:rsi|ema|sma|macd|atr|supertrend|vwap|bollinger)\s*\(/,
  scanners: /scann?(?:er|ing)?\b|gainers|losers/i,
  charts: /plotly|go\.Figure|mplfinance|lightweight|matplotlib|\.plot\(|candlestick|^\s*study\(/im,
  dashboards: /\bdash\b|streamlit|Dash\(/,
  alerts: /telegram|whatsapp|discord|slack|\balert\s*\(/i,
  websocket: /subscribe_|Subscribe\w*\(|\.connect\(|WebSocket|wss?:\/\//,
  options: /option_?chain|option_?greeks|option_?symbol|synthetic_?future|\bstraddle|\bstrangle|max_?pain|\bpcr\b|implied|\bgex\b/i,
  backtesting: /bt\.backtest|vbt\.Portfolio|Portfolio\.from_|^\s*strategy\(|bt\.Strategy/m,
  optimization: /bt\.optimize|optimi[sz]|param_product|grid search/i,
  "walk-forward": /walk[-_ ]?forward/i,
  robustness: /robustness|monte[_ ]?carlo|permutation|deflated/i,
  costs: /trade_costs?\(|round_trip_cost|costs\.\w+\(|fees\s*=|FEES_|slippage\s*=/,
  "position-sizing": /bt\.size\.|size_type|position siz|kelly|fixed_risk/i,
  reports: /tearsheet|metrics_table|sharpe|\.stats\(|drawdown/i,
  "multi-timeframe": /resample|multi[-_ ]?timeframe|\brequest\s*\(/i,
  calendar: /\.(?:holidays|timings)\(|bt\.calendar|calendar\.|\/market\/(?:holidays|timings)/i,
};

const IMPORTS: Record<string, RegExp> = {
  python: /^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm,
  javascript: /from\s+["']([^"']+)["']|require\(["']([^"']+)["']\)/g,
  go: /^\s*(?:import\s+)?"([\w./-]+)"$/gm,
  rust: /^\s*use\s+([\w:]+)/gm,
  csharp: /^\s*using\s+([\w.]+);/gm,
  java: /^\s*import\s+([\w.*]+);/gm,
  r: /library\((\w+)\)/g,
  mql5: /#include\s*[<"]([^>"]+)[>"]/g,
};

const importsOf = (code: string, language: string) => [...new Set([...code.matchAll(IMPORTS[language] ?? /(?!)/g)].map((m) => (m[1] ?? m[2])!))].filter((n) => n !== "__future__");

async function buildExamples(facts: Facts, asOf: string): Promise<void> {
  const script = await openScriptExamples();
  const all = [...(await docExamples()), ...(await skillExamples()), ...script.found];
  const usable = all.filter((c) => {
    const lines = c.code.split("\n").filter((l) => l.trim() && !/^\s*(#|\/\/)/.test(l));
    if (lines.length < 2 || c.code.length < 60 || c.code.length > 14_000 || isDeclaration(c.code) || /=\s*\.\.\.\s*;/.test(c.code)) return false;
    return c.language !== "bash" || /\bcurl\b/.test(c.code);
  });

  const lists: Record<string, ExampleList> = {};
  const listFor = (language: string) => (lists[language] ??= { examples: [], left: [] });
  const searchable = (c: Candidate) => {
    const topics = topicsOf(c);
    const more = `${topics.join(" ")} ${c.trail.join(" ")} ${short(c.about, 200)} ${posix.basename(c.path, ".md")} ${[...c.code.matchAll(/\b(?:ta|bt|vbt|client|self)\.(\w+)/g)].map((m) => m[1]).join(" ")}`;
    const heads = words(c.title);
    return { topics, heads: wordList(heads), words: wordList(words(more).filter((w) => !heads.includes(w)).slice(0, 40)) };
  };

  const kept: Candidate[] = [];
  const reasons = new Map<string, number>();
  for (const c of usable) {
    const why = sendsOrders(c.code) ?? (orderBody(c.code) ? "is the body of an order" : null);
    if (!why) {
      kept.push(c);
      continue;
    }
    reasons.set(why, (reasons.get(why) ?? 0) + 1);
    const { heads, words: rest } = searchable(c);
    listFor(c.language).left.push({ heads, words: rest, url: c.url });
  }

  const checks = checkCode(kept.map((c) => (c.language === "python" ? c.code : "")), facts);
  const wrong: string[] = [];
  const files = new Map<string, unknown>();
  const codes = new Map<string, ExampleCode[]>();
  const titles = new Map<string, number>();
  const same = new Set<string>();
  kept.forEach((c, i) => {
    const check = checks[i]!;
    if (c.language === "python" && (check.error || check.wrong.length)) {
      wrong.push(`${c.path}: ${check.error ?? check.wrong.join("; ")}`);
      return;
    }
    const key = `${c.language} ${c.code.replace(/\s+/g, " ")}`;
    if (same.has(key)) return;
    same.add(key);
    const code = readKeyFromEnvironment(c.code, c.language);
    const file = `${c.language}/${c.path.toLowerCase().replace(/\.(md|py)$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/^(trading-platform|content-script)-/, "")}`;
    const seen = (titles.get(c.language + c.title) ?? 0) + 1;
    titles.set(c.language + c.title, seen);
    const bucket = codes.get(file) ?? [];
    codes.set(file, bucket);
    const item: ExampleCode = {
      ...(c.about && !/^#/.test(c.about) ? { about: short(c.about.replace(/\*\*/g, ""), 400) } : {}),
      imports: importsOf(code, c.language),
      ...needs(c, check),
      code,
      ...(c.output && c.output.length < 1500 ? { output: c.output } : {}),
    };
    const { topics, heads, words: rest } = searchable(c);
    listFor(c.language).examples.push({
      id: `${file}-${bucket.length + 1}`, title: seen > 1 ? `${c.title}, part ${seen}` : c.title, market: marketOf(c), topics, url: c.url, file, at: bucket.length, size: JSON.stringify(item).length, heads, words: rest,
    });
    bucket.push(item);
  });

  for (const [file, items] of codes) files.set(`code/${file}.json`, items);
  const languages = Object.fromEntries(Object.entries(lists).filter(([, l]) => l.examples.length).sort((a, b) => b[1].examples.length - a[1].examples.length).map(([name, l]) => [name, l.examples.length]));
  for (const name of Object.keys(languages)) files.set(`list/${name}.json`, lists[name]);
  files.set("index.json", { asOf, languages, topics: Object.keys(TOPICS) } satisfies ExampleIndex);
  await writeFolder("examples", files);
  const left = Object.values(lists).reduce((n, l) => n + l.left.length, 0);
  console.log(`  ${JSON.stringify(languages)}\n  left out: ${left} that send orders, ${wrong.length} that do not fit openalgo ${facts.version}, ${script.broken} OpenScript blocks that are no complete script`);
  if (process.argv.includes("--list")) console.log([...reasons].sort((a, b) => b[1] - a[1]).map(([r, n]) => `  ${n} ${r}`).join("\n") + "\n" + wrong.map((w) => `  WRONG ${w}`).join("\n"));
}

const topicsOf = (c: Candidate) => {
  const text = `${c.code}\n${c.title}\n${c.path}`;
  return Object.keys(TOPICS).filter((t) => TOPIC_RULES[t]!.test(text));
};

/** Short names that everybody gives to the same package. */
const USUAL_IMPORTS: Record<string, string> = {
  pd: "import pandas as pd", np: "import numpy as np", ta: "from openalgo import ta", api: "from openalgo import api", bt: "import openalgo.backtest as bt", vbt: "import vectorbt as vbt",
  st: "import streamlit as st", go: "import plotly.graph_objects as go", px: "import plotly.express as px", yf: "import yfinance as yf", plt: "import matplotlib.pyplot as plt", os: "import os",
  time: "import time", json: "import json", requests: "import requests", make_subplots: "from plotly.subplots import make_subplots", datetime: "from datetime import datetime", timedelta: "from datetime import timedelta",
  Path: "from pathlib import Path", njit: "from numba import njit",
};

function needs(c: Candidate, check: CodeCheck): { needs?: string } {
  const parts: string[] = [];
  const helpers = [...new Set([...c.code.matchAll(/^from (scripts\.\w+)/gm)].map((m) => m[1]!))];
  if (helpers.length) parts.push(`It imports ${helpers.join(", ")}: helper files of the skill repository, not packages. Take them from there or write that part anew.`);
  const imports = check.undefined.filter((n) => Object.hasOwn(USUAL_IMPORTS, n));
  if (imports.length) parts.push(`Add ${imports.map((n) => USUAL_IMPORTS[n]).join("; ")}.`);
  if (check.undefined.includes("client")) parts.push('Make client first: api(api_key=os.environ["OPENALGO_API_KEY"], host="http://127.0.0.1:5000").');
  const rest = check.undefined.filter((n) => n !== "client" && !imports.includes(n));
  if (rest.length) parts.push(`${rest.slice(0, 8).join(", ")} ${rest.length > 1 ? "come" : "comes"} from earlier code on the page.`);
  if (/\bfrom_signals\s*\(/.test(c.code) && !/\bprice\s*=(?!=)/.test(c.code.slice(c.code.search(/\bfrom_signals\s*\(/))) && !/\b(?:entries|exits|entry|exit|signals?)\w*\.shift\(1/.test(c.code)) parts.push(FILL_NOTE);
  return parts.length ? { needs: parts.join(" ") } : {};
}

/** Nearly every VectorBT example of the skills leaves this out, and the results look better than they could be. */
const FILL_NOTE =
  "As written, VectorBT fills a signal at the close of the bar that gave it, a price nobody can still trade. For a fair test pass entries.shift(1, fill_value=False), exits.shift(1, fill_value=False) and price=<the open prices>, unless your signals are shifted already.";

/* ---- OpenScript ---- */

interface Input { key: string; kind: string; label: string; default: unknown; min: number | null; max: number | null; step: number | null; options: unknown[] | null }

/** The compiler tags a value with its kind: ["n", 10], ["s", "SMA"], ["c", [255, 0, 0, 1]]. */
function plainDefault(value: unknown): string | number | boolean | null {
  const plain = Array.isArray(value) && typeof value[0] === "string" ? value[1] : value;
  return Array.isArray(plain) ? `rgba(${plain.join(", ")})` : ((plain as string | number | boolean | undefined) ?? null);
}

function compile(source: string): { ok: boolean; inputs: Input[]; plots: string[]; alerts: string[] } {
  const file = sourceFile("script", source);
  const bag = new DiagnosticBag();
  const checked = check(file, parse(file, bag), bag);
  const { program } = bag.hasErrors ? { program: null } : emit(file, checked, bag);
  if (!program || bag.hasErrors) return { ok: false, inputs: [], plots: [], alerts: [] };
  const titles = (rows: readonly object[]) => [...new Set(rows.map((r) => String((r as { title?: unknown }).title ?? "")).filter(Boolean))];
  return { ok: true, inputs: program.inputs as unknown as Input[], plots: titles(program.outputs.plots), alerts: titles(program.outputs.alerts) };
}

/* ---- Indicators ---- */

/** Studies of the OpenScript library that compute the same thing as a function of `openalgo.ta`. */
const SAME_STUDY: Record<string, string> = {
  accelerator_oscillator: "accelerator-oscillator-ac", adl: "accumulation-distribution-line-adl", adx: "average-directional-movement-index-adx", adxr: "average-directional-movement-index-rating-adxr",
  alligator: "williams-alligator", alma: "arnaud-legoux-moving-average-alma", apo: "absolute-price-oscillator-apo", aroon: "aroon-aroon", aroon_oscillator: "aroon-oscillator", atr: "average-true-range-atr",
  avgprice: "avgprice-average-price", awesome_oscillator: "awesome-oscillator-ao", bbands: "bollinger-bands-bbands", bbpercent: "bollinger-b", bbwidth: "bollinger-band-width-bbw", bop: "balance-of-power-bop",
  cci: "commodity-channel-index-cci", chaikin: "chaikin-s-volatility-cvi", chandelier_exit: "chandelier-exit", cho: "chaikin-a-d-oscillator-adosc", chop: "choppiness-index", ckstop: "chande-kroll-stop",
  cmf: "chaikin-money-flow-cmf", cmo: "chande-momentum-oscillator-cmo", coppock: "coppock-curve-coppock", correlation: "pearson-s-correlation-correlation", crsi: "connors-rsi-crsi",
  dema: "double-exponential-moving-average-dema", donchian: "donchian-channels-dchannel", dpo: "detrended-price-oscillator-dpo", dx: "directional-movement-index-dx", elderray: "elder-ray-index-eri",
  ema: "exponential-moving-average-ema", emv: "ease-of-movement-eom", fisher: "fisher-transform", force_index: "elder-s-force-index-efi", fractals: "williams-fractals", frama: "fractal-adaptive-moving-average-frama",
  gator_oscillator: "williams-gator-oscillator", highest: "highest-value-highest", hma: "hull-moving-average-hma", hv: "historical-volatility-hv", ichimoku: "ichimoku-cloud", kama: "kaufman-s-adaptive-moving-average-kama",
  keltner: "keltner-channel-kchannel", kst: "kst-oscillator-kst", kvo: "klinger-volume-oscillator-kvo", linreg: "linear-regression-linreg", lowest: "lowest-value-lowest", lrslope: "slope-linear-regression-slope",
  ma_envelopes: "ma-envelope-mae", macd: "moving-average-convergence-divergence-macd", massindex: "mass-index-massi", mcginley: "mcginley-dynamic-indicator-mgdi", median: "median", medprice: "medprice-median-price",
  mfi: "money-flow-index-mfi", midpoint: "midpoint-midpoint", midprice: "midprice-midpoint-price-over-period", mom: "momentum-mom", natr: "normalized-average-true-range", nvi: "negative-volume-index-nvi",
  obv: "on-balance-volume-obv", pivot_points: "pivot-points-classic", ppo: "percentage-price-oscillator-ppo", psar: "parabolic-sar", pvi: "positive-volume-index-pvi", pvt: "price-volume-trend-pvt",
  roc: "rate-of-change-roc", rocp: "rate-of-change-percentage-rocp", rocr: "rate-of-change-ratio-rocr", rsi: "relative-strength-index-rsi", rvi: "relative-vigor-index-rvgi", rvi_volatility: "relative-volatility-index-rvi",
  rvol: "relative-volume", rwi: "random-walk-index", sma: "simple-moving-average-sma", starc: "stoller-average-range-channel-starchannel", stc: "schaff-trend-cycle-stc", stdev: "standard-deviation-stddev",
  stochastic: "stochastic-oscillator-stoch", stochf: "stochastic-fast-stochf", stochrsi: "stochastic-rsi-stochrsi", supertrend: "supertrend", t3: "tillson-t3-moving-average-t3", tema: "triple-exponential-moving-average-tema",
  trima: "triangular-moving-average-trima", trix: "trix", true_range: "true-range", tsf: "time-series-forecast", tsi: "true-strength-index-tsi", typprice: "typprice-typical-price", ulcerindex: "ulcer-index-ui",
  ultimate_oscillator: "ultimate-oscillator-ultosc", variance: "variance-dispersion-or-spread-variance", vi: "vortex-indicator", vidya: "variable-index-dynamic-average-vidya", volosc: "volume-oscillator-vo",
  vroc: "volume-rate-of-change-vroc", vwap: "volume-weighted-average-price-vwap", vwma: "volume-weighted-moving-average-vwma", wclprice: "wclprice-weighted-close-price", williams_r: "williams-r-willr",
  wma: "weighted-moving-average-wma", zlema: "zero-lag-ema-zlema",
};

/** Functions built into OpenScript whose name differs from that in `openalgo.ta`. */
const SAME_BUILTIN: Record<string, string> = {
  adl: "ad", cho: "adOsc", bbands: "bollinger", bbwidth: "bbWidth", bbpercent: "bbPercent", williams_r: "williamsR", stochastic: "stoch", emv: "eom", rvol: "relativeVolume", kvo: "klinger",
  ultimate_oscillator: "ultimateOsc", awesome_oscillator: "awesomeOsc", rvi_volatility: "",
};

/** Other names people use. For a function of `openalgo.ta`, or for a study that only the library has. */
const OTHER_NAMES: Record<string, string> = {
  adl: "ad line, a/d line, accumulation distribution", adx: "average directional index, trend strength", ao: "", awesome_oscillator: "ao", accelerator_oscillator: "ac", alligator: "bill williams alligator",
  atr: "average true range", bbands: "bb, bollinger, bollinger band, bollinger bands", bbpercent: "%b, percent b, bollinger percent b", bbwidth: "bbw, bandwidth, bollinger width, bollinger bandwidth",
  cho: "chaikin oscillator, adosc", chaikin: "chaikin volatility", chop: "choppiness", ckstop: "chande kroll", crsi: "connors rsi", dmi: "directional movement, di+, di-, plus di, minus di", donchian: "dc, donchian channel, turtle",
  elderray: "elder ray, bull power, bear power", ema: "exponential moving average", emv: "eom, ease of movement", exrem: "remove repeated signals, excess removal", fractals: "bill williams fractals, fractal",
  force_index: "efi, elder force index", hma: "hull", hv: "historical volatility, realized volatility", ichimoku: "ichimoku cloud, kumo, tenkan, kijun", keltner: "kc, keltner channel, keltner channels", kvo: "klinger",
  linreg: "linear regression", ma_envelopes: "envelope, envelopes, moving average envelope", macd: "moving average convergence divergence", massindex: "mass index", mcginley: "mcginley dynamic",
  mfi: "money flow", mom: "momentum", obv: "on balance volume", pivot_points: "pivot, pivots, floor pivots, support and resistance, classic pivot points", psar: "sar, parabolic, parabolic sar", roc: "rate of change",
  rsi: "relative strength index", rvi: "relative vigor index", rvi_volatility: "relative volatility index", rvol: "relative volume", sma: "ma, moving average, simple moving average", stdev: "standard deviation, stddev, sd",
  stochastic: "stoch, slow stochastic, %k, %d", stochf: "fast stochastic", stochrsi: "stoch rsi, stochastic rsi", supertrend: "super trend, st", true_range: "tr", tsi: "true strength index", ulcerindex: "ulcer index, ui",
  ultimate_oscillator: "uo", vi: "vortex", volosc: "volume oscillator, vo", vwap: "volume weighted average price, anchored vwap", vwma: "volume weighted moving average", williams_r: "%r, willr, williams %r, wpr",
  wma: "weighted moving average", zlema: "zero lag ema", crossover: "cross above, crosses above", crossunder: "cross below, crosses below",
  "futures-profile": "market profile, tpo, volume profile, value area, poc, point of control", "ha-heikin-ashi": "heikin ashi, heiken ashi, heikinashi", "zig-zag": "zigzag, swing",
  "smc-structures-and-fvg": "smc, smart money concepts, order block, bos, choch", "fair-value-gap-fvg-scanner-v2": "fvg, fair value gap, imbalance", "wilder-s-moving-average-rma": "rma, smma, wilder",
  "volume-price-analysis-vpa": "vpa, vsa", "squeeze-momentum-squeeze": "squeeze, ttm squeeze", "ut-bot": "ut bot alerts", "vwap-bands-vwapbands": "vwap bands", "andrews-pitchfork-ap": "pitchfork",
  "candlestick-patterns": "candle patterns, engulfing, doji, hammer", "guppy-multiple-moving-average": "gmma, guppy", "darvas-box": "darvas", "linear-regression-linreg": "linear regression",
  "regression-channels-regchannel": "linear regression channel, regression channel", "options-levels": "max pain, oi levels", "options-context": "pcr, put call ratio",
};

const TITLES: Record<string, string> = {
  dema: "Double Exponential Moving Average", dx: "Directional Movement Index (DX)", frama: "Fractal Adaptive Moving Average", linregintercept: "Linear Regression Intercept", vi: "Vortex Indicator",
  midpoint: "Midpoint", midprice: "Midpoint Price", exrem: "Excess Removal", obv_smoothed: "On Balance Volume, smoothed", rvi_volatility: "Relative Volatility Index", uo_oscillator: "Ultimate Oscillator (second function)",
};

const PART_TITLE = /^(usage|usage example|parameters|returns|example|examples)$/i;

interface IndicatorDoc { shared?: true; title: string; page: string; text: string; parameters: Map<string, { type: string; default?: string; text: string }>; returns: string; example?: string; category: string }

/** The indicator pages of the docs, by function. */
async function indicatorDocs(): Promise<Map<string, IndicatorDoc>> {
  const found = new Map<string, IndicatorDoc>();
  for (const page of ["trend", "momentum", "volatility", "volume", "statistical", "hybrid", "utility"]) {
    const file = `${DOCS}/python/indicators/${page}.md`;
    const url = docsUrl(file)!;
    let head: Section | null = null;
    let parts: Record<string, { text: string; blocks: Block[] }> = {};
    const flush = () => {
      if (!head) return;
      const usage = parts["usage"]?.blocks ?? [];
      const example = parts["example"]?.blocks ?? [];
      const name = /\bta\.(\w+)\s*\(/.exec([...usage, ...example].map((b) => b.code).join("\n"))?.[1];
      if (!name || found.has(name)) return;
      const parameters: IndicatorDoc["parameters"] = new Map();
      for (const [, names, type, text] of (parts["parameters"]?.text ?? "").matchAll(/^\s*[*-]\s+\*\*([\w, ]+)\*\*\s*_?\(([^)]*)\)_?\s*:\s*(.*)$/gm)) {
        const given = /default\s*[=:]?\s*([^,]+)$/.exec(type!)?.[1]?.trim();
        for (const n of names!.split(",")) parameters.set(n.trim(), { type: type!.replace(/,?\s*default.*$/, "").trim(), ...(given ? { default: given } : {}), text: text!.trim() });
      }
      const code = example.find((b) => b.language === "python" && !refused(b.code) && !wrongExample("docs", file, b.code))?.code;
      const about: IndicatorDoc = {
        title: head.title, page: `${url}#${head.anchor}`, text: head.text.replace(/^\*\*Description\*\*:\s*/, ""), parameters,
        returns: (parts["returns"]?.text ?? "").replace(/^\s*[*-]\s+/gm, "").replace(/\*\*/g, "").trim(), ...(code ? { example: code } : {}), category: page === "utility" ? "Utility" : page[0]!.toUpperCase() + page.slice(1),
      };
      found.set(name, about);
      // One section can explain two functions, such as nvi and nvi_with_ema.
      for (const [, other] of usage.map((b) => b.code).join("\n").matchAll(/\bta\.(\w+)\s*\(/g)) {
        if (other === name || found.has(other!)) continue;
        about.shared = true;
        found.set(other!, { ...about, title: "" });
      }
    };
    for (const s of sectionsOf(await read("docs", file), docsLink(file))) {
      if (PART_TITLE.test(s.title)) {
        const key = s.title.toLowerCase().replace(/^usage example$|^examples$/, "example");
        parts[key] = { text: s.text, blocks: s.blocks };
        continue;
      }
      flush();
      head = s;
      parts = {};
      // On the utility page the parts are bold words, so text and code are told apart by the word above them.
      const chunks = s.text.split(/^\*\*(Usage|Parameters|Returns|Example)\*\*:?\s*$/m);
      if (chunks.length > 1) {
        head = { ...s, text: chunks[0]!.trim() };
        for (let i = 1; i < chunks.length; i += 2) parts[chunks[i]!.toLowerCase()] = { text: chunks[i + 1]!, blocks: [] };
        if (parts["usage"]) parts["usage"].blocks = s.blocks.slice(0, 1);
        if (parts["example"]) parts["example"].blocks = s.blocks.slice(1);
      }
    }
    flush();
  }
  return found;
}

/** `* **SMA** - Simple Moving Average` below "### Trend Indicators" of the README: the category of a function without a section. */
async function indicatorCategories(names: string[]): Promise<Map<string, string>> {
  const file = `${DOCS}/python/indicators/README.md`;
  const categories = new Map<string, string>();
  const special: Record<string, string> = { movingaverageenvelopes: "ma_envelopes", chandekrollstop: "ckstop", bollingerbands: "bbands" };
  // The list has no line for these.
  for (const name of ["accelerator_oscillator", "aroon_oscillator", "awesome_oscillator", "uo_oscillator"]) categories.set(name, "Oscillators");
  for (const name of ["linregangle", "linregintercept"]) categories.set(name, "Statistical");
  for (const s of sectionsOf(await read("docs", file))) {
    const category = /^(\w+) Indicators$|^(Oscillators)$|^(Utility) Functions$/.exec(s.title);
    if (!category) continue;
    for (const [, item] of s.text.matchAll(/^\s*[*-]\s+\*\*([^*]+)\*\*/gm)) {
      for (const part of item!.split(/\s*[/,]\s*/)) {
        const want = simple(part);
        const name = special[want] ?? names.find((n) => simple(n) === want || n === part.trim());
        if (name && !categories.has(name)) categories.set(name, category[1] ?? category[2] ?? category[3]!);
      }
    }
  }
  return categories;
}

const typeOf = (type: string) => (type ? { type: type.replace(/,?\s*(default|optional).*$/, "").replace(/^Union\[np\.ndarray, pd\.Series, list\]$/, "array-like") } : {});

/** Defaults as the docs and as Python write them. */
const sameDefault = (docs: string, library: string) => docs.replace(/["'`\\]/g, "") === library.replace(/["']/g, "") || Number(docs) === Number(library);

async function buildIndicators(facts: Facts, asOf: { docs: string; web: string }): Promise<void> {
  const files = new Map<string, unknown>();
  const docs = await indicatorDocs();
  const gaps: string[] = [];
  const names = facts.ta.map((f) => f.name);
  const described = [...docs.values()];
  checkCode(described.map((d) => d.example ?? ""), facts).forEach((c, i) => {
    if (!c.error && !c.wrong.length) return;
    gaps.push(`${described[i]!.page}: the example is wrong: ${c.error ?? c.wrong.join("; ")}`);
    delete described[i]!.example;
  });
  const strange = [...docs.keys()].filter((n) => !names.includes(n));
  if (strange.length) throw new Error(`the docs describe indicators that openalgo.ta does not have: ${strange.join(", ")}`);
  const categories = await indicatorCategories(names);
  const readme = docsUrl(`${DOCS}/python/indicators/README.md`)!;
  const catalog = JSON.parse(await read("web", "content/script/library/catalog.json")) as { slug: string; title: string; licence: string; category: string; placement: string }[];
  const slugs = new Set(catalog.map((c) => c.slug));
  const badTwin = Object.entries(SAME_STUDY).filter(([n, s]) => !names.includes(n) || !slugs.has(s));
  const badAlias = Object.keys(OTHER_NAMES).filter((n) => OTHER_NAMES[n] && !names.includes(n) && !slugs.has(n));
  if (badTwin.length || badAlias.length) throw new Error(`indicator tables are out of date: ${badTwin.join("; ")} ${badAlias.join(", ")}`);
  const otherNames = (key: string) => (OTHER_NAMES[key] ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  const builtins = await builtinStudies();
  const builtinOf = (name: string) => {
    const wanted = SAME_BUILTIN[name] ?? name;
    return builtins.find((b) => wanted !== "" && simple(b.name) === simple(wanted));
  };

  const python: IndicatorIndex = { asOf: asOf.docs, version: facts.version, rows: [] };
  for (const f of facts.ta) {
    if (f.error || f.missing.length || !f.result) throw new Error(`ta.${f.name} could not be called: ${f.error ?? `no test value for ${f.missing.join(", ")}`}`);
    if (f.result.some((r) => r.length !== 600)) throw new Error(`ta.${f.name} returned another number of values than bars`);
    const doc = docs.get(f.name);
    const own = readDoc(f.doc, f.params);
    for (const [name, p] of doc?.parameters ?? []) {
      const real = f.params.find((x) => x.name === name);
      if (!real && doc!.shared) continue;
      if (!real) gaps.push(`${doc!.page}: ta.${f.name} has no parameter ${name} (it has ${f.params.map((x) => x.name).join(", ")})`);
      else if (p.default && (real.default === null || !sameDefault(p.default, real.default))) gaps.push(`${doc!.page}: ta.${f.name} ${name} default ${p.default}, library ${real.default ?? "required"}`);
      else if (!p.default && real.default !== null && !/optional/i.test(p.type)) gaps.push(`${doc!.page}: ta.${f.name} ${name} is shown without its default ${real.default}`);
    }
    const title = TITLES[f.name] ?? (doc?.title || own.text.split("\n")[0]!).replace(/\s*\(alias.*\)|\s+System.*|\s+-\s.*|:.*/g, "").replace(/\s*\([A-Z0-9_]+\)$/, "").replace(/\.$/, "").trim();
    const helper = f.result.every((r) => r.type === "ndarray");
    const optional = f.setting !== undefined;
    const outputs = f.outputs.length === 1 || optional ? [f.name] : f.outputs;
    const given = f.params.filter((p) => p.default === null).map((p) => FRAME[p.name] ?? p.name);
    const chosen = f.params.filter((p) => p.default !== null && p.default !== "None").map((p) => `${p.name}=${p.default}`);
    const required = f.params.filter((p) => p.default === null && !FRAME[p.name]);
    const tried = required.filter((p) => /^(?:period|length)$/.test(p.name)).map((p) => `${p.name} 14`).join(", ");
    const twin = SAME_STUDY[f.name];
    const warnings = [
      ...[...new Set(Object.values(f.ahead))].map((why) => {
        const which = f.outputs.length > 1 ? Object.keys(f.ahead).filter((o) => f.ahead[o] === why).join(" and ") : f.name;
        return `Looks ahead: ${which} uses later bars (${why}). Do not use it as a signal on its own bar in a backtest.`;
      }),
      ...(f.name === "supertrend" ? ["direction is -1 in an uptrend and 1 in a downtrend."] : []),
      ...(f.name === "psar" ? ["trend is 1 while long and -1 while short, the opposite sign of the direction of supertrend."] : []),
      ...(helper ? ["Always returns a plain NumPy array, also for a pandas Series. Wrap it in pd.Series(result, index=df.index) when you need the index."] : []),
      ...(f.notes ? [f.notes] : []),
    ];
    const entry: PythonIndicator = {
      name: `ta.${f.name}`,
      title,
      category: doc?.category ?? categories.get(f.name) ?? "Other",
      signature: `ta.${f.name}${f.call}`,
      text: doc?.text || own.text,
      parameters: f.params.map((p) => ({
        name: p.name,
        ...(p.default !== null ? { default: p.default } : { required: true as const }),
        ...typeOf(doc?.parameters.get(p.name)?.type || own.about.get(p.name)?.type || p.type),
        ...(doc?.parameters.get(p.name)?.text || own.about.get(p.name)?.text ? { text: doc?.parameters.get(p.name)?.text || own.about.get(p.name)!.text } : {}),
      })),
      // Without a default the test took 14, and the answer says so.
      returns: outputs.map((name, i) => ({ name, values: f.result![i]!.kind === "bool" ? "True or False per bar" : "one number per bar", emptyBars: f.result![i]!.empty, ...(tried && f.result![i]!.empty ? { emptyBarsWith: tried } : {}) })),
      ...(f.setting ? { returnsMore: `With ${f.setting} it returns a tuple in this order: (${f.outputs.join(", ")}).` } : {}),
      warnings,
      call: `${required.length ? `# ${required.map((p) => p.name).join(", ")}: your own values\n` : ""}${outputs.join(", ")} = ta.${f.name}(${[...given, ...chosen].join(", ")})`,
      ...(doc?.example ? { example: readKeyFromEnvironment(doc.example, "python").slice(0, 2500) } : {}),
      page: doc?.page ?? readme,
      ...(doc ? {} : { undocumented: true as const }),
      ...(twin ? { twin } : {}),
      ...(builtinOf(f.name) ? { builtin: builtinOf(f.name)!.name } : {}),
    };
    files.set(`python/${simple(f.name)}.json`, entry);
    const aliases = otherNames(f.name);
    const heads = words(`${f.name.replaceAll("_", " ")} ${title}`);
    python.rows.push({ key: simple(f.name), name: f.name, title, category: entry.category, text: short(entry.text, 130), aliases, ...(twin ? { twin } : {}), heads: wordList(heads), words: wordList(words(`${aliases.join(" ")} ${entry.category} ${entry.text}`).slice(0, 30)) });
  }

  const openscript: IndicatorIndex = { asOf: asOf.web, version: LANGUAGE_VERSION, rows: [], builtins: [] };
  const licences = new Map<string, number>();
  for (const c of catalog) {
    const about = JSON.parse(await read("web", `content/script/library/indicators/${c.slug}.json`)) as {
      title: string; summary: string; description: string; howToRead?: string; settings: { key: string; label: string; description: string }[]; deviation?: string;
    };
    const source = await read("web", `content/script/library/indicators/${c.slug}.oscript`);
    if (!/^\/\/ This source code is subject to the terms of the Mozilla Public License 2\.0/.test(source)) throw new Error(`${c.slug}: no MPL-2.0 line at the top of its source`);
    const compiled = compile(source);
    if (!compiled.ok) throw new Error(`${c.slug} does not compile with the installed openalgo-script`);
    licences.set(c.licence, (licences.get(c.licence) ?? 0) + 1);
    const twinName = Object.entries(SAME_STUDY).find(([, s]) => s === c.slug)?.[0];
    const builtin = twinName ? builtinOf(twinName) : undefined;
    const title = noPictures(about.title);
    const inputs: LibraryStudy["inputs"] = compiled.inputs.map((i) => {
      const text = about.settings.find((s) => s.key === i.key)?.description;
      return {
        key: i.key,
        label: i.label,
        default: plainDefault(i.default),
        ...(i.min !== null ? { min: i.min } : {}),
        ...(i.max !== null ? { max: i.max } : {}),
        ...(i.options ? { options: i.options.map((o) => String(plainDefault(o))) } : {}),
        ...(text ? { text } : {}),
      };
    });
    let room = INPUTS_ROOM;
    const fits = inputs.filter((i) => (room -= JSON.stringify(i).length) > 0);
    const entry: LibraryStudy = {
      slug: c.slug,
      title,
      category: c.category,
      placement: c.placement === "onchart" ? "on the price chart" : "in its own pane",
      summary: about.summary,
      text: about.description,
      ...(about.howToRead ? { howToRead: about.howToRead } : {}),
      ...(about.deviation ? { deviation: about.deviation } : {}),
      inputs: fits,
      ...(fits.length < inputs.length ? { moreInputs: inputs.length - fits.length } : {}),
      plots: compiled.plots,
      alerts: compiled.alerts,
      page: `https://openalgo.in/script/library/${c.slug}`,
      sourceFile: `https://openalgo.in/script/library/src/${c.slug}.oscript`,
      licence: "MPL-2.0",
      original: c.licence === "OWN" ? "OpenAlgo" : c.licence,
      ...(source.length <= SOURCE_ROOM ? { source: source.trim() } : { sourceSize: source.length }),
      ...(twinName ? { twin: twinName } : {}),
      ...(builtin ? { builtin: builtin.name } : {}),
    };
    files.set(`openscript/${c.slug}.json`, entry);
    const short3 = /\(([A-Za-z0-9 %]{1,12})\)/.exec(about.title)?.[1];
    const aliases = [...new Set([...otherNames(c.slug), ...(twinName ? [twinName, ...otherNames(twinName)] : []), ...(short3 ? [short3.toLowerCase()] : [])])];
    const heads = words(`${title} ${c.slug.replaceAll("-", " ")}`);
    openscript.rows.push({ key: c.slug, name: c.slug, title, category: c.category, text: short(about.summary, 130), aliases, ...(twinName ? { twin: twinName } : {}), heads: wordList(heads), words: wordList(words(`${aliases.join(" ")} ${c.category} ${about.summary}`).slice(0, 24)) });
  }
  for (const b of builtins) {
    files.set(`builtin/${simple(b.name)}.json`, b);
    const twinName = names.find((n) => builtinOf(n) === b);
    openscript.builtins!.push({ key: simple(b.name), name: b.name, aliases: [...new Set([...(twinName ? [twinName, ...otherNames(twinName)] : [])])], ...(b.planned ? { planned: true as const } : {}) });
  }
  files.set("python.json", python);
  files.set("openscript.json", openscript);
  await writeFolder("indicators", files);
  console.log(`  python ${python.rows.length} (${docs.size} with a section in the docs), openscript ${openscript.rows.length} (originals ${[...licences].map(([l, n]) => `${l} ${n}`).join(", ")}), built in ${builtins.length}`);
  if (gaps.length) console.log(`  docs and library differ in ${gaps.length} parameters (the library is used)${process.argv.includes("--list") ? `\n    ${gaps.join("\n    ")}` : ""}`);
}

/** Longer sources are linked and not returned, so that an answer stays readable. */
const SOURCE_ROOM = 11_000;
/** Characters for the inputs of a study. A few have more than a hundred. */
const INPUTS_ROOM = 12_000;

/** How the price columns of `client.history` fill the parameters of an indicator. */
const FRAME: Record<string, string> = {
  data: 'df["close"]', close: 'df["close"]', high: 'df["high"]', low: 'df["low"]', open: 'df["open"]', open_: 'df["open"]', open_prices: 'df["open"]', volume: 'df["volume"]', source: 'df["close"]',
};

const LANGUAGE_VERSION = (JSON.parse(await read("web", "public/script/reference-v1.json")) as { version: string }).version;

/** The indicator functions built into OpenScript, from the language reference of the website. */
async function builtinStudies(): Promise<BuiltinStudy[]> {
  const page = await read("web", "content/script/reference/technical-analysis.md");
  const reference = JSON.parse(await read("web", "public/script/reference-v1.json")) as { html: Record<string, string> };
  return [...page.matchAll(/^\{\{entry: (\w+)\(\)\}\}$/gm)].map(([, name]) => {
    const html = reference.html[`fn_${name}`];
    if (!html) {
      // The reference holds only what works. The page names the planned functions and says what they will do.
      const text = new RegExp(`\\{\\{entry: ${name}\\(\\)\\}\\}\\s+([^\\n]+)`).exec(page)?.[1] ?? "";
      if (!/\bwill\b/.test(text)) throw new Error(`the language reference has no ${name}() and the page does not call it planned`);
      return { name: `${name}()`, text: text.replace(/\[\[([^\]]+)\]\]/g, "`$1`"), parameters: [], returns: "", page: `https://openalgo.in/script/reference/technical-analysis#${name}`, planned: true as const };
    }
    const strip = (part: string | undefined) => htmlToMarkdown(part ?? "").replace(/^```\w*\n|\n```$/g, "").replace(/\s+/g, " ").trim();
    const signature = strip(/<div class="osd-signature[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1]).replace(/^``` ?\w*|```$/g, "").trim();
    if (!signature) throw new Error(`${name}() has no signature in the language reference`);
    return {
      name: `${name}()`,
      signature,
      text: strip(/<div class="orv-part orv-desc">([\s\S]*?)<\/div>/.exec(html)?.[1]),
      parameters: [...html.matchAll(/<code class="orv-arg-name">([^<]*)<\/code>([\s\S]*?)<\/dd>/g)].map(([, n, rest]) => {
        const fallback = /Default <code>([^<]*)<\/code>/.exec(rest!)?.[1];
        return { name: n!, ...(fallback ? { default: strip(fallback) } : {}), text: strip(/<dd>([\s\S]*)$/.exec(rest!)?.[1]) };
      }),
      returns: strip(/<h3 class="orv-h">Returns<\/h3>([\s\S]*?)<\/section>/.exec(html)?.[1]),
      page: `https://openalgo.in${/class="orv-guide" href="([^"]+)"/.exec(html)?.[1] ?? "/script/reference/technical-analysis"}`,
    };
  });
}

/* ---- Release notes ---- */

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** "20th December 2026" as "2026-12-20". */
function dateIn(text: string): string | null {
  const found = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(20\d\d)\b/i.exec(text);
  if (!found) return null;
  return `${found[3]}-${String(MONTHS.indexOf(found[2]!.toLowerCase()) + 1).padStart(2, "0")}-${found[1]!.padStart(2, "0")}`;
}

const byVersion = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number)) as [number[], number[]];
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};

/** Commit names help developers of OpenAlgo and not its users; names of people do not belong here at all. */
const publicPoint = (text: string) =>
  text
    .replace(/\s*\\+(?=\s|$)/g, "")
    .replace(/\s*\(([^()]*(?:`[0-9a-f]{7,12}`|#\d+|@[\w-]+)[^()]*)\)/gi, (_, inside: string) => {
      const rest = inside.replace(/`[0-9a-f]{7,12}`|(?:PR |issue )?#\d+|@[\w-]+/gi, "").replace(/^[\s,;+·]+|[\s,;+·]+$/g, "").replace(/(?:[,;]\s*){2,}/g, ", ");
      return rest.replace(/\b(?:commits?|follow-?ups?|and|by|see|closes|fixes|thanks|to|PRs?|issues?)\b|[^a-z]/gi, "").length < 12 ? "" : ` (${rest.trim()})`;
    })
    .replace(/(?:(?:,|;| in| from| by| as| its| the| with|commits?) )*(?:`[0-9a-f]{7,12}`(?:\s*(?:,|and|&|\+|[—–-]|to)(?=\s))*\s*)+/g, " ")
    .replace(/\bpaper[- ]trading\b/gi, "sandbox trading")
    .replace(/\s*(?:[-,(]\s*)?(?:thanks to|contributed by|by)\s+\[?@[\w-]+\]?(?:\([^)]*\))?\)?/gi, "")
    .replace(/\s*\(?\[?@[A-Za-z][\w-]{2,}\]?(?:\(https:\/\/github[^)]*\))?\)?/g, "")
    .replace(/\*\*/g, "")
    .replace(/ +([.,:;])/g, "$1")
    .trim();

async function buildReleases(asOf: string, facts: Facts): Promise<void> {
  const files = new Map<string, unknown>();
  const releases: Release[] = [];
  for (const file of await list("docs", "change-log/release", ".md")) {
    const version = /version-(\d+(?:\.\d+)+)-/.exec(file)?.[1];
    if (!version) continue;
    const page = docsUrl(file);
    if (!page) throw new Error(`no address for ${file}`);
    const lines = cleanMarkdown(await read("docs", file), docsLink(file)).split("\n");
    const points: Release["points"] = [];
    let section = "Overview";
    let skip = false;
    let summary = "";
    const date = dateIn(lines.slice(0, 14).join("\n"));
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || /^#\s/.test(line) || (dateIn(line) && line.length < 45)) continue;
      const heading = /^#{2,6}\s+(.*)$/.exec(line)?.[1] ?? /^\*\*([^*]{2,90}?):?\*\*:?$/.exec(line)?.[1] ?? /^([A-Z][^.*|`]{2,40}):$/.exec(line)?.[1];
      if (heading) {
        section = publicPoint(heading).replace(/:$/, "");
        skip = /^(contributors?|new contributors?|links?|full changelog|credits|thanks|acknowledge?ments?|repository|resources|useful links)\b/i.test(section);
        continue;
      }
      if (skip || /full changelog|github\.com\/marketcalls\/openalgo\/compare/i.test(line) || /^(\*{3}|---)$/.test(line)) continue;
      const bullet = /^(?:[*+-]|\d+\.)\s+(.*)$/.exec(line)?.[1];
      const text = publicPoint(bullet ?? line);
      // A renaming of words in the docs is no news, and it would repeat the old word.
      if (!/[a-z]{3}/i.test(text) || (/paper[- ]trading/i.test(line) && /renam|not paper/i.test(line))) continue;
      if (!summary && !bullet && text.length > 40) {
        summary = text;
        continue;
      }
      // An indented bullet and a wrapped line go on with the point above.
      const deeper = /^\s{2,}/.test(raw) && points.length > 0;
      if (deeper || (!bullet && points.length && points.at(-1)!.section === section && !/[.:!]$/.test(points.at(-1)!.text))) points.at(-1)!.text += `${bullet ? "; " : " "}${text}`;
      else points.push({ section, text });
    }
    if (!points.length && !summary) throw new Error(`${file}: nothing found`);
    releases.push({ product: "OpenAlgo", version, date, summary: summary || short(points.map((p) => p.text).join(" "), 300), points, page });
  }
  releases.sort((a, b) => byVersion(a.version, b.version));
  if (releases.length < 87) throw new Error(`only ${releases.length} release pages`);

  const rows: ReleaseRow[] = releases.map((r) => ({ product: r.product, version: r.version, date: r.date, headline: short(r.summary, 170), page: r.page }));
  const latest = releases[0]!;
  const sdk = await pythonNews();
  const index: ReleaseIndex = {
    asOf, latest: latest.version, rows, sdk: { version: facts.version, news: sdk },
    undated: releases.filter((r) => !r.date).map((r) => r.version),
  };
  files.set("index.json", index);
  for (const r of releases) files.set(`${r.version}.json`, r);

  // Word search without reading every release: for each word the releases and points that have it.
  const shards = new Map<string, Record<string, [number, number][]>>();
  releases.forEach((r, i) => {
    [r.summary, ...r.points.map((p) => `${p.section} ${p.text}`)].forEach((text, j) => {
      for (const word of words(text)) {
        if (word.length > 24) continue;
        const shard = shards.get(word[0]!) ?? {};
        shards.set(word[0]!, shard);
        (Object.hasOwn(shard, word) ? shard[word]! : (shard[word] = [])).push([i, j]);
      }
    });
  });
  for (const [first, shard] of shards) files.set(`words/${first}.json`, shard);
  await writeFolder("releases", files);
  console.log(`  ${releases.length} versions, latest ${latest.version} of ${latest.date}, ${releases.reduce((n, r) => n + r.points.length, 0)} points, without date: ${index.undated.join(", ")}; Python library: ${sdk.length} notes`);
}

/** "new in SDK 2.3.0" and the like, which the Python pages say and the release pages do not. */
async function pythonNews(): Promise<ReleaseIndex["sdk"]["news"]> {
  const news: ReleaseIndex["sdk"]["news"] = [];
  for (const file of await list("docs", `${DOCS}/python`, ".md")) {
    const page = docsUrl(file);
    if (!page) continue;
    const seen = new Set<string>();
    for (const s of sectionsOf(await read("docs", file), docsLink(file))) {
      for (const sentence of s.text.replace(/\s*\n\s*(?![|*-])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z`])/)) {
        const version = /\b(?:new in|added in|adds?|since|from|need(?:s|ed)?|requires?|needs? (?:the )?)\s*(?:the |Python )?\**(?:openalgo|SDK|version|openalgo Python library)?\**\s*(?:SDK |version )?\**(2\.\d+\.\d+)\b/i.exec(sentence)?.[1] ?? /\b(?:SDK|openalgo)\s+\**(2\.\d+\.\d+)\**\s+(?:adds|added|or newer|or later)/i.exec(sentence)?.[1];
        const text = sentence.replace(/^\s*[|*-]\s*/, "").replace(/\*\*|\*(?=New in)/g, "").trim();
        if (!version || text.length < 25 || seen.has(text)) continue;
        seen.add(text);
        news.push({ version, text: short(text, 330), page: s.trail.length > 1 ? `${page}#${s.anchor}` : page });
      }
    }
  }
  return news.sort((a, b) => byVersion(a.version, b.version));
}

/* ---- What Python is asked ---- */

/** Prints the facts about the installed library as JSON. It makes no network call. */
const ASK_LIBRARY = String.raw`
import contextlib, enum, inspect, io, json, re, sys, warnings
warnings.filterwarnings("ignore")
import numpy as np
import pandas as pd
import openalgo
import openalgo.backtest as bt
from openalgo import Strategy, api, ta
from openalgo.indicators.causality import causality


def text_of(thing):
    return inspect.getdoc(thing) or ""


def plain(value):
    if value is inspect.Parameter.empty:
        return None
    if isinstance(value, enum.Enum):
        return repr(value.value)
    if callable(value) and hasattr(value, "__name__"):
        return value.__name__
    return repr(value)


def annotation(p):
    if p.annotation is inspect.Parameter.empty:
        return ""
    a = p.annotation if isinstance(p.annotation, str) else inspect.formatannotation(p.annotation)
    return a.replace("typing.", "").replace("pandas.", "pd.").replace("numpy.", "np.").replace("openalgo.backtest.", "bt.").strip("'")


def signature(thing):
    try:
        sig = inspect.signature(thing)
    except (TypeError, ValueError):
        return None
    params, shown, star = [], [], False
    for p in sig.parameters.values():
        if p.name == "self":
            continue
        if p.kind is p.KEYWORD_ONLY and not star:
            shown.append("*")
            star = True
        if p.kind is p.VAR_POSITIONAL:
            star = True
        name = {p.VAR_POSITIONAL: "*", p.VAR_KEYWORD: "**"}.get(p.kind, "") + p.name
        default = plain(p.default)
        shown.append(name if default is None else f"{name}={default}")
        params.append({"name": name, "type": annotation(p), "default": default})
    return {"call": "(" + ", ".join(shown) + ")", "params": params}


def entry(name, thing, kind=None):
    value = {"name": name, "doc": text_of(thing)}
    sig = signature(thing) if callable(thing) and not isinstance(thing, property) else None
    if sig:
        value.update(sig)
    value["kind"] = kind or ("class" if inspect.isclass(thing) else "function" if callable(thing) else "value")
    return value


def members(name, cls):
    rows = []
    for key, raw in inspect.getmembers_static(cls):
        if key.startswith("_"):
            continue
        thing = raw.__func__ if isinstance(raw, (staticmethod, classmethod)) else raw
        if isinstance(thing, property) or type(thing).__name__ == "cached_property":
            rows.append(entry(f"{name}.{key}", thing if isinstance(thing, property) else thing.func, "property") | {"call": None, "params": []})
        elif callable(thing):
            rows.append(entry(f"{name}.{key}", thing, "method"))
        else:
            rows.append({"name": f"{name}.{key}", "doc": "", "kind": "setting", "default": plain(thing)})
    return rows


out = {"version": openalgo.__version__}
out["client"] = {
    "constructor": entry("api", api) | (signature(api.__init__) or {}),
    "methods": [entry(n, m, "method") for n, m in inspect.getmembers(api, callable) if not n.startswith("_")],
}
out["webhook"] = [entry(n, m, "method") for n, m in inspect.getmembers(Strategy, callable) if not n.startswith("_")]

rows = []
for name in sorted(set(dir(bt))):
    if name.startswith("_"):
        continue
    thing = getattr(bt, name)
    if inspect.ismodule(thing):
        rows.append({"name": f"bt.{name}", "doc": text_of(thing), "kind": "module"})
        for key in sorted(getattr(thing, "__all__", [])):
            value = getattr(thing, key)
            if callable(value):
                rows.append(entry(f"bt.{name}.{key}", value))
        continue
    rows.append(entry(f"bt.{name}", thing))
    if inspect.isclass(thing) and not issubclass(thing, Exception):
        rows += members(f"bt.{name}", thing)

# These three hand their own arguments on, so the inner function has the real names and defaults.
from openalgo.backtest import _optimize, _robust
from openalgo.backtest._robust import _walk_forward
for name, inner in (("optimize", _optimize.optimize), ("walk_forward", _walk_forward.walk_forward), ("robustness", _robust.robustness)):
    row = next(r for r in rows if r["name"] == f"bt.{name}")
    row.update(signature(inner))
    row["doc"] += "\n\nBesides its own parameters it takes every argument of bt.backtest (capital=, start=, end= and so on) and a range for each strategy parameter, such as fast=range(5, 30, 5)."
out["bt"] = rows

# Indicators: the signature, and one call with made-up bars that shows what comes back.
n = 600
rng = np.random.default_rng(7)
index = pd.date_range("2026-01-05 09:15", periods=n, freq="5min", tz="Asia/Kolkata")
close = pd.Series(100 + np.cumsum(rng.normal(0, 0.4, n)), index=index)
open_ = close.shift(1).fillna(100.0)
spread = pd.Series(rng.uniform(0.1, 0.6, n), index=index)
high, low = pd.concat([open_, close], axis=1).max(axis=1) + spread, pd.concat([open_, close], axis=1).min(axis=1) - spread
volume = pd.Series(rng.integers(1000, 9000, n).astype(float), index=index)
known = {
    "open": open_, "open_": open_, "open_prices": open_, "high": high, "low": low, "close": close, "volume": volume, "data": close, "source": close,
    "series": close, "price": close, "x": close, "asset": close, "market": high, "benchmark": high, "data1": close, "data2": open_, "series1": close, "series2": open_,
    "expr": close > close.shift(1), "array": close, "primary": close > open_, "secondary": close < open_, "signal": close > open_, "signals": close > open_,
    "condition": close > open_, "length": 14, "period": 14, "primary_signals": close > open_, "secondary_signals": close < open_, "timestamp": index, "index": index,
}
causal = causality()


def shape(value):
    parts = value if isinstance(value, tuple) else (value,)
    result = []
    for part in parts:
        a = np.asarray(part)
        kind = "bool" if a.dtype == bool else "number"
        empty = int(np.argmax(~np.isnan(a.astype(float)))) if a.dtype != bool and a.ndim == 1 and len(a) == n and not np.isnan(a.astype(float)).all() else 0
        result.append({"type": type(part).__name__, "kind": kind, "length": int(a.size), "empty": empty})
    return result


indicators = []
for name, method in inspect.getmembers(ta, callable):
    if name.startswith("_"):
        continue
    row = entry(name, method)
    args = {}
    for p in row["params"]:
        if p["default"] is None and not p["name"].startswith("*"):
            args[p["name"]] = known[p["name"]] if p["name"] in known else None
    row["missing"] = [k for k, v in args.items() if v is None]
    if not row["missing"]:
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                row["lines"] = method(**args)
            row["result"] = shape(row["lines"])
        except Exception as e:
            row["error"] = f"{type(e).__name__}: {e}"
    about = causal[name]
    row["outputs"] = list(about["outputs"])
    row["ahead"] = about["non_causal"]
    row["notes"] = about["notes"] or ""
    if len(row["outputs"]) > len(row.get("result", [])):
        # Some give more lines with another setting. The call proves how many, and that the bands lie around the line.
        setting = {"psar": {"return_trend": True}, "ulcerindex": {"return_signal": True}, "variance": {"return_components": True}, "obv_smoothed": {"ma_type": "SMA + Bollinger Bands"}}[name]
        lines = method(**args, **setting)
        assert len(lines) == len(row["outputs"]), name
        row["lines"] = lines
        row["setting"] = ", ".join(f"{k}={v!r}" for k, v in setting.items())
    indicators.append(row)

# The library names its outputs in a list of its own. These relations prove the order; a wrong name stops the build.
by_name = {r["name"]: r for r in indicators}
# Its list calls the lines of this one (obv_smoothed, bb_upper, bb_lower), which the values contradict.
by_name["obv_smoothed"]["outputs"] = ["upper", "middle", "lower"]


def line(name, output):
    row = by_name[name]
    lines = row["lines"] if isinstance(row["lines"], tuple) else (row["lines"],)
    return np.nan_to_num(np.asarray(lines[row["outputs"].index(output)], dtype=float)[120:])


def same(a, b):
    return np.allclose(a, b, rtol=1e-6, atol=1e-6)


for name in ("bbands", "keltner", "donchian", "starc", "ma_envelopes", "obv_smoothed"):
    assert (line(name, "upper") >= line(name, "middle")).all() and (line(name, "middle") >= line(name, "lower")).all(), name
assert (line("median_bands", "upper") >= line("median_bands", "median")).all() and (line("median_bands", "median") >= line("median_bands", "lower")).all()
for name, first in (("macd", "macd"), ("ppo", "ppo")):
    assert same(line(name, "histogram"), line(name, first) - line(name, "signal")), name
high_line, low_line = (np.asarray(x)[120:] for x in ta.aroon(high, low, 14))
assert same(high_line - low_line, line("aroon_oscillator", "value")), "aroon"
assert (line("elderray", "bull_power") >= line("elderray", "bear_power")).all()
assert same(line("adx", "plus_di"), line("dmi", "plus_di")) and same(line("adx", "minus_di"), line("dmi", "minus_di"))
assert same(line("fisher", "trigger")[1:], line("fisher", "fisher")[:-1])
assert (line("pivot_points", "r3") >= line("pivot_points", "r1")).all() and (line("pivot_points", "r1") >= line("pivot_points", "pivot")).all() and (line("pivot_points", "s1") >= line("pivot_points", "s3")).all()
top = lambda k: high.rolling(k).max()
bottom = lambda k: low.rolling(k).min()
assert same(line("ichimoku", "conversion_line"), ((top(9) + bottom(9)) / 2)[120:]) and same(line("ichimoku", "base_line"), ((top(26) + bottom(26)) / 2)[120:])
for name, first, alone in (("nvi_with_ema", "nvi", "nvi"), ("pvi_with_signal", "pvi", "pvi")):
    assert same(line(name, first), line(alone, "value")), name
d = pd.Series(line("stochastic", "k")).rolling(3).mean()
assert same(line("stochastic", "d")[5:], d[5:]), "stochastic"
climb = pd.Series(np.linspace(100, 200, 200))
for method in (ta.dmi, ta.vi, ta.rwi):
    first, second = method(climb + 0.5, climb - 0.5, climb)
    assert np.asarray(first)[150] > np.asarray(second)[150], "the line of rising prices comes first"
for row in indicators:
    row.pop("lines", None)
out["ta"] = indicators

# Which sign means what, taken from bars that only rise and then only fall.
up = pd.Series(np.concatenate([np.linspace(100, 200, 100), np.linspace(200, 100, 100)]))
line, direction = ta.supertrend(up + 0.5, up - 0.5, up)
out["supertrend"] = {"rising": float(np.asarray(direction)[90]), "falling": float(np.asarray(direction)[190])}
print(json.dumps(out, default=str))
`;

/** Reads Python examples without running them and compares every OpenAlgo call with the installed library. */
const CHECK_CODE = String.raw`
import ast, builtins, inspect, json, sys
import openalgo
import openalgo.backtest as bt
from openalgo import api, ta

given = json.load(open(sys.argv[1]))
outputs = given["outputs"]
BUILTINS = set(dir(builtins)) | {"__file__", "__name__", "display"}


def accepts(function, call, bound=False):
    """What is wrong with the arguments of a call, or None."""
    try:
        sig = inspect.signature(function)
    except (TypeError, ValueError):
        return None
    if any(isinstance(a, ast.Starred) for a in call.args) or any(k.arg is None for k in call.keywords):
        return None
    try:
        sig.bind(*([None] * (len(call.args) + (1 if bound else 0))), **{k.arg: None for k in call.keywords})
    except TypeError as e:
        return str(e)


def dotted(node):
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    return [node.id, *reversed(parts)] if isinstance(node, ast.Name) else []


def names(tree):
    made, used = set(), []
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            made.add(node.id) if isinstance(node.ctx, (ast.Store, ast.Del)) else used.append(node.id)
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            made.add(node.name)
        elif isinstance(node, ast.arg):
            made.add(node.arg)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            made.add(node.name)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            made |= {(a.asname or a.name).split(".")[0] for a in node.names}
        elif isinstance(node, (ast.Global, ast.Nonlocal)):
            made |= set(node.names)
        elif isinstance(node, (ast.MatchAs, ast.MatchStar)) and node.name:
            made.add(node.name)
    return made, [n for n in dict.fromkeys(used) if n not in made and n not in BUILTINS]


def look(code):
    if not code:
        return {"error": None, "wrong": [], "undefined": []}
    try:
        tree = ast.parse(code)
    except SyntaxError as e:
        return {"error": f"line {e.lineno}: {e.msg}", "wrong": [], "undefined": []}
    made, missing = names(tree)
    clients, modules, wrong = set(), {}, []
    if "client" in missing:
        clients.add("client")
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module == "openalgo":
            for a in node.names:
                if not hasattr(openalgo, a.name) and a.name != "backtest":
                    wrong.append(f"openalgo has no {a.name}")
                if a.name in ("ta", "backtest"):
                    modules[a.asname or a.name] = ta if a.name == "ta" else bt
        if isinstance(node, ast.Import):
            for a in node.names:
                if a.name == "openalgo.backtest" and a.asname:
                    modules[a.asname] = bt
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and dotted(node.value.func)[-1:] == ["api"]:
            clients |= {t.id for t in node.targets if isinstance(t, ast.Name)}
            if dotted(node.value.func)[0] in ("api", "openalgo"):
                fault = accepts(api, node.value)
                if fault:
                    wrong.append(f"api(): {fault}")
    if "ta" in missing:
        modules["ta"] = ta
    if "bt" in missing:
        modules["bt"] = bt
    traded = {n.name for n in ast.walk(tree) if isinstance(n, ast.ClassDef) and any(dotted(b)[-1:] == ["Strategy"] for b in n.bases)}
    for owner in ast.walk(tree):
        if isinstance(owner, ast.ClassDef) and owner.name in traded:
            for node in ast.walk(owner):
                if isinstance(node, ast.Call) and len(dotted(node.func)) == 2 and dotted(node.func)[0] == "self":
                    method = getattr(bt.Strategy, dotted(node.func)[1], None)
                    fault = callable(method) and accepts(method, node, True)
                    if fault:
                        wrong.append(f"self.{dotted(node.func)[1]}: {fault}")
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute):
            path = dotted(node)
            if path and path[0] in modules:
                thing = modules[path[0]]
                for part in path[1:]:
                    if not hasattr(thing, part):
                        wrong.append(f"{'.'.join(path)} does not exist")
                        break
                    thing = getattr(thing, part)
            elif len(path) >= 2 and path[0] in clients and not hasattr(api, path[1]) and path[1] not in ("api_key", "host", "base_url", "headers", "ws_url", "timeout"):
                wrong.append(f"client.{path[1]} does not exist")
        if isinstance(node, ast.Call):
            path = dotted(node.func)
            if len(path) == 2 and path[0] in clients and hasattr(api, path[1]):
                fault = accepts(getattr(api, path[1]), node, True)
            elif len(path) >= 2 and path[0] in modules:
                thing = modules[path[0]]
                for part in path[1:]:
                    thing = getattr(thing, part, None)
                fault = accepts(thing, node) if callable(thing) and not inspect.isclass(thing) else None
            else:
                fault = None
            if fault:
                wrong.append(f"{'.'.join(path)}: {fault}")
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and isinstance(node.targets[0], ast.Tuple):
            path = dotted(node.value.func)
            if len(path) == 2 and modules.get(path[0]) is ta and path[1] in outputs:
                real, given_names = outputs[path[1]], [ast.unparse(t).lower() for t in node.targets[0].elts]
                for i, named in enumerate(given_names):
                    for side in ("upper", "lower"):
                        if side in named and any(side in r for r in real) and side not in real[min(i, len(real) - 1)]:
                            wrong.append(f"{'.'.join(path)} returns ({', '.join(real)}), not ({', '.join(given_names)})")
    return {"error": None, "wrong": sorted(set(wrong)), "undefined": missing}


print(json.dumps([look(c) for c in given["codes"]]))
`;

if (import.meta.main) {
  const facts = python<Facts>(ASK_LIBRARY);
  if (facts.supertrend.rising !== -1 || facts.supertrend.falling !== 1) throw new Error("the direction of ta.supertrend changed its sign");
  const docs = committed(SOURCES.docs);
  const web = committed(SOURCES.web);
  const latest = [docs, web, ...SKILLS.map((s) => committed(join(SOURCES.skills, s.repo)))].sort().at(-1)!;
  await buildSdk(facts, docs);
  await buildExamples(facts, latest);
  await buildIndicators(facts, { docs, web });
  await buildReleases(docs, facts);
}
