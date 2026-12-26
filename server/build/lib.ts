/** Helpers shared by the build scripts. */
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const SERVER = join(HERE, "..");
export const PROJECT = join(SERVER, "..");
const SIBLINGS = join(PROJECT, "..");

/** The source folders. They are only read. */
export const SOURCES = {
  docs: join(SIBLINGS, "openalgo-docs"),
  web: join(SIBLINGS, "openalgo-webpage"),
  charts: join(SIBLINGS, "openalgo-charts"),
  cli: join(SIBLINGS, "openalgo-cli"),
  /** Part of the OpenAlgo server, copied by `tools/update-sources.sh`. */
  server: join(PROJECT, "sources", "openalgo-server"),
  skills: join(PROJECT, "sources"),
} as const;

export type Source = keyof typeof SOURCES;

const raw = (source: Source, path: string): Promise<string> => readFile(join(SOURCES[source], path), "utf8");

/** A person's name as the docs write it: "First L", "First Last". */
const PERSON = "[A-Z][a-z]+ [A-Z][a-z]*\\b";
const PRIVATE: [RegExp, string][] = [
  [new RegExp(`, created by (\\*\\*)?${PERSON}\\1 and developed`, "g"), ", developed"],
  [new RegExp(`${PERSON}, the creator of OpenAlgo,`, "g"), "The creator of OpenAlgo"],
  [new RegExp(`(?:[Cc]oded [Bb]y |[Cc]reated [Bb]y ?: ?)?${PERSON} ?[-,(]? ?(?:Founder - Marketcalls ?/ ?)?[Cc]reator[-, ]*(?:of )?O[Pp][Ee][Nn]A[Ll][Gg][Oo] ?\\)?`, "g"), "OpenAlgo"],
  [new RegExp(`((?:[Aa]uthor|[Dd]eveloper|[Cc]redits?)["']?\\s*[:=]\\s*)"${PERSON}"`, "g"), '$1"OpenAlgo"'],
  [/\bUser: (?!your_)[a-z]\w+/g, "User: your_username"],
  [/"username": "[a-z]+"/g, '"username": "openalgo-user"'],
  [/(=oa_telegram\(|=oa_whatsapp\("[^"\n]*", )"[a-z]+"/g, '$1"openalgo-user"'],
  [/[\w.+-]+@openalgo\.in/g, "(address on the page)"],
  // An access token in an example, whoever's it was.
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"],
];
/** Names, mail addresses and tokens of people do not belong into the assistant: the publisher is OpenAlgo. */
export const withoutPeople = (text: string): string => PRIVATE.reduce((all, [pattern, instead]) => all.replace(pattern, instead), text);

/** A file of a source. Texts for readers come without the names of people. */
export const read = async (source: Source, path: string): Promise<string> => (source === "docs" || source === "skills" ? withoutPeople(await raw(source, path)) : raw(source, path));

/** All files below a folder of a source, relative to the source, sorted. */
export async function list(source: Source, folder: string, ending: string): Promise<string[]> {
  const entries = await readdir(join(SOURCES[source], folder), { recursive: true, withFileTypes: true });
  const root = SOURCES[source];
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(ending))
    .map((e) => join(e.parentPath, e.name).slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
}

/** Writes one folder of `data/` as a whole, so that no file of an older build stays behind. */
export async function writeFolder(folder: string, files: Map<string, unknown>): Promise<void> {
  const root = join(SERVER, "data", folder);
  // The change log says who publishes the releases. Nothing that is written here may have that name.
  const publisher = /@marketcalls \((\w{5})/.exec(await raw("docs", "change-log/release/version-2.0.2.8-released.md"))?.[1]?.toLowerCase();
  if (!publisher) throw new Error("the change log no longer names the publisher of a release");
  await rm(root, { recursive: true, force: true });
  let bytes = 0;
  for (const [name, value] of files) {
    if (!/^[a-z0-9][a-z0-9/_.-]*\.json$/.test(name)) throw new Error(`bad data file name ${folder}/${name}`);
    const text = JSON.stringify(value);
    if (text.toLowerCase().includes(publisher)) throw new Error(`a person's name in ${folder}/${name}: see PRIVATE in build/lib.ts`);
    if (text.length > 2_000_000) throw new Error(`${folder}/${name} is ${text.length} characters; split it`);
    bytes += text.length;
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text);
  }
  console.log(`${folder}: ${files.size} files, ${(bytes / 1024).toFixed(0)} KB`);
}

export const DOCS_SITE = "https://docs.openalgo.in";

/** Every page address that the live docs site lists in its llms.txt. */
const LIVE = new Set(readFileSync(join(HERE, "docs-addresses.txt"), "utf8").split("\n").filter(Boolean));

/** GitBook moves some pages below the page or the group they belong to. */
const MOVED: Record<string, string> = {
  "new-features/agent/charts-and-data-cards": "new-features/agent/capabilities/charts-and-data-cards",
  "new-features/agent/connector-views": "new-features/agent/connectors/connector-views",
  "new-features/agent/connector-guide-for-vendors": "new-features/agent/connectors/connector-guide-for-vendors",
};

/** The web address of a docs file, or null when the live site does not list it. */
export function docsUrl(file: string): string | null {
  const path = file.replace(/\.md$/, "").replace(/(^|\/)README$/, "");
  if (path === "") return `${DOCS_SITE}/`;
  const top = path.split("/")[0]!;
  for (const candidate of [MOVED[path], path, `${top}/${path}`, `installation-guidelines/${path}`]) {
    if (candidate && LIVE.has(candidate)) return `${DOCS_SITE}/${candidate}`;
  }
  return null;
}

/** A fact written by hand, with the place that proves it. */
export interface Proof {
  source: Source;
  file: string;
  /** Words that must still be there. White space does not matter. */
  quote: string;
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** Fails the build when a source no longer says what a fact was taken from. */
export async function prove(proofs: Proof[]): Promise<void> {
  const lost: string[] = [];
  for (const { source, file, quote } of proofs) {
    const text = await read(source, file).catch(() => "");
    if (!flat(text).includes(flat(quote))) lost.push(`${source}/${file}: "${quote.slice(0, 90)}"`);
  }
  if (lost.length) throw new Error(`the source changed; check these facts again:\n  ${lost.join("\n  ")}`);
}

/** One page of the docs, in the order of `SUMMARY.md`. */
export interface DocsPage {
  file: string;
  title: string;
  url: string;
  /** The group and the pages above it, such as ["Crypto", "Exchanges"]. */
  trail: string[];
}

/** All pages of `SUMMARY.md`. Fails when the live site does not know one of them. */
export async function docsPages(): Promise<DocsPage[]> {
  const pages: DocsPage[] = [];
  const above: string[] = [];
  let group = "";
  for (const line of (await read("docs", "SUMMARY.md")).split("\n")) {
    if (line.startsWith("## ")) group = line.slice(3).trim();
    if (line.trim() === "***") group = "";
    const item = /^( *)\* \[(.*)\]\(([^)]+\.md)\)\s*$/.exec(line);
    if (!item) continue;
    const [, indent, name, file] = item as unknown as [string, string, string, string];
    const depth = indent.length / 2;
    const title = name.replace(/\\(.)/g, "$1");
    const url = docsUrl(file);
    if (!url) throw new Error(`no live address for docs/${file}: update build/docs-addresses.txt`);
    above.length = depth;
    pages.push({ file, title, url, trail: [group, ...above].filter(Boolean) });
    above[depth] = title;
  }
  if (pages.length < 400) throw new Error(`SUMMARY.md has only ${pages.length} pages`);
  return pages;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "...", mdash: "-", ndash: "-", middot: "·", rarr: "->", copy: "©" };

/** `&lt;` and `&#x20;` as the characters they stand for. */
export function decodeEntities(text: string): string {
  return text.replaceAll("&#xNAN;", "").replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, dec, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITIES[name.toLowerCase()] ?? whole),
  );
}

const FENCE = /^([ \t]*(?:[-*] |\d+\. |> )?[ \t]*)(`{3,}|~{3,})/;

/** Applies a change to the prose of a Markdown text and leaves every fenced code block as it is. */
export function outsideCode(markdown: string, change: (prose: string) => string): string {
  const out: string[] = [];
  let part: string[] = [];
  let fence = "";
  const flush = () => {
    if (part.length) out.push(fence ? part.join("\n") : change(part.join("\n")));
    part = [];
  };
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const mark = FENCE.exec(line)?.[2];
    if (!fence && mark) {
      flush();
      fence = mark;
      part.push(line);
    } else if (fence && mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) {
      part.push(line);
      flush();
      fence = "";
    } else {
      part.push(line);
    }
  }
  flush();
  return out.join("\n");
}

const HINTS: Record<string, string> = { info: "Note", success: "Tip", warning: "Warning", danger: "Important", tip: "Tip", note: "Note", error: "Important" };
const HTML_TAGS = /<\/?(?:a|b|i|u|p|br|div|span|strong|em|mark|sup|sub|small|center|details|summary|picture|source|video|iframe|font|hr)(?:\s[^<>]*)?\/?>/gi;

/** A labelled note as plain sentences: "Warning: ...". */
function labelled(label: string, body: string): string {
  const text = body.trim();
  return /^([-*#|>]|\d+\.|`{3})/.test(text) ? `\n${label}:\n\n${text}\n` : `\n${label}: ${text}\n`;
}

