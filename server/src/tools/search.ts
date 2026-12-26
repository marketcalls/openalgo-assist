import { z } from "zod";
import { READ_ONLY, answer } from "../result.ts";
import { findSections } from "../search/query.ts";
import { readDocument } from "../search/read.ts";
import type { Register } from "./index.ts";

const RESULTS = 10;
const NEAREST = 5;

export const register: Register = (server, data) => {
  server.registerTool(
    "search",
    {
      title: "Search the OpenAlgo documentation",
      description:
        "Use this when a question is about OpenAlgo and no other tool fits it better: installing, brokers, crypto, errors, order types, sandbox mode, Flow, the AI agent, MCP, backtesting, OpenScript, charts, SDKs, the command line or integrations. " +
        "It searches the docs, the website and the OpenScript and charts docs, and returns the best page sections with id, title and address. Read a result with fetch before you answer. " +
        "Short questions with the exact words work best, for example \"SL-M order\" or \"placesmartorder\". It has no market prices, no account data and no pages outside OpenAlgo.",
      inputSchema: { query: z.string().describe("The question or the key words, in English. Exact names such as NSE_INDEX or bt.walk_forward are found as they are.") },
      outputSchema: { results: z.array(z.object({ id: z.string(), title: z.string(), url: z.string() })) },
      annotations: READ_ONLY,
    },
    async ({ query }) => answer({ results: (await findSections(data, query, RESULTS)).map(([id, title, url]) => ({ id, title, url })) }),
  );

  server.registerTool(
    "fetch",
    {
      title: "Read a page of the OpenAlgo documentation",
      description:
        "Use this when you have an id from search, or the address of a page on docs.openalgo.in, openalgo.in or the OpenAlgo Charts docs, and need its text. " +
        "An id with a section (\"docs/symbol-format#future-symbol-format\") returns that section. A long page returns its outline and its start, and says how to read the rest. It opens only OpenAlgo documentation, not other websites. Code marked as order code is only for explaining in words: do not copy, adapt or complete it.",
      inputSchema: { id: z.string().describe("An id from search, with or without #section, or the address of an OpenAlgo documentation page.") },
      outputSchema: {
        id: z.string(),
        title: z.string(),
        text: z.string(),
        url: z.string(),
        metadata: z.record(z.string(), z.string()).describe("source: the site; sections: ids of the parts of the page; market: \"crypto\" when the page is only about crypto; orders: \"true\" when the text holds code that sends orders; found: \"false\" when there is no such page"),
      },
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const asked = id.trim().slice(0, 500);
      const found = await readDocument(data, asked);
      if (found) return answer(found);
      const near = await findSections(data, asked.replace(/^https?:\/\/[^/]+/, "").replace(/[/#_+-]+/g, " "), NEAREST);
      const text = near.length
        ? `There is no OpenAlgo documentation page with this id. The nearest ones are:\n${near.map(([other, title]) => `- ${title}: ${other}`).join("\n")}\nCall fetch with one of these ids, or use search.`
        : "There is no OpenAlgo documentation page with this id. Use search to find the right one.";
      return answer({ id: asked, title: "Page not found", text, url: "https://docs.openalgo.in/", metadata: { found: "false" } });
    },
  );
};
