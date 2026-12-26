import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Data } from "../data.ts";
import { answer, nearest, object, READ_ONLY, simple } from "../result.ts";
import { rank, words, type Searchable } from "./examples.ts";

/** `indicators/python.json` and `indicators/openscript.json` */
export interface IndicatorIndex {
  asOf: string;
  /** Of the Python library, or of the OpenScript language. */
  version: string;
  rows: IndicatorRow[];
  /** Functions built into OpenScript. */
  builtins?: { key: string; name: string; aliases: string[]; planned?: true }[];
}

export interface IndicatorRow extends Searchable {
  key: string;
  name: string;
  title: string;
  category: string;
  text: string;
  aliases: string[];
  /** The same indicator in the other language. */
  twin?: string;
}

/** `indicators/python/<name>.json` */
export interface PythonIndicator {
  name: string;
  title: string;
  category: string;
  signature: string;
  text: string;
  parameters: { name: string; type?: string; default?: string; required?: true; text?: string }[];
  /** In the order in which a tuple holds them. */
  returns: { name: string; values: string; emptyBars: number; /** The setting of the test, when the function has no default for it. */ emptyBarsWith?: string }[];
  returnsMore?: string;
  warnings: string[];
  call: string;
  example?: string;
  page: string;
  undocumented?: true;
  twin?: string;
  builtin?: string;
}

/** `indicators/openscript/<slug>.json` */
export interface LibraryStudy {
  slug: string;
  title: string;
  category: string;
  placement: string;
  summary: string;
  text: string;
  howToRead?: string;
  deviation?: string;
  inputs: { key: string; label: string; default: string | number | boolean | null; min?: number; max?: number; options?: string[]; text?: string }[];
  /** How many inputs did not fit. */
  moreInputs?: number;
  plots: string[];
  alerts: string[];
  page: string;
  sourceFile: string;
  licence: string;
  original: string;
  source?: string;
  sourceSize?: number;
  twin?: string;
  builtin?: string;
}

/** `indicators/builtin/<name>.json` */
export interface BuiltinStudy {
  name: string;
  /** Missing while the function is only planned. */
  signature?: string;
  text: string;
  parameters: { name: string; default?: string; text: string }[];
  returns: string;
  page: string;
  planned?: true;
}

export function register(server: McpServer, data: Data): void {
  server.registerTool(
    "get_indicator",
    {
      title: "Indicator reference",
      description:
        "Use this when the user asks about a technical indicator or wants to use one in code: its exact name, parameters, defaults, outputs and page. python covers the 128 functions of openalgo.ta; " +
        "openscript covers the 503 studies of the OpenScript library, with their source, and the functions built into the language. It also takes a category such as volume. It does not compute " +
        "values and gives no buy or sell advice.",
      inputSchema: {
        name: z.string().min(1).max(100).describe('Name, short name or category: "supertrend", "BB", "bollinger bands", "vwap", "market profile", "volume".'),
        language: z.enum(["python", "openscript"]).describe("python for openalgo.ta, openscript for a chart study on the OpenAlgo terminal"),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        python: object("name, signature, text, parameters, returns with the empty bars at the start (at the default settings, or with emptyBarsWith), warnings, call: a correct call on the DataFrame df of client.history, example, page").optional(),
        study: object("title, summary, text, howToRead, inputs, plots, alerts, page, licence, source: the OpenScript code").optional(),
        builtin: object("A function of the OpenScript language: name, signature, text, parameters, returns, page").optional(),
        alsoIn: z.string().optional().describe("The same indicator in the other language"),
        others: z.array(z.object({ name: z.string(), title: z.string(), text: z.string() })).optional(),
        notes: z.array(z.string()).optional(),
        version: z.string(),
        asOf: z.string(),
      },
      annotations: READ_ONLY,
    },
    async ({ name, language }) => (language === "python" ? pythonAnswer(data, name) : scriptAnswer(data, name)),
  );
}

async function pythonAnswer(data: Data, name: string) {
  const index = await data.need<IndicatorIndex>("indicators/python.json");
  const about = { version: `openalgo ${index.version}`, asOf: index.asOf };
  const { best, others, category } = find(index.rows, name.replace(/^(?:openalgo\.)?ta\./i, ""));
  if (category) return answer({ found: true, message: `Functions of openalgo.ta in the category ${category}.`, others: listed(others, 60), ...about });
  if (!best) {
    const other = find((await data.need<IndicatorIndex>("indicators/openscript.json")).rows, name);
    const there = other.best && other.sure ? ` The OpenScript library has "${other.best.title}": ask for it with language openscript.` : "";
    const near = nearest(name, index.rows.flatMap((r) => [r.name]));
    return answer({ found: false, message: `openalgo.ta has no indicator "${name}".${there}`, suggestions: near.length ? near : others.length ? others.slice(0, 5).map((r) => r.name) : [...new Set(index.rows.map((r) => r.category))], ...about });
  }
  const { twin, builtin, ...python } = await data.need<PythonIndicator>(`indicators/python/${best.key}.json`);
  const alsoIn = [builtin ? `${builtin} is built into OpenScript.` : "", twin ? `The OpenScript library has it as a chart study: https://openalgo.in/script/library/${twin}` : ""].filter(Boolean).join(" ");
  return answer({ found: true, python, ...(alsoIn ? { alsoIn } : {}), ...(others.length ? { others: listed(others, 6) } : {}), notes: ["The signature, defaults and outputs were read from the installed library, not only from the docs."], ...about });
}

