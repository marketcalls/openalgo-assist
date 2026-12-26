/** Builds `data/corpus/`: the pages of the docs and websites in sections, and the search index. */
import { join, posix } from "node:path";
import { build } from "esbuild";
import { markOrderCode } from "../src/orders.ts";
import { buildIndex, type IndexPage } from "../src/search/build.ts";
import { fileOf, sectionId, sectionTitle, sectionUrl, type Name, type PageFile, type Section } from "../src/search/pages.ts";
import { pinned } from "../src/search/pins.ts";
import { checkCorrections, markCorrections, takeNotes } from "./corrections.ts";
import { DOCS_SITE, SOURCES, cleanMarkdown, docsPages, docsUrl, htmlToMarkdown, list, outsideCode, read, withoutPeople, writeFolder } from "./lib.ts";

const WEB_SITE = "https://openalgo.in";
/** From `website/next.config.mjs`: basePath and trailingSlash. */
const CHARTS_SITE = "https://marketcalls.github.io/openalgo-charts";

/** The longest section. A longer one is cut into parts, so that `fetch` can always return a whole one. */
const MAX_SECTION = 12_000;
/** A page up to this size stays in one piece: a reader wants all of it. */
const WHOLE_PAGE = 1000;

interface Page extends Omit<PageFile, "sections"> {
  text: string;
  /** Words that tell where the page belongs, for the search. */
  trail: string[];
  /** How much a page counts against others with the same words. Guides come before change logs. */
  prior: number;
  /** The address of a heading on the live page, or null when it is not certain. */
  anchor(heading: string, own: string | undefined): string | null;
}

const plain = (heading: string) => heading.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|`/g, "").replace(/(?<!\w)_([^_]+)_(?!\w)/g, "$1").trim();
const slug = (text: string) => plain(text).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** GitBook treats dots, leading digits and signs in its own way, so only plain headings get an address. */
function docsAnchor(heading: string): string | null {
  const text = plain(heading);
  if (!/^[A-Za-z][A-Za-z0-9 ,:;'’"!?()-]*$/.test(text) || /(^|\s)-|-(\s|$)/.test(text)) return null;
  return text.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/\s+/g, "-");
}

/** Nextra uses GitHub's rule: signs go, every space becomes a hyphen. */
const chartsAnchor = (heading: string) => plain(heading).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

/** The Delta Exchange page shows the keys in the `.env` file first, and only then the page of OpenAlgo where they belong. */
const OLD_KEYS = /Add them to your OpenAlgo `\.env` file as follows:\s*```\s*BROKER_API_KEY[\s\S]*?```/;

/** Pages that are not for the assistant: a list of people, and a guide to a custom GPT that writes live order code. */
const NOT_HERE = ["contributors.md", "openalgo-gpt.md"];

async function docs(): Promise<Page[]> {
  const pages: Page[] = [];
  const listed = await docsPages();
  for (const { file, title, url, trail } of listed) {
    if (NOT_HERE.includes(posix.basename(file))) continue;
    const link = (target: string) => {
      const [path, hash] = target.split("#") as [string, string?];
      const at = path === "" ? url : /\.md$/.test(path) ? docsUrl(posix.join(posix.dirname(file), decodeURIComponent(path))) : null;
      return at && (hash ? `${at}#${hash}` : at);
    };
    const source = markCorrections("docs", file, (await read("docs", file)).replace(OLD_KEYS, "Then save both in OpenAlgo, as described under \"Save the Keys in OpenAlgo\"."));
    const front = /^---\n([\s\S]*?)\n---\n/.exec(source);
    const lede = /^description: *>?-?\s*([\s\S]*?)\s*$/m.exec(front?.[1] ?? "")?.[1]?.replace(/\n\w+:[\s\S]*/, "").replace(/\s+/g, " ");
    let text = cleanMarkdown(source.slice(front?.[0].length ?? 0), link);
    // The first heading is the title. It is often better than the short name in the menu.
    const first = /^# (.+)\n?/.exec(text);
    if (first) text = text.slice(first[0].length).trim();
    if (lede) text = `${lede}\n\n${text}`;
    const release = file.startsWith("change-log/");
    // This page is empty in the source, because the site lists the pages below it by itself.
    const allReleases = file === "change-log/release/README.md";
    if (allReleases) text = `What is new in OpenAlgo: the change log of every version, the latest release first.\n\n${listed.filter((page) => page.file !== file && page.file.startsWith("change-log/release/")).map((page) => `- [${page.title}](${page.url})`).join("\n")}`;
    if (release) text = outsideCode(text, (prose) => prose.replace(/^\*\*(?:Contributors|Credits)\*\*[ \t]*\n[\s\S]*?(?=^\*\*[^*\n]+\*\*[ \t]*$|^#|(?![\s\S]))/gm, "").replace(/^\s*[*-] \**@\w.*\n/gm, "").replace(/(?<=\s)@(?!openalgo|BotFather)[A-Za-z][\w-]+(?=[\s:,.])/g, "a contributor"));
    const path = url.slice(DOCS_SITE.length + 1);
    pages.push({
      id: `docs/${path || "what-is-openalgo"}`,
      source: "docs.openalgo.in",
      title: allReleases ? "Release notes" : file === "crypto/exchanges/README.md" ? "Crypto Exchanges" : release ? title : betterTitle(first ? plain(first[1]!) : title, title),
      url,
      trail: [title, ...trail],
      ...(file.startsWith("crypto/") ? { market: "crypto" as const } : {}),
      prior: release && !allReleases ? 0.5 : file.startsWith("developers/") ? 0.6 : 1,
      text,
      anchor: (heading, own) => own ?? docsAnchor(heading),
    });
  }
  return pages;
}

/** The menu's name when the heading says less, such as "V1" or "Example". */
function betterTitle(heading: string, menu: string): string {
  return heading.length < menu.length && menu.toLowerCase().includes(heading.toLowerCase()) ? menu : heading;
}

interface ScriptPage { title: string; description: string; section: string; html: string }

/** The OpenScript docs, as the website's own generator rendered them: with signatures, parameters and addresses. */
async function script(): Promise<Page[]> {
  const { pages } = JSON.parse(await read("web", "lib/scriptDocsData.json")) as { pages: Record<string, ScriptPage> };
  return Object.entries(pages).map(([path, page]) => {
    const html = page.html
      .replace(/<p class="osd-callout-label">([^<]*)<\/p>\s*<p>/g, "<p>$1: ")
      .replace(/<div class="osd-badges">(.*?)<\/div>/g, (_, badges: string) => `<p>${[...badges.matchAll(/osd-badge[^>]*>([^<]+)</g)].map((b) => b[1]).join(", ")}</p>`)
      .replace(/href="(\/[^"]*)"/g, `href="${WEB_SITE}$1"`);
    const release = path === "resources/release-notes";
    return {
      id: `web/script/${path}`,
      source: "openalgo.in",
      title: `OpenScript: ${page.title}`,
      url: `${WEB_SITE}/script/${path}`,
      trail: ["OpenScript", page.section],
      prior: release ? 0.5 : 1,
      text: `${page.description}\n\n${htmlToMarkdown(html)}`,
      anchor: (_, own) => own ?? null,
    };
  });
}

