/** Makes the search index. Only the build uses this file. */
import { PER_PAGE, namesFile, sectionId, sectionTitle, sectionUrl, type Name, type PageFile } from "./pages.ts";
import { shardOf, terms } from "./terms.ts";

export interface IndexPage extends PageFile {
  trail: string[];
  prior: number;
}

/** How much a word counts in each field, and how much the field's length takes away from it. */
const FIELDS = {
  heading: { weight: 5, length: 0.5 },
  page: { weight: 3, length: 0.4 },
  trail: { weight: 3, length: 0.3 },
  named: { weight: 1.5, length: 0.4 },
  body: { weight: 1, length: 0.6 },
  code: { weight: 0.5, length: 0.8 },
} as const;
type Field = keyof typeof FIELDS;
const NAMES = Object.keys(FIELDS) as Field[];

/** What the build puts into a text itself. A mark such as "order code" would make every such page one about orders. */
const OUR_WORDS = /^[ \t]*\[order code [^\]]*\]$/gm;

/** After this many repetitions a word hardly gains any more. */
const SATURATION = 1.4;
/** Sections kept for one term. Only words such as "order" have more, and then the best ones are enough. */
const MOST = 400;

/** Everything `data/corpus/` needs beside the pages: the names of the sections and the terms. */
export function buildIndex(pages: IndexPage[]): Map<string, unknown> {
  const sections = pages.flatMap((page, p) =>
    page.sections.map((section, s) => {
      if (s >= PER_PAGE) throw new Error(`${page.id} has too many sections`);
      const code: string[] = [];
      const prose = section.text.replace(OUR_WORDS, "").replace(/```[^\n]*\n([\s\S]*?)```/g, (_, block: string) => (code.push(block), " "));
      const body = prose.replace(/\]\([^)]*\)/g, " ").replace(/https?:\/\/\S+/g, " ");
      const fields: Record<Field, string[]> = {
        heading: terms(section.title || page.title),
        // The start of a page has its title twice, so a page about a subject comes before a section about it.
        // A short page is one section, so its own headings stand in its text.
        page: terms(`${page.title} ${(prose.match(/^#{2,6} .+$/gm) ?? []).join(" ")}`),
        // What a list or a table explains: "* CNC: ...", "| 403 | ...".
        named: terms([...prose.matchAll(/^(?:\s*(?:[*-]|\d+\.) \**([^:\n]{1,40}?)\**:|\| *([^|\n]{1,40}?) *\|)/gm)].map(([, item, cell]) => item ?? cell).join(" ")),
        trail: terms(`${page.trail.join(" ")} ${page.id.split("/").slice(1).join(" ")}`),
        body: terms(body),
        code: terms(code.join("\n")),
      };
      return { number: p * PER_PAGE + s, prior: page.prior, fields };
    }),
  );
  const average = Object.fromEntries(NAMES.map((name) => [name, Math.max(1, sections.reduce((sum, s) => sum + s.fields[name].length, 0) / sections.length)])) as Record<Field, number>;

  const found = new Map<string, Map<number, number>>();
  const priors = new Map(sections.map((s) => [s.number, s.prior]));
  for (const { number, fields } of sections) {
    for (const name of NAMES) {
      const { weight, length } = FIELDS[name];
      const list = fields[name];
      const each = weight / (1 - length + (length * list.length) / average[name]);
      for (const term of list) {
        let hits = found.get(term);
        if (!hits) found.set(term, (hits = new Map()));
        hits.set(number, (hits.get(number) ?? 0) + each);
      }
    }
  }

  const files = new Map<string, unknown>();
  for (const [term, hits] of found) {
    const rare = Math.log(1 + (sections.length - hits.size + 0.5) / (hits.size + 0.5));
    const best = [...hits]
      .map(([number, count]): [number, number] => [number, Math.round(10 * rare * priors.get(number)! * ((count * (SATURATION + 1)) / (count + SATURATION)))])
      .filter(([, points]) => points > 0)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, MOST)
      .sort((a, b) => a[0] - b[0]);
    const file = shardOf(term);
    if (!files.has(file)) files.set(file, {});
    (files.get(file) as Record<string, number[]>)[term] = best.flat();
  }
  pages.forEach((page, p) => {
    files.set(namesFile(p), page.sections.map((section): Name => [sectionId(page, section), sectionTitle(page, section), sectionUrl(page, section)]));
  });
  console.log(`corpus: ${pages.length} pages, ${sections.length} sections, ${found.size} terms`);
  return files;
}
