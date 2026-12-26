import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Data } from "../data.ts";
import { answer, clip, nearest, READ_ONLY } from "../result.ts";
import { words } from "./examples.ts";

/** `releases/index.json`, newest first */
export interface ReleaseIndex {
  asOf: string;
  latest: string;
  rows: ReleaseRow[];
  /** Versions whose page gives no date. */
  undated: string[];
  /** What the Python pages say about the versions of the Python library. */
  sdk: { version: string; news: { version: string; text: string; page: string }[] };
}

export interface ReleaseRow {
  product: "OpenAlgo";
  version: string;
  date: string | null;
  headline: string;
  page: string;
}

/** `releases/<version>.json` */
export interface Release {
  product: "OpenAlgo";
  version: string;
  date: string | null;
  summary: string;
  points: { section: string; text: string }[];
  page: string;
}

const ROOM = 14_000;

export function register(server: McpServer, data: Data): void {
  server.registerTool(
    "get_release_notes",
    {
      title: "OpenAlgo release notes",
      description:
        "Use this when the user asks what changed in an OpenAlgo version, which version is the newest, or when a feature was added. Give version for one release, query to search all releases since " +
        "1.0.0.0, or neither for the newest ones. It reads the published release notes; it cannot see which version the user runs.",
      inputSchema: {
        version: z.string().max(30).optional().describe('A version such as "2.0.1.5", or "latest".'),
        query: z.string().max(200).optional().describe('What to look for in all releases: "walk-forward", "option chain", "Zerodha", "Docker".'),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        latest: z.string(),
        releases: z
          .array(
            z.object({
              version: z.string(),
              date: z.string().nullable().describe("Release date, or null when the page gives none"),
              summary: z.string(),
              points: z.array(z.object({ section: z.string(), text: z.string() })).optional(),
              page: z.string(),
            }),
          )
          .optional(),
        firstMention: z.object({ version: z.string(), date: z.string().nullable() }).optional().describe("The oldest release whose notes have all words of the query"),
        pythonLibrary: z.array(z.object({ version: z.string(), text: z.string(), page: z.string() })).optional().describe("Versions of the openalgo Python package, which has numbers of its own"),
        notes: z.array(z.string()).optional(),
        asOf: z.string(),
      },
      annotations: READ_ONLY,
    },
    async ({ version, query }) => {
      const index = await data.need<ReleaseIndex>("releases/index.json");
      const base = { latest: index.latest, asOf: index.asOf };
      if (version?.trim()) return one(data, index, version, query);
      if (query?.trim()) return search(data, index, query);
      return answer({
        found: true,
        ...base,
        releases: index.rows.slice(0, 10).map((r) => ({ version: r.version, date: r.date, summary: r.headline, page: r.page })),
        notes: [`${index.rows.length} releases in all, the oldest is ${index.rows.at(-1)!.version}. Ask with version for the full notes of one.`],
      });
    },
  );
}

async function one(data: Data, index: ReleaseIndex, version: string, query: string | undefined) {
  const base = { latest: index.latest, asOf: index.asOf };
  const asked = version.trim().toLowerCase().replace(/^(?:openalgo|version|release|v)[\s-]*/g, "").replace(/^v/, "");
  const wanted = /^(latest|newest|last|current|recent)$/.test(asked) ? index.latest : asked;
  const row = index.rows.find((r) => r.version === wanted);
  if (!row) {
    const start = index.rows.filter((r) => r.version.startsWith(`${wanted}.`)).map((r) => r.version);
    const library = index.sdk.news.filter((n) => n.version === wanted);
    if (library.length) {
      return answer({
        found: true, message: `${wanted} is a version of the openalgo Python package, not of the OpenAlgo server. The docs say this about it:`, pythonLibrary: library.slice(0, 15),
        notes: ["The Python package has no release page of its own in the docs, and they give no date."], ...base,
      });
    }
    const near = nearest(wanted, index.rows.map((r) => r.version));
    return answer({ found: false, message: `There are no release notes for version ${version}.`, suggestions: start.length ? start.slice(0, 12) : near.length ? near : index.rows.slice(0, 3).map((r) => r.version), ...base });
  }
  const release = await data.need<Release>(`releases/${row.version}.json`);
  const search = words(query ?? "");
  const asksFor = search.length ? release.points.filter((p) => search.some((w) => words(`${p.section} ${p.text}`).includes(w))) : [];
  const { points, left } = fit(asksFor.length ? asksFor : release.points, ROOM);
  const notes = [
    ...(release.date ? [] : ["The page of this release gives no date."]),
    ...(search.length ? [asksFor.length ? `Only the points about "${query}" are shown.` : `Nothing in this release is about "${query}"; all points are shown.`] : []),
    ...(left ? [`${left} more points are on the page.`] : []),
  ];
  return answer({ found: true, ...base, releases: [{ version: release.version, date: release.date, summary: release.summary.slice(0, 2500), points, page: release.page }], ...(notes.length ? { notes } : {}) });
}

