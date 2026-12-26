/** Makes `data/templates/` from `server/templates/`: the code of each template and what to know about it. */
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { docsUrl, prove, SERVER, SOURCES, writeFolder, type Proof } from "./lib.ts";

const FOLDER = join(SERVER, "templates");
const WEBSITE = "https://openalgo.in";
const MARKETS = ["india", "crypto"];
const ENGINES = ["openalgo", "vectorbt", "openscript", "python"];
/** With the rest of the entry a tool result must stay below 20,000 characters. */
const MAX_CODE = 10_000;

interface Shared {
  about: string;
  requirements: string[];
  assumptions: string[];
  limits: string[];
}
interface Entry extends Omit<Shared, "about"> {
  id: string;
  title: string;
  markets: string[];
  engine: string;
  timeframe: string;
  idea: string;
  change_first: string[];
  docs: string[];
}

const { tested_with, engines, templates, proofs } = JSON.parse(await readFile(join(FOLDER, "templates.json"), "utf8")) as {
  tested_with: Record<string, string>;
  engines: Record<string, Shared>;
  templates: Entry[];
  proofs: Proof[];
};
await prove(proofs);

/** What no template may hold. `tools/test_templates.py` looks deeper, with the SDK at hand. */
const FORBIDDEN: [RegExp, string][] = [
  [/\b(?:place|modify|cancel|split|basket|options?|options?multi|placesmart|placegtt|modifygtt|cancelgtt|cancelall|strategy)order\b/i, "an order call"],
  [/\bcloseposition\b|\banalyzertoggle\b/i, "a call that changes the account"],
  [/\bbt\.(?:live|sandbox)\b|\brun_live\b/i, "a live session"],
  [/\b[0-9a-f]{24,}\b/i, "something that looks like a key"],
  [/[\w.+-]+@[\w-]+\.[a-z]{2,}/i, "an e-mail address"],
  [/\p{Extended_Pictographic}/u, "an emoji"],
  [/paper[- ]trad/i, "\"paper trading\": say sandbox mode"],
];

function fail(id: string, reason: string): never {
  throw new Error(`template ${id}: ${reason}`);
}

async function page(id: string, name: string): Promise<string> {
  const web = name.startsWith("web:") ? `script/${name.slice(4)}` : null;
  const file = web ? join(SOURCES.web, "content", `${web}.md`) : join(SOURCES.docs, name);
  await access(file).catch(() => fail(id, `the page ${name} does not exist`));
  return web ? `${WEBSITE}/${web}` : (docsUrl(name) ?? fail(id, `no web address for ${name}`));
}

function howToRun(entry: Entry, file: string): string[] {
  if (entry.engine === "openscript")
    return ["Open /trading on your OpenAlgo server and create a new script in the Scripts panel.", "Paste the code and save it.", "Apply it to the chart. A strategy also opens in the Backtest panel."];
  const steps = [`Save the code as ${file} and install the packages named under requirements.`];
  if (entry.id !== "monte-carlo-cost-stress")
    steps.push(
      "Set the environment variable OPENALGO_API_KEY to the API key of your own OpenAlgo server. Do not write the key into the file or into a chat.",
      "Set OPENALGO_HOST as well when your server does not run at http://127.0.0.1:5000.",
    );
  return [...steps, `Change the settings at the top, then run: python ${file}`];
}

const files = new Map<string, unknown>();
const index: unknown[] = [];
const present = (await readdir(FOLDER)).filter((name) => /\.(py|oscript)$/.test(name));
for (const entry of templates) {
  const { id, title, markets, engine, timeframe, idea } = entry;
  const shared = engines[engine];
  if (!shared || !ENGINES.includes(engine)) fail(id, `unknown engine ${engine}`);
  if (!markets.length || markets.some((m) => !MARKETS.includes(m))) fail(id, `unknown market in ${markets}`);
  if (files.has(`${id}.json`)) fail(id, "listed twice");
  // OpenAlgo's own engine refuses crypto symbols.
  if (engine === "openalgo" && markets.includes("crypto")) fail(id, "openalgo.backtest has no crypto");
  if (!entry.change_first.length || !entry.docs.length) fail(id, "needs change_first and docs");

  const file = `${id}.${engine === "openscript" ? "oscript" : "py"}`;
  const code = await readFile(join(FOLDER, file), "utf8");
  if (code.length > MAX_CODE) fail(id, `${code.length} characters of code, more than ${MAX_CODE}`);
  for (const [pattern, what] of FORBIDDEN) if (pattern.test(code)) fail(id, `contains ${what}`);

  index.push({ id, title, markets, engine, timeframe, idea });
  files.set(`${id}.json`, {
    id, title, markets, engine, timeframe, idea, file,
    engine_about: shared.about,
    language: engine === "openscript" ? "openscript" : "python",
    code,
    change_first: entry.change_first,
    how_to_run: howToRun(entry, file),
    requirements: [...shared.requirements, ...entry.requirements],
    assumptions: [...shared.assumptions, ...entry.assumptions],
    limits: [...shared.limits, ...entry.limits],
    docs: await Promise.all(entry.docs.map((name) => page(id, name))),
  });
}
const lost = present.filter((name) => !files.has(name.replace(/\.\w+$/, ".json")));
if (lost.length) throw new Error(`no entry in templates.json for ${lost.join(", ")}`);
files.set("index.json", { tested_with, templates: index });
await writeFolder("templates", files);