interface Study { title: string; summary: string; description: string; howToRead: string; settings: { label: string; description: string }[]; faq: { q: string; a: string }[]; deviation?: string }

/** The studies of the OpenScript library: what each one shows and how to read it. The code comes from `get_indicator`. */
async function library(): Promise<Page[]> {
  const index = JSON.parse(await read("web", "lib/scriptLibraryIndex.json")) as { categories: { name: string }[]; entries: { slug: string; title: string; category: string; summary: string }[] };
  const pages: Page[] = [];
  for (const { slug: name, title, category, summary } of index.entries) {
    const study = JSON.parse(await read("web", `content/script/library/indicators/${name}.json`)) as Study;
    pages.push({
      id: `web/script/library/${name}`,
      source: "openalgo.in",
      title: `${title} (OpenScript library)`,
      url: `${WEB_SITE}/script/library/${name}`,
      trail: ["OpenScript library indicator", category],
      prior: 0.7,
      text: [
        `${summary}\n\nCategory: ${category}. A ready study for the Scripts panel of the /trading page.`,
        study.description,
        `## How to read it\n\n${study.howToRead}`,
        study.settings.length ? `## Settings\n\n${study.settings.map((s) => `- ${s.label}: ${s.description}`).join("\n")}` : "",
        study.faq.length ? `## Questions\n\n${study.faq.map((f) => `**${f.q}** ${f.a}`).join("\n\n")}` : "",
        study.deviation ? `Note: ${study.deviation}` : "",
      ].filter(Boolean).join("\n\n"),
      anchor: () => null,
    });
  }
  pages.push({
    id: "web/script/library",
    source: "openalgo.in",
    title: "OpenScript indicator library: all studies",
    url: `${WEB_SITE}/script/library`,
    trail: ["OpenScript"],
    prior: 1,
    text: [
      `The library has ${index.entries.length} ready studies written in OpenScript, in ${index.categories.length} categories. Each one has a page with a chart, a description, its settings and its source code.`,
      ...index.categories.map(({ name }) => `## ${name}\n\n${index.entries.filter((e) => e.category === name).map((e) => e.title).join(", ")}`),
    ].join("\n\n"),
    anchor: () => null,
  });
  return pages;
}

