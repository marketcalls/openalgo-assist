/**
 * Makes `data/quant.json` for `get_quant_guide` from the skill `openalgo-quant`: how to interview a user, agree on a plan,
 * build and explain. The skill is the only place where this text is written.
 */
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PROJECT, SERVER, writeFolder } from "./lib.ts";

const SKILL = join(PROJECT, "plugin", "skills", "openalgo-quant");
/** Which interview belongs to which goal of the tool. */
const INTERVIEWS = { strategy: "strategy", indicator: "indicator", scanner: "scanner-alert", alert: "scanner-alert", review: "review" } as const;

const part = async (name: string) => (await readFile(join(SKILL, name), "utf8")).replace(/^---\n[\s\S]*?\n---\n+/, "").trim();

/** A client that has only the server knows no skill files, so links become the call that gives the same text. */
function forTools(markdown: string, place: string): string {
  const goal = (file: string) => Object.entries(INTERVIEWS).find(([, name]) => name === file)?.[0];
  const text = markdown
    .replace(/\[references\/([\w-]+)\.md\]\(references\/[\w-]+\.md\)/g, (_, file: string) => {
      const found = goal(file);
      if (!found) throw new Error(`${place}: no goal for references/${file}.md`);
      return `\`get_quant_guide\` (goal ${found})`;
    })
    .replace("Pick the interview that fits, and read it before the first question:", "The interview for this goal is in `interview`. For another goal, ask this tool again:")
    // The last column of the building table names skills of the plugin.
    .replace(/^\| Build \| Tools to call first \|.*(?:\n\|.*)*/m, (table) => table.split("\n").map((row) => row.replace(/\|[^|]*\|$/, "|")).join("\n"));
  if (/references\/|openalgo-(?:backtesting|python-strategy|flow-builder)/.test(text)) throw new Error(`${place}: still names a file or a skill of the plugin`);
  return text;
}

const guide = forTools(await part("SKILL.md"), "SKILL.md");
const files = new Map<string, unknown>([["guide.json", { guide }]]);
for (const [goal, name] of Object.entries(INTERVIEWS)) {
  files.set(`${goal}.json`, { interview: forTools(await part(`references/${name}.md`), name) });
}
await mkdir(join(SERVER, "data"), { recursive: true });
await writeFolder("quant", files);