/** What a picture shows, or nothing when it has no description. */
const picture = (alt: string) => (/[a-z]{3}/i.test(alt) && !/\.(png|jpe?g|gif|webp|svg)$/i.test(alt) ? `[Picture: ${alt.trim()}]` : "");

/**
 * GitBook Markdown as plain Markdown: blocks become sentences or titles, pictures become their description, and
 * code stays exact. `link` gives the address of a relative link, or null to keep only its words.
 */
export function cleanMarkdown(markdown: string, link: (target: string) => string | null = () => null): string {
  // A hint may hold code, so it is replaced before the text is taken apart.
  const flatBlocks = markdown
    .replace(/\{% hint style="(\w+)" %\}([\s\S]*?)\{% endhint %\}/g, (_, style, body) => labelled(HINTS[style] ?? "Note", body))
    .replace(/<Callout(?:\s+type="(\w+)")?[^>]*>([\s\S]*?)<\/Callout>/g, (_, type, body) => labelled(HINTS[type] ?? "Note", body));
  const text = outsideCode(flatBlocks, (prose) => {
    const codes: string[] = [];
    const cleaned = decodeEntities(
      prose
        .replace(/(`+)(?!`)[^\n]*?[^`]\1(?!`)/g, (code) => `\u0001${codes.push(code) - 1}\u0001`)
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<table[\s\S]*?<\/table>/gi, (html) => `\n${htmlToMarkdown(html)}\n`)
        .replace(/\{% (?:tab|stepper-step|step) title="([^"]*)" %\}/g, "\n**$1**\n")
        .replace(/\{% (?:embed|content-ref|file) (?:url|src)="([^"]*)"[^%]*%\}/g, (_, url) => {
          const address = /^https?:/.test(url) ? url : link(url);
          return address ? `${/youtu/.test(address) ? "Video" : "Link"}: ${address}` : "";
        })
        .replace(/\{%[^%]*%\}/g, "")
        .replace(/<figure>[\s\S]*?<\/figure>/gi, (html) => {
          const caption = /<figcaption>([\s\S]*?)<\/figcaption>/i.exec(html)?.[1]?.replace(/<[^>]+>/g, "") ?? "";
          return picture(/\balt="([^"]*)"/.exec(html)?.[1] || caption);
        })
        .replace(/<img[^>]*?>/gi, (html) => picture(/\balt="([^"]*)"/.exec(html)?.[1] ?? ""))
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt) => picture(alt))
        .replace(/(?<!!)\[((?:[^[\]]|\[[^\]]*\])*)\]\(<?([^)<>\s]+)>?(?:\s+"[^"]*")?\)/g, (_, words, target) => {
          const address = /^(https?:|mailto:)/.test(target) ? target : link(target);
          return address && address !== words ? `[${words}](${address})` : words;
        })
        .replace(/^\\[ \t]*\n/gm, "")
        .replace(/<br\s*\/?>/gi, (_, at: number, whole: string) => (tableRow(whole, at) ? "; " : "\n"))
        .replace(HTML_TAGS, "")
        .replace(/\\([_*&[\]#<>~`+\-.()!{}$"'=])/g, "$1")
        .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}](?<![©®™])/gu, "")
        .replace(/[ \t]+$/gm, ""),
    );
    return cleaned.replace(/\u0001(\d+)\u0001/g, (_, n) => codes[Number(n)]!);
  });
  return outsideCode(text, (prose) => prose.replace(/\n{3,}/g, "\n\n")).trim();
}