/** Pages of openalgo.in that are written as React components, with the choices of their tabs. */
const WEB_PAGES: { path: string; title: string; tabs?: string[] }[] = [
  { path: "features", title: "OpenAlgo features" },
  { path: "faq", title: "OpenAlgo FAQ" },
  { path: "download", title: "Download OpenAlgo", tabs: ["windows", "mac", "linux"] },
  { path: "getting-started", title: "Getting started with OpenAlgo" },
  { path: "mcp", title: "OpenAlgo MCP", tabs: ["windows", "macos", "linux"] },
  { path: "skills", title: "OpenAlgo skills for AI coding agents", tabs: ["indicators", "backtesting"] },
  { path: "static-ip", title: "Static IP and server hosting" },
  { path: "fastscalper", title: "FastScalper" },
  { path: "roadmap", title: "OpenAlgo roadmap" },
  { path: "licensing", title: "OpenAlgo licensing" },
  { path: "wabridge", title: "WABridge: WhatsApp HTTP bridge" },
  { path: "charts", title: "OpenAlgo Charts library" },
];

/** What a page needs from React, as functions that return HTML. `__tab` is the open tab. */
const REACT = `
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const show = (v) => (v == null || v === true || v === false ? "" : Array.isArray(v) ? v.map(show).join("") : v.html !== undefined ? v.html : esc(v));
  export const Fragment = ({ children }) => ({ html: show(children) });
  export function makeElement(type, props, ...children) {
    const all = { ...props, ...(children.length ? { children } : {}) };
    if (typeof type === "function") return { html: show(type(all)) };
    if (typeof type !== "string") return { html: show(all.children) };
    const attributes = ["id", "href", "alt"].filter((k) => all[k]).map((k) => " " + k + '="' + esc(all[k]) + '"').join("");
    return { html: "<" + type + attributes + ">" + show(all.children) + "</" + type + ">" };
  }
  export const useState = (first) => [globalThis.__tabs.includes(first) ? globalThis.__tab : typeof first === "function" ? first() : first, () => {}];
  export const useMemo = (make) => make();
  export const useCallback = (f) => f;
  export const useRef = () => ({ current: null });
  export const useEffect = () => {};
  export const useSyncExternalStore = (_, __, server) => (server ? server() : null);
  export const lazy = () => () => null;
  export const Suspense = Fragment;
  export default { Fragment };
`;