async function search(data: Data, index: ReleaseIndex, query: string) {
  const base = { latest: index.latest, asOf: index.asOf };
  const search = words(query).filter((w) => !FILLER.has(w));
  const news = index.sdk.news.filter((n) => search.length && search.every((w) => words(n.text).includes(w))).slice(0, 6);
  const places: Map<number, Set<number>>[] = [];
  for (const word of search) {
    const shard = await data.json<Record<string, [number, number][]>>(`releases/words/${word[0]}.json`);
    const at = new Map<number, Set<number>>();
    for (const [release, point] of shard && Object.hasOwn(shard, word) ? shard[word]! : []) (at.get(release) ?? at.set(release, new Set()).get(release)!).add(point);
    places.push(at);
  }
  // Releases with a single point that has all words come first; then those that have them somewhere.
  const together = [...(places[0]?.keys() ?? [])].filter((r) => places.every((p) => p.has(r)));
  const exact = together.filter((r) => [...places[0]!.get(r)!].some((point) => places.every((p) => p.get(r)!.has(point))));
  const hits = (exact.length ? exact : together).sort((a, b) => a - b);
  if (!hits.length && !news.length) {
    const some = search.filter((_, i) => places[i]!.size);
    return answer({
      found: false,
      message: `No release notes mention "${query}". That does not prove that the feature is missing: the notes do not list everything.`,
      suggestions: some.length && search.length > 1 ? some.map((w) => `only "${w}"`) : index.rows.slice(0, 3).map((r) => r.version),
      ...base,
    });
  }
  // The newest ones, and always the first one: it answers "since when".
  const shown = hits.length > 6 ? [...hits.slice(0, 5), hits.at(-1)!] : hits;
  const releases = [];
  for (const r of shown) {
    const release = await data.need<Release>(`releases/${index.rows[r]!.version}.json`);
    const numbers = new Set(places.flatMap((p) => [...(p.get(r) ?? [])]));
    const both = [...numbers].filter((n) => places.every((p) => p.get(r)?.has(n)));
    const points = (both.length ? both : [...numbers]).filter((n) => n > 0).sort((a, b) => a - b).slice(0, 4).map((n) => release.points[n - 1]!);
    releases.push({ version: release.version, date: release.date, summary: index.rows[r]!.headline, points: points.map((p) => ({ section: p.section, text: clip(p.text, 700, "the page has the rest") })), page: release.page });
  }
  const first = hits.at(-1);
  return answer({
    found: true,
    ...base,
    ...(first === undefined ? {} : { firstMention: { version: index.rows[first]!.version, date: index.rows[first]!.date } }),
    ...(releases.length ? { releases } : {}),
    ...(news.length ? { pythonLibrary: news } : {}),
    notes: [
      ...(hits.length > shown.length ? [`${hits.length} releases mention it; the newest ones and the first are shown.`] : []),
      "The first mention is not always the first version with a feature: the notes do not list everything.",
    ],
  });
}

/** Words of a question about time, which no release note has. */
const FILLER = new Set(words("added introduced introduce new when since version release released first support supported feature available came come changed change"));

function fit(points: Release["points"], room: number): { points: Release["points"]; left: number } {
  const kept: Release["points"] = [];
  for (const p of points) {
    const point = { section: p.section, text: clip(p.text, 1500, "the page has the rest") };
    room -= point.text.length + point.section.length + 30;
    if (room < 0) break;
    kept.push(point);
  }
  return { points: kept, left: points.length - kept.length };
}