async function scriptAnswer(data: Data, name: string) {
  const index = await data.need<IndicatorIndex>("indicators/openscript.json");
  const about = { version: `OpenScript ${index.version}`, asOf: index.asOf };
  const categories = [...new Set(index.rows.map((r) => r.category))];
  const { best, others, category } = find(index.rows, name);
  if (category) return answer({ found: true, message: `Studies of the OpenScript library in the category ${category}.`, others: listed(others, 80), ...about });
  const want = simple(name);
  const own = index.builtins!.find((b) => simple(b.name) === want || b.aliases.some((a) => simple(a) === want)) ?? (best ? index.builtins!.find((b) => best.twin && b.aliases[0] === best.twin) : undefined);
  const builtin = own ? await data.need<BuiltinStudy>(`indicators/builtin/${own.key}.json`) : undefined;
  if (!best && !builtin) {
    const python = find((await data.need<IndicatorIndex>("indicators/python.json")).rows, name);
    const there = python.best && python.sure ? ` Python has it: ta.${python.best.name}.` : "";
    const near = nearest(name, index.rows.map((r) => r.title));
    return answer({ found: false, message: `The OpenScript library has no study "${name}".${there}`, suggestions: near.length ? near : others.length ? others.slice(0, 5).map((r) => r.title) : categories, ...about });
  }
  const notes: string[] = [];
  let study;
  if (best) {
    const { slug: _slug, twin: _twin, builtin: _builtin, original, sourceSize, moreInputs, ...rest } = await data.need<LibraryStudy>(`indicators/openscript/${best.key}.json`);
    study = rest;
    notes.push(
      `The source is under the Mozilla Public License 2.0${original === "OpenAlgo" ? "" : ` (ported from an original under ${original})`}. Keep the lines at its top when you copy or change it.`,
      ...(original === "MIT" && rest.source ? [MIT] : []),
      ...(moreInputs ? [`${moreInputs} more inputs did not fit here. The page lists them all.`] : []),
      ...(sourceSize ? [`The source has ${sourceSize} characters and is not repeated here. Read it on the page or in sourceFile.`] : []),
    );
  }
  if (builtin?.planned) notes.push(`${builtin.name} is named in the language but marked as planned: it does not work yet.`);
  const alsoIn = best?.twin ? `Python has it as ta.${best.twin}.` : undefined;
  return answer({ found: true, ...(study ? { study } : {}), ...(builtin ? { builtin } : {}), ...(alsoIn ? { alsoIn } : {}), ...(others.length ? { others: listed(others, 6) } : {}), notes, ...about });
}

/** MIT asks that this text goes along with every copy. The line with the author stands at the top of the source. */
const MIT =
  'The MIT License of the original, for the copyright holder named at the top of the source: "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: ' +
  "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. " +
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."';

const listed = (rows: IndicatorRow[], max: number) => rows.slice(0, max).map((r) => ({ name: r.name, title: r.title, text: r.text }));

/** By name, short name or title first, then a whole category, then by words. */
function find(rows: IndicatorRow[], asked: string): { best?: IndicatorRow; sure?: boolean; others: IndicatorRow[]; category?: string } {
  const want = simple(asked) || asked.trim().toLowerCase();
  const plain = want.replace(/(indicators?|studies|study|bands?|channels?|oscillator|index)$/, "");
  const same = (text: string, wanted: string) => (simple(text) || text.toLowerCase()) === wanted;
  const near = rank(rows, words(asked));
  const all = words(asked);
  const hasAll = (r: IndicatorRow) => all.every((w) => r.heads.includes(` ${w} `) || r.words.includes(` ${w} `));
  for (const wanted of new Set([want, plain])) {
    if (!wanted) continue;
    const best =
      rows.find((r) => same(r.name, wanted)) ??
      rows.find((r) => same(r.title.replace(/\s*\([^)]*\)$/, ""), wanted) || same(r.title, wanted)) ??
      rows.find((r) => r.aliases.some((a) => same(a, wanted)));
    const category = rows.find((r) => simple(r.category) === wanted)?.category;
    if (category && !best) return { others: rows.filter((r) => r.category === category), category };
    if (best) return { best, sure: true, others: near.filter((r) => r !== best && hasAll(r)) };
  }
  const [first, ...rest] = near;
  // One shared word such as "average" does not make it the indicator that was asked for.
  return first && hasAll(first) ? { best: first, others: rest.filter(hasAll) } : { others: near };
}
