/** Finds the page or section for an id or an address, and writes it as a text of limited length. */
import type { Data } from "../data.ts";
import { orderWarning } from "../orders.ts";
import { MAX_CHARS, clip, simple } from "../result.ts";
import { fileOf, sectionId, sectionTitle, sectionUrl, type PageFile, type Section } from "./pages.ts";

export interface Document {
  [key: string]: unknown;
  id: string;
  title: string;
  text: string;
  url: string;
  metadata: Record<string, string>;
}

const SITES: [address: RegExp, folder: string][] = [
  [/^(?:https?:\/\/)?docs\.openalgo\.in(?=\/|$)/i, "docs/"],
  [/^(?:https?:\/\/)?(?:www\.)?openalgo\.in(?=\/|$)/i, "web/"],
  [/^(?:https?:\/\/)?marketcalls\.github\.io\/openalgo-charts(?=\/|$)/i, "charts/"],
];
const HOME = "docs/what-is-openalgo";

const LONGEST_PATH = 200;

/** The most characters of an outline, and of the list of sections in the metadata. */
const OUTLINE = 5_000;
const SECTION_LIST = 2_000;

/** The document for an id such as `docs/symbol-format#future-symbol-format` or a page address, or null. */
export async function readDocument(data: Data, asked: string): Promise<Document | null> {
  const hash = asked.indexOf("#");
  const address = decoded(hash < 0 ? asked : asked.slice(0, hash)).trim();
  const part = hash < 0 ? "" : decoded(asked.slice(hash + 1)).trim();
  const page = await findPage(data, address);
  if (!page) return null;
  const at = part ? findSection(page, part) : 0;
  const document = at < 0 ? write(page, 0, `This page has no section "${part.slice(0, 80)}". Here is the page itself.`) : write(page, at, "");
  const warning = orderWarning(document.text, document.url);
  return warning ? { ...document, text: `${warning}\n\n${document.text}`, metadata: { ...document.metadata, orders: "true" } } : document;
}

async function findPage(data: Data, address: string): Promise<PageFile | null> {
  const site = SITES.find(([start]) => start.test(address));
  const path = (site ? address.replace(site[0], "") : address)
    .replace(/\?.*$/, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/(?:^|\/)README\.md$|\.mdx?$/i, "")
    .toLowerCase();
  if (path.length > LONGEST_PATH) return null;
  if (!path) return site ? data.json<PageFile>(`corpus/${fileOf(HOME)}`) : null;
  for (const id of site ? [site[1] + path] : [path, `docs/${path}`, `web/${path}`, `charts/docs/${path}`]) {
    const page = await data.json<PageFile>(`corpus/${fileOf(id)}`);
    if (page) return page;
  }
  if (site && site[1] !== "docs/") return null;
  const moved = await data.need<Record<string, string>>("corpus/moved.json");
  const live = moved[path.replace(/^docs\//, "")];
  return live === undefined ? null : data.json<PageFile>(`corpus/${fileOf(`docs/${live}`)}`);
}

/** The docs site writes some anchors as `id-1.-name`, so signs do not count. */
function findSection(page: PageFile, part: string): number {
  const exact = page.sections.findIndex((section) => section.id === part || section.anchor === part);
  if (exact >= 0) return exact;
  const names = [simple(part), simple(part.replace(/^id-/i, ""))];
  return page.sections.findIndex((section) => section.id && [section.id, section.anchor ?? "", section.title].some((name) => name && names.includes(simple(name))));
}

function write(page: PageFile, at: number, note: string): Document {
  const section = page.sections[at]!;
  let end = at + 1;
  while (end < page.sections.length && (at === 0 || page.sections[end]!.level > section.level)) end++;
  const inside = page.sections.slice(at + 1, end);
  const about = {
    id: sectionId(page, section),
    title: sectionTitle(page, section),
    url: sectionUrl(page, section),
    metadata: {
      source: page.source,
      ...(page.market ? { market: page.market } : {}),
      sections: idList(page),
    },
  };
  // Room for the warning about order code, which comes on top.
  const room = MAX_CHARS - size(about) - 600;
  const whole = [note, section.text, ...inside.map(withHeading)].filter(Boolean).join("\n\n");
  if (size(whole) <= room) return { ...about, text: whole };

  if (!inside.length) return { ...about, text: shorten(whole, room, "the rest of this section is on the page itself") };
  const example = sectionId(page, inside.find((s) => s.text) ?? inside[0]!);
  const top = [
    note,
    `This ${at === 0 ? "page" : "section"} is too long for one answer. Below are its outline and its start. To read another part, call fetch with "${page.id}" and the name in brackets, for example "${example}".`,
    `Outline:\n${outline(inside)}`,
    at === 0 ? "Start of the page:" : "Start of the section:",
  ].filter(Boolean).join("\n\n");
  let text = `${top}\n\n${section.text}`.trimEnd();
  for (const next of inside) {
    const longer = `${text}\n\n${withHeading(next)}`;
    if (size(longer) > room) break;
    text = longer;
  }
  return { ...about, text: shorten(text, room, "fetch the parts in the outline for the rest") };
}

const withHeading = (section: Section): string => `${"#".repeat(Math.max(2, section.level))} ${section.title}\n\n${section.text}`.trimEnd();

const outline = (sections: Section[]): string => list(sections, (section) => `- ${section.title} (#${section.id})`, "\n", OUTLINE);
const idList = (page: PageFile): string => list(page.sections.slice(1), (section) => `#${section.id}`, ", ", SECTION_LIST) || "none";

/** One entry for each section, without the deepest headings when there are too many. */
function list(sections: Section[], entry: (section: Section) => string, between: string, most: number): string {
  let text = "";
  for (let depth = 6; depth > 0; depth--) {
    text = sections.filter((section) => section.level <= depth).map(entry).join(between) || text;
    if (text.length <= most) return text;
  }
  return `${text.slice(0, text.lastIndexOf(between, most))}${between}and more, which search finds`;
}

/** How long a value is in the answer, where a line break takes two characters. */
const size = (value: unknown): number => JSON.stringify(value).length;

function shorten(text: string, room: number, more: string): string {
  let short = text;
  for (let max = room; size(short) > room; max = Math.floor(max * 0.92)) short = clip(text, max, more);
  return short;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