/** Is this position inside a Markdown table row, where a line break would end the table? */
function tableRow(text: string, at: number): boolean {
  return text.slice(text.lastIndexOf("\n", at) + 1, at).trimStart().startsWith("|");
}

const BLOCKS = /^(p|div|section|article|header|footer|main|aside|figure|figcaption|dl|blockquote|nav|button|summary|details|form|label)$/;

/** HTML of the OpenAlgo website as Markdown. A heading with an address of its own ends in `{#that}`. */
export function htmlToMarkdown(html: string): string {
  let out = "";
  let language = "";
  let pre: string | null = null;
  let cells: string[] | null = null;
  let rows = 0;
  let anchor = "";
  let link: { target: string; from: number } | null = null;
  const lists: { ordered: boolean; n: number }[] = [];
  const paragraph = () => (out = out.trimEnd() + "\n\n");
  /** Two labels that only stand in two boxes of the page must not grow into one word. */
  let box = false;
  const inline = (text: string) => {
    if (box && /[\w).]$/.test(cells?.at(-1) ?? out) && /^\w/.test(text)) text = ` ${text}`;
    box = false;
    if (cells) cells[Math.max(0, cells.length - 1)] += text.replace(/\s+/g, " ").replaceAll("|", "\\|");
    else out += /\s$|^$/.test(out) ? text.trimStart() : text;
  };
  for (const [token, close, name, rest = ""] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</g)) {
    if (name === undefined) {
      if (pre !== null) pre += decodeEntities(token);
      else inline(decodeEntities(token).replace(/\s+/g, " "));
      continue;
    }
    const tag = name.toLowerCase();
    const attribute = (key: string) => decodeEntities(new RegExp(`\\b${key}="([^"]*)"`).exec(rest)?.[1] ?? "");
    if (attribute("data-lang")) language = attribute("data-lang").replace("plaintext", "text");
    if (pre !== null) {
      if (tag === "br") pre += "\n";
      if (tag !== "pre") continue;
      paragraph();
      out += `\`\`\`${language}\n${pre.replace(/\s+$/, "")}\n\`\`\`\n\n`;
      pre = null;
      language = "";
    } else if (tag === "pre") pre = "";
    else if (/^h[1-6]$/.test(tag)) {
      if (!close) {
        anchor = attribute("id");
        paragraph();
        out += "#".repeat(Number(tag[1])) + " ";
      } else {
        out = out.trimEnd() + (anchor ? ` {#${anchor}}` : "") + "\n\n";
        anchor = "";
      }
    } else if (tag === "span") box = true;
    else if (tag === "a" && attribute("class") === "osd-anchor") anchor = attribute("href").slice(1);
    else if (tag === "a" && !cells) {
      if (!close) link = /^(https?:|\/)/.test(attribute("href")) ? { target: attribute("href"), from: out.length } : null;
      else if (link) {
        const words = out.slice(link.from).trim();
        if (/^[^`[\n]+$/.test(words) && words !== link.target) out = `${out.slice(0, link.from)}${/\w$/.test(out.slice(0, link.from)) ? " " : ""}[${words}](${link.target})`;
        link = null;
      }
    }
    else if (tag === "code") inline("`");
    else if (tag === "strong" || tag === "b") cells || (out += "**");
    else if (tag === "br") cells ? inline("; ") : (out += "\n");
    else if (tag === "img") {
      if (picture(attribute("alt"))) inline(picture(attribute("alt")));
    } else if (tag === "ul" || tag === "ol") {
      if (close) lists.pop();
      else lists.push({ ordered: tag === "ol", n: 0 });
      if (!lists.length) paragraph();
    } else if (tag === "li" && !close) {
      const list = lists.at(-1) ?? { ordered: false, n: 0 };
      out = `${out.trimEnd()}\n${"  ".repeat(Math.max(0, lists.length - 1))}${list.ordered ? `${++list.n}.` : "-"} `;
    } else if (tag === "table") {
      rows = 0;
      paragraph();
    } else if (tag === "tr" && !close) cells = [];
    else if (tag === "tr" && cells) {
      out = `${out.trimEnd()}${rows ? "\n" : "\n\n"}| ${cells.map((cell) => cell.trim()).join(" | ")} |`;
      if (!rows++) out += `\n|${" --- |".repeat(cells.length)}`;
      cells = null;
    } else if ((tag === "th" || tag === "td") && !close) cells?.push("");
    else if (tag === "dt" && close) out = `${out.trimEnd()}: `;
    else if (tag === "var") inline(close ? "}" : "{");
    else if (BLOCKS.test(tag) && !cells && !lists.length && !out.endsWith(": ")) paragraph();
  }
  return out.replace(/\*\*\s*\*\*/g, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}
