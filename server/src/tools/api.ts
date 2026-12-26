import { z } from "zod";
import { answer, nearest, object, READ_ONLY, simple } from "../result.ts";
import type { Register } from "./index.ts";

/** `api/index.json` */
export interface ApiIndex {
  groups: string[];
  endpoints: ApiRow[];
}

export interface ApiRow {
  name: string;
  title: string;
  method?: string;
  path?: string;
  group: string;
  sends_orders?: true;
  operation?: string;
  /** What people call it. */
  words: string[];
  page: string;
}

const line = (e: ApiRow) => `${e.name}: ${e.title}${e.path ? ` (${e.method} ${e.path})` : ""}${e.sends_orders ? " [sends orders]" : ""}`;

export const register: Register = (server, data) => {
  server.registerTool(
    "get_api_reference",
    {
      title: "REST and WebSocket API reference",
      description:
        "Use this when you need an endpoint of the OpenAlgo REST API or the WebSocket feed: method, path, fields with type, allowed values and default, request and response examples, errors, rate limit. " +
        'Finds it by path, operation name or plain words ("option chain"). Without endpoint it lists all by group. It does not call the API, and it does not cover SDK functions (get_sdk_reference). An endpoint with sends_orders true is only for explaining: write no code that calls it.',
      inputSchema: {
        endpoint: z.string().max(200).optional().describe('Path ("/api/v1/quotes"), name ("placesmartorder") or plain words ("historical data", "websocket", "rate limits"). Leave out for the list.'),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        endpoint: object("name, method, path, what, sends_orders, fields, request_examples, response_examples, response_fields, errors, rate_limit, page").optional(),
        see_also: z.array(z.string()).optional(),
        matches: z.array(z.string()).optional().describe("Several fit: ask again with the name before the colon"),
        groups: z.array(z.object({ group: z.string(), endpoints: z.array(z.string()) })).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ endpoint }) => {
      const { groups, endpoints } = await data.need<ApiIndex>("api/index.json");
      if (!endpoint?.trim()) {
        return answer({
          found: true,
          message: "Ask again with a name for fields and examples. Endpoints marked [sends orders] are explained here, never called.",
          groups: groups.map((group) => ({ group, endpoints: endpoints.filter((e) => e.group === group).map(line) })),
        });
      }
      const { hit, others } = find(endpoints, endpoint);
      if (hit) {
        return answer({ found: true, endpoint: await data.need<Record<string, unknown>>(`api/${hit.name}.json`), ...(others.length && { see_also: others.slice(0, 5).map(line) }) });
      }
      if (others.length) return answer({ found: true, message: `Several entries fit "${endpoint}". Ask again with one of the names.`, matches: others.slice(0, 10).map(line) });
      return answer({
        found: false,
        message: `The OpenAlgo API has no documented endpoint for "${endpoint}". Do not guess one. Without endpoint this tool lists everything there is; search looks through all docs pages.`,
        suggestions: nearest(endpoint, endpoints.map((e) => e.name)),
      });
    },
  );
};

const FILLER = new Set("a an the of for to in on from with and or is are do does i my me we you it how what which can could get show give list fetch use using via api endpoint endpoints openalgo rest call request please want need".split(" "));
const tokens = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/** By path or name first, then by the words people use. One clear winner is a hit, otherwise all that fit. */
export function find(rows: ApiRow[], query: string): { hit?: ApiRow; others: ApiRow[] } {
  const asked = /^\s*(?:(GET|POST|WS)\s+(?=\/|\w+:\/\/))?(?:(?:https?|wss?):\/\/[^/\s]+)?(.+?)[/\s]*$/i.exec(query);
  const method = asked?.[1]?.toUpperCase();
  const path = simple((asked?.[2] ?? query).replace(/\?.*$/, "").replace(/^\/?api\/v1\//, "").replace(/\{.*\}|<.*>/, ""));
  const same = rows.filter((e) => [e.name, e.operation ?? "", e.title, e.path?.replace("/api/v1/", "").replace(/\{.*\}|<.*>/, "") ?? ""].some((n) => n && simple(n) === path));
  if (same.length) {
    const hit = same.find((e) => method && e.method === method) ?? same.find((e) => simple(e.name) === path) ?? same[0]!;
    return { hit, others: same.filter((e) => e !== hit) };
  }

  const all = tokens(query);
  const said = all.filter((w) => !FILLER.has(w));
  const want = new Set(said.length ? said : all);
  const whole = [said.join(" "), all.join(" ")];
  const scored: [number, ApiRow][] = [];
  for (const row of rows) {
    const title = new Set(tokens(`${row.title} ${row.group}`));
    let phrase = 0;
    const known = new Set<string>();
    for (const words of row.words) {
      const parts = tokens(words).filter((w) => !FILLER.has(w));
      for (const w of parts) known.add(w);
      if (parts.length && parts.every((w) => want.has(w))) phrase = Math.max(phrase, 3 * parts.length + (whole.includes(tokens(words).join(" ")) ? 3 : 0));
    }
    let single = 0;
    for (const w of want) single += (title.has(w) ? 1 : 0) + (known.has(w) ? 0.5 : 0);
    if (phrase || single >= Math.max(1, want.size / 2)) scored.push([phrase + single, row]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const [first, second] = scored;
  if (!first) return { others: [] };
  const near = scored.filter(([score]) => score >= first[0] / 2).map(([, row]) => row);
  return first[0] >= 3 && first[0] - (second?.[0] ?? 0) >= 1 ? { hit: first[1], others: near.slice(1) } : { others: near };
}