async function renderWeb(path: string, tabs: string[]): Promise<string[]> {
  const web = SOURCES.web;
  const { outputFiles } = await build({
    entryPoints: [join(web, "app", path, "page.js")],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "page",
    loader: { ".js": "jsx" },
    jsxFactory: "makeElement",
    jsxFragment: "Fragment",
    logLevel: "error",
    inject: ["react-stub"],
    plugins: [{
      name: "openalgo-pages",
      setup({ onResolve, onLoad }) {
        // The other languages are loaded on demand. English is always there.
        onResolve({ filter: /.*/ }, ({ kind }) => (kind === "dynamic-import" ? { path: "next/dynamic", namespace: "stub" } : undefined));
        onResolve({ filter: /^(react|react-stub)$/ }, () => ({ path: "react", namespace: "stub" }));
        // Icons, links, buttons and pictures: only what stands between their tags matters.
        onResolve({ filter: /^(lucide-react|next\/.*|@\/components\/ui\/.*)$/ }, ({ path }) => ({ path, namespace: "stub" }));
        onResolve({ filter: /LanguageProvider$/ }, () => ({ path: "words", namespace: "stub" }));
        onResolve({ filter: /^@\/components\/charts\// }, () => ({ path: "next/dynamic", namespace: "stub" }));
        onResolve({ filter: /^@\// }, async ({ path, kind, importer }) => {
          for (const end of ["", ".js", ".jsx"]) if (/\.\w+$/.test(path + end) && (await read("web", path.slice(2) + end).catch(() => null)) !== null) return { path: join(web, path.slice(2) + end) };
          throw new Error(`${importer} needs ${path} (${kind})`);
        });
        onLoad({ filter: /.*/, namespace: "stub" }, async ({ path }) => {
          if (path === "react") return { contents: REACT, loader: "js" };
          if (path === "words") return { contents: `import en from "./components/i18n/dictionaries/en.js"; export const useI18n = () => ({ lang: "en", dir: "ltr", t: (key) => en[key] ?? key });`, loader: "js", resolveDir: web };
          if (path === "lucide-react") return { contents: "module.exports = new Proxy({}, { get: () => () => null });", loader: "js" };
          if (path === "next/dynamic") return { contents: "export default () => () => null;", loader: "js" };
          return { contents: "module.exports = new Proxy({}, { get: () => ({ children }) => children });", loader: "js" };
        });
      },
    }],
  });
  const component = new Function(`${outputFiles[0]!.text}; return page.default;`)() as (props: object) => { html: string };
  const state = globalThis as unknown as { __tabs: string[]; __tab: string };
  state.__tabs = tabs;
  return (tabs.length ? tabs : [""]).map((tab) => {
    state.__tab = tab;
    // A label above a title, such as "Step 1" or "Shipped", belongs to that title and not to the part before it.
    // A "New" badge says nothing without a date.
    const html = component({}).html
      .replace(/<(span|p|div)>\s*New\s*<\/\1>/g, "")
      .replace(/<(span|p|div)>([^<]{1,40})<\/\1>\s*(<h([1-6])>[\s\S]*?<\/h\4>)/g, "$3<p>$2</p>")
      .replace(/(Step )(?:<!--.*?-->)?(\d+)((?:\s*<\/?(?:span|p|div)>)+\s*<h([1-6])>[\s\S]*?<\/h\4>)/g, "$3<p>$1$2</p>");
    return htmlToMarkdown(html);
  });
}

/** Adds to each section of the first tab what only another tab shows there. */
function mergeTabs(tabs: string[], texts: string[]): string {
  const [first, ...others] = texts.map((text) => text.split(/^(?=#+ )/m).map((part) => part.trim().split("\n\n")));
  return first!
    .map((blocks, i) => [
      ...(others.length && others.some((other) => other[i]!.some((block) => !blocks.includes(block))) ? [blocks[0]!, `${tabs[0]}:`, ...blocks.slice(1)] : blocks),
      ...others.flatMap((other, n) => {
        const more = other[i]!.filter((block) => !blocks.includes(block));
        return more.length ? [`${tabs[n + 1]}:`, ...more] : [];
      }),
    ].join("\n\n"))
    .join("\n\n");
}

async function website(): Promise<Page[]> {
  const pages: Page[] = [];
  for (const { path, title, tabs = [] } of WEB_PAGES) {
    const text = mergeTabs(tabs, await renderWeb(path, tabs)).replace(/^# .*$/m, "").replace(/\]\(\//g, `](${WEB_SITE}/`);
    if (text.length < 1000) throw new Error(`the web page ${path} gave only ${text.length} characters`);
    pages.push({
      id: `web/${path}`, source: "openalgo.in", title, url: `${WEB_SITE}/${path}`, trail: [path.replaceAll("-", " ")], prior: 0.9,
      text: withoutPeople(text), anchor: () => null,
    });
  }
  return pages;
}

async function charts(): Promise<Page[]> {
  const pages: Page[] = [];
  for (const file of await list("charts", "website/pages/docs", ".mdx")) {
    const source = await read("charts", file);
    const [, front = "", body = source] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source) ?? [];
    if (/^searchable: false/m.test(front)) continue;
    const name = posix.basename(file, ".mdx");
    const field = (key: string) => new RegExp(`^${key}: *["']?(.*?)["']?$`, "m").exec(front)?.[1] ?? "";
    const text = cleanMarkdown(
      outsideCode(body, (prose) => prose.replace(/^import [\s\S]*? from ['"].*['"];?$/gm, ""))
        // A live example is its code. The text keeps the caption.
        .replace(/<RunnableExample([\s\S]*?)code=\{`((?:\\[\s\S]|[^`\\])*)`\}([\s\S]*?)\/>/g, (_, before: string, code: string, after: string) => {
          const caption = /caption="([^"]*)"/.exec(before + after)?.[1];
          return `${caption ? `${caption}\n\n` : ""}\`\`\`js\n${code.replace(/\\([`$\\])/g, "$1").replace(/\$\{[A-Z_]+\}\n?/g, "")}\n\`\`\``;
        })
        .replace(/^<[A-Z]\w*(?:\s[^<>]*)?\/>$/gm, ""),
      (target) => (target.startsWith("/") ? `${CHARTS_SITE}${target}` : null),
    );
    const title = field("title") || /^# (.+)$/m.exec(text)?.[1];
    if (!title || text.length < 200) throw new Error(`charts/${file} has no title or no text`);
    pages.push({
      id: `charts/docs/${name}`, source: "marketcalls.github.io/openalgo-charts", title: `OpenAlgo Charts: ${title}`,
      url: `${CHARTS_SITE}/docs/${name}/`, trail: ["OpenAlgo Charts library"], prior: /release-notes|upgrading|migrating/.test(name) ? 0.4 : 0.8,
      text: `${field("description")}\n\n${text.replace(/^# .*\n/, "")}`.trim(), anchor: (heading, own) => own ?? chartsAnchor(heading),
    });
  }
  return pages;
}

/** Cuts a long section at empty lines. A code block that is cut is closed and opened again. */
function parts(text: string): string[] {
  if (text.length <= MAX_SECTION) return [text];
  const out: string[] = [];
  let part = "";
  let fence = "";
  for (const line of text.split("\n")) {
    const boundary = line.trim() === "" || (fence !== "" && part.length > MAX_SECTION * 0.95);
    if (part.length + line.length > MAX_SECTION * 0.98 || (boundary && part.length > MAX_SECTION * 0.8)) {
      out.push(part.trimEnd() + (fence ? "\n```" : ""));
      part = fence ? `${fence}\n` : "";
    }
    if (/^\s*(```|~~~)/.test(line)) fence = fence ? "" : line.trim();
    part += `${line}\n`;
  }
  if (part.trim()) out.push(part.trimEnd());
  return out;
}

function sections(page: Page): Section[] {
  const found: Section[] = [{ id: "", title: "", level: 1, text: "" }];
  const used = new Set<string>();
  if (page.text.length <= WHOLE_PAGE) return [{ ...found[0]!, text: outsideCode(page.text, (prose) => prose.replace(/ \{#[^}]+\}$/gm, "")) }];
  // Only a heading outside a code block starts a section.
  const marked = outsideCode(page.text, (prose) => prose.replace(/^(#{1,6}) +(\S.*)$/gm, "\u0002$1 $2"));
  for (const line of marked.split("\n")) {
    const heading = /^\u0002(#+) (.*?)(?: (?:\{#([^}]+)\}|\[#([^\]]+)\]))?\s*$/.exec(line);
    if (!heading) {
      found.at(-1)!.text += `${line}\n`;
      continue;
    }
    const [, marks, words, own = heading[4]] = heading as unknown as [string, string, string, string?];
    const title = plain(words!);
    const base = own && page.source !== "docs.openalgo.in" ? own : slug(title) || "section";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    const anchor = id === base ? page.anchor(words!, own) : null;
    found.push({ id, title, level: marks!.length, ...(anchor ? { anchor } : {}), text: "" });
  }
  return found.flatMap((section, i) => {
    const text = section.text.trim();
    if (i === 0 && !text) return found.length > 1 ? [{ ...section, text }] : [];
    return parts(text).map((part, n) => (n === 0 ? { ...section, text: part } : { ...section, id: `${section.id || "start"}-part-${n + 1}`, title: `${section.title || page.title} (part ${n + 1})`, level: section.level + 1, text: part }));
  });
}

await checkCorrections();
const pages = (await Promise.all([docs(), script(), website(), charts(), library()])).flat();
// A table has to write the pipe of `irm ... | iex` as `\\|`. Copied like that into a terminal, the command fails.
for (const page of pages) page.text = page.text.replace(/^\|.*$/gm, (row) => row.replace(/`[^`\n]*`/g, (code) => code.replaceAll("\\|", "|")));
for (const page of pages) page.text = markOrderCode(page.text, page.url, page.id.startsWith("docs/developers/"));

/** The sections of a page, with a correction where a statement is wrong and at the top of the page. */
function correctedSections(page: Page): Section[] {
  const all: string[] = [];
  const found = sections(page).map((section) => {
    const { text, notes } = takeNotes(section.text);
    all.push(...notes);
    return { ...section, text: [...notes, text].join("\n\n") };
  });
  const [start, ...rest] = found;
  if (!start || !all.length) return found;
  const top = [...new Set(all)].filter((note) => !start.text.includes(note));
  return [{ ...start, text: [...top, start.text].join("\n\n").trim() }, ...rest];
}

/**
 * Where a subject starts, with other names that people use for it and the page does not. When such a page and a
 * detail page fit a question equally well, this one comes first.
 */
const STARTING_POINTS: Record<string, string> = {
  "docs/symbol-format": "option symbol name, future symbol name, how to write a symbol",
  "docs/api-documentation/v1/order-constants": "order types, intraday, delivery, overnight, stop loss order",
  "docs/api-documentation/v1/http-status-codes": "api error codes, forbidden, unauthorized",
  "docs/installation-guidelines/getting-started": "install, setup, download",
  "docs/connect-brokers/brokers": "supported brokers list, broker login",
  "docs/crypto/exchanges": "supported crypto exchanges, bitcoin",
  "docs/flow-editor/flow-editor": "no code, visual strategy builder, workflow",
  "docs/new-features/agent": "ai agent, trading bot, ai assistant setup",
  "docs/mcp": "claude, chatgpt, cursor, ai assistant",
  "docs/cli": "command line, terminal",
  "docs/trading-platform/python": "python sdk, python library, pip install",
  "docs/trading-platform/nodejs": "javascript, typescript, js",
  "docs/trading-platform/go": "golang",
  "docs/trading-platform/.net": "c#, csharp, dotnet",
  "docs/trading-platform/amibroker": "afl",
  "docs/trading-platform/python/backtesting": "backtester",
  "docs/new-features/python-strategy-hosting": "run python strategy, schedule, deploy",
  "docs/new-features/api-analyzer": "paper trading, sandbox, demo, test mode",
  "docs/new-features/historify": "store historical data, download history, database",
  "docs/change-log/release": "latest version, what is new",
  "web/faq": "login to broker everyday, every day, daily login, free, cost",
  "web/script/resources/faq": "",
  "web/script/getting-started/quickstart": "first indicator, beginner",
  "web/script/writing/importing-a-script": "pine script, pinescript, convert, converter, tradingview",
};
/** One page for each language, with the same examples. A preference would put them before the reference of a function. */
const SDK_PAGE = /^docs\/trading-platform\/[^/]+$/;
// The client picks a result by its title, so pages with the same one also name what they belong to.
const sameTitle = Map.groupBy(pages, (page) => page.title.toLowerCase());
for (const alike of sameTitle.values()) if (alike.length > 1) for (const page of alike) if (page.trail.length > 1) page.title = `${page.title} (${page.trail.at(-1)})`;
const files = new Map<string, unknown>();
const index: IndexPage[] = [];
for (const page of pages) {
  const file: PageFile = { id: page.id, title: page.title, url: page.url, source: page.source, ...(page.market ? { market: page.market } : {}), sections: correctedSections(page) };
  const name = fileOf(page.id);
  if (files.has(name)) throw new Error(`two pages have the id ${page.id}`);
  files.set(name, file);
  const names = STARTING_POINTS[page.id];
  index.push({ ...file, trail: names === undefined ? page.trail : [...page.trail, names], prior: names === undefined || SDK_PAGE.test(page.id) ? page.prior : page.prior * 1.15 });
}
for (const id in STARTING_POINTS) if (!files.has(fileOf(id))) throw new Error(`no page ${id}`);
if (pages.length < 1000) throw new Error(`only ${pages.length} pages: a source is missing`);
// Links inside the docs name files, and 53 of those have another address on the site. fetch() accepts both.
const moved: Record<string, string> = {};
for (const { file, url } of await docsPages()) {
  const own = file.replace(/(?:^|\/)README\.md$|\.md$/, "").toLowerCase();
  const live = url.slice(DOCS_SITE.length + 1);
  if (own !== live.toLowerCase()) moved[own] = live;
}
files.set("moved.json", moved);
// The answers that are set by hand.
const pins: Record<string, Name> = {};
for (const id of pinned()) {
  const [pageId, part = ""] = id.split("#");
  const page = files.get(fileOf(pageId!)) as PageFile | undefined;
  const section = page?.sections.find((s) => s.id === part);
  if (!page || !section) throw new Error(`the pinned answer ${id} is gone: see src/search/pins.ts`);
  pins[id] = [sectionId(page, section), sectionTitle(page, section), sectionUrl(page, section)];
}
files.set("pins.json", pins);
await writeFolder("corpus", new Map([...files, ...buildIndex(index)]));
