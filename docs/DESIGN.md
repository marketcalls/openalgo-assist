# OpenAlgo Assist: design and contract

The public name is **OpenAlgo Assist** (owner's decision, 2026-12-26). Never call it "OpenAlgo MCP": OpenAlgo has a local and
a remote MCP server of its own, and it can use other people's MCP servers as connectors. The technical name is
`openalgo-assist` everywhere (plugin, MCP server entry, Worker), because the documentation uses `openalgo` for the server
that can trade, and `openalgo` is a reserved connector name in OpenAlgo's Agent.

A friendly assistant that helps traders and investors understand OpenAlgo and build their own tools with it. Its persona is a
patient quant: it interviews the user, agrees on a plan, builds, and explains in simple words. The interview is written once,
in `plugin/skills/openalgo-quant/`. The tool `get_quant_guide` serves the same text, so that it also works in programs that
know the server but not the skills.
Two parts:

- `plugin/` is the package for the ChatGPT and Codex directory: `plugin.json`, `mcp.json`, skills, icons.
- `server/` is a public, read-only MCP server (Cloudflare Worker) that serves the OpenAlgo knowledge. Its address is
  `https://mcp.openalgo.in/mcp`, and anyone may use it with any MCP client, not only through ChatGPT (owner's decision,
  2026-12-26).

The knowledge is large (about 15 MB of text), so none of it goes into the plugin. The server returns only the part
that is needed. OpenAI's limits: ZIP 100 MB, 5,000 files, skill description 1,024 characters, `plugin:skill` name
64 characters, tool input schema 5,000 bytes (Codex default).

## Product rules (they decide every wording and every line of generated code)

1. **For traders first.** Plain, warm, short language. Explain a term the first time. Then the detail for coders.
2. **Research only** (owner's decision, 2026-12-26). The assistant writes indicators, signals, scanners, dashboards,
   alerts, backtests, optimization, walk-forward and robustness checks. It never writes code or a workflow that sends
   an order: no call to an order endpoint, no `bt.live`, no live or sandbox session runner, no webhook that carries an
   order, no Flow order node. Simulated orders inside a backtest are fine. It does explain order types and the order
   API from the docs, links the page, and says that connecting a strategy to orders is the user's own step, tried
   first in OpenAlgo's sandbox (Analyzer) mode.
3. **No secrets.** Never ask for an OpenAlgo API key, a broker login, a token or an OTP. If a user pastes one, say it
   should be replaced, and do not repeat it. Code reads the key from an environment variable `OPENALGO_API_KEY`.
4. **No advice.** No buy or sell recommendation, no promise of profit. A backtest is past data, not a forecast.
5. **India and crypto are different markets.** Settle first which one it is; ask when it is unclear and it matters.
   Never apply an Indian rule (exchange hours, square-off, MIS, STT) to crypto, or a crypto rule (24/7, funding,
   leverage per symbol) to India. Even inside a market the numbers differ by exchange, broker and instrument (Delta
   derivatives trade in whole contracts, CoinDCX futures in fractions), so hours, lot and tick come from the tools.
6. **Never guess.** Names of parameters, functions, nodes and commands come from the tools. If the docs do not say it,
   say that they do not say it. Name the source page.
7. **Truth about crypto backtests.** OpenAlgo's own Python backtester (`openalgo.backtest`) refuses the `CRYPTO`
   exchange ("not supported yet"). Crypto backtests use VectorBT (or OpenScript on a CRYPTO chart, where the docs
   confirm it). Never produce `bt.backtest(... exchange="CRYPTO")`.
8. Say "sandbox mode" or "Analyzer mode", never "paper trading". No emojis.
9. Courses under openalgo.in/learn (python, quant, futures, taxation, and so on, 13 courses) are NOT part of the
   knowledge. Also excluded: contributors, blog, diagram prompts, internal plans, porting notes, anything with keys.

## Sources (read only, never written to)

| Key | Folder | What |
|---|---|---|
| docs | `../openalgo-docs` | docs.openalgo.in (GitBook, `SUMMARY.md` gives the order) |
| web | `../openalgo-webpage` | openalgo.in: `/script` docs and library, `/charts`, `/skills`, `/features`, `/faq`, `/download`, `/getting-started`, `/mcp`, `/static-ip`, `/fastscalper`, `/roadmap`, `/licensing`, `/wabridge` |
| charts | `../openalgo-charts` | website docs `website/pages/docs/*.mdx`, published at https://marketcalls.github.io/openalgo-charts/docs/... |
| cli | `../openalgo-cli` | `api/specs/openalgo-api.json` (checked OpenAPI 3.1 of the REST API), `docs/openalgo-cli.md`, the skill |
| server | `sources/openalgo-server` | copy of parts of the OpenAlgo server: broker `plugin.json`, Flow contracts, constants, `restx_api` |
| skills | `sources/*` and `../openalgo/.claude/skills/{openscript,flow-builder,backtesting,chart-indicator,python-strategy}` | the owner's own agent skills |

## Server

TypeScript run by Node 26 directly in tests (`erasableSyntaxOnly`, imports end in `.ts`) and bundled by wrangler for the
Worker. `@modelcontextprotocol/sdk` 1.32.3, zod 4. Stateless Streamable HTTP at `/mcp`, no login. No Node-only API in
`src/` (it runs in workerd). Build scripts in `build/` may use Node.

- `src/index.ts` routes. `src/mcp.ts` makes one MCP server per request and registers `src/tools/index.ts`.
- `src/data.ts` `Data.json(path)` reads a file of `server/data/` (static assets of the Worker; files on disk in tests).
  A file is at most 25 MiB; keep each under 1 MB so that a request reads little. Paths are lower case, `[a-z0-9/_.-]`.
- `src/result.ts` helpers. **Every tool returns `structuredContent` that fits its `outputSchema`, and the same JSON as
  text.** A result is at most 20,000 characters (`MAX_CHARS`); when more exists, say so in the result and say how to
  get it.
- An unknown name is not an exception: return a normal result with `found: false`, a short `message` and `suggestions`.
- Every tool has `title`, `description` ("Use this when ..."; also what it does not do), zod input with a described
  field, `outputSchema`, and `annotations: READ_ONLY`.
- Log only the tool's name, how long it took and success, and a technical message when something fails. Never log a
  question, a script, a workflow or an IP address, also not inside such a message. The IP address is only the key of the
  rate limiter (`LIMITER`).

### Tools

| Tool | File | Input | Purpose |
|---|---|---|---|
| `search` | `tools/search.ts` | `query` | Standard contract, nothing added: `results: [{id, title, url}]`, at most 10. A title names page and section ("Order constants: Products"), because the client chooses by it |
| `fetch` | `tools/search.ts` | `id` | Standard contract: `id, title, text, url, metadata`. Takes an id from `search` or a page URL. A long page gives its outline and its start; `id#section` gives one section |
| `get_api_reference` | `tools/api.ts` | `endpoint?` | REST and WebSocket reference: method, path, fields (type, required, allowed values, default), request and response example, errors. Without `endpoint`: the list by group |
| `get_market_rules` | `tools/markets.ts` | `market` (`india`, `crypto`), `topic` | Exchanges, symbol format, order types, products, quantity, sessions, backtesting, brokers |
| `build_symbol` | `tools/symbols.ts` | market, kind, base, expiry?, strike?, right? | The OpenAlgo symbol for a contract |
| `explain_symbol` | `tools/symbols.ts` | `symbol`, `exchange?` | Its parts in words, or what is wrong. Says that it checks the format and not whether the contract is listed |
| `get_supported_brokers` | `tools/brokers.ts` | `broker?`, `exchange?`, `market?` | From each broker's `plugin.json` plus its docs page |
| `get_flow_nodes` | `tools/flow.ts` | `node?`, `recipe?` | Node types of the Flow editor and the keys each one reads. With `recipe` one checked workflow of the skill `openalgo-flow-builder`, for programs that know only the server |
| `check_flow_workflow` | `tools/flow.ts` | `workflow` (JSON text) | Finds unknown nodes, ignored keys, missing fields, wrong edges; points out order nodes |
| `check_openscript` | `tools/openscript.ts` | `source` | Compiles with the real compiler (`openalgo-script`) and returns its errors with line and code |
| `get_indicator` | `tools/indicators.ts` | `name`, `language` (`python`, `openscript`) | `openalgo.ta` function reference, or a study of the OpenScript library |
| `get_sdk_reference` | `tools/sdk.ts` | `language`, `topic?` | Python, Node.js, Go, Rust, .NET, Java, R, MATLAB, MQL5, NinjaTrader, Excel, Google Sheets, AFL, TradingView |
| `get_code_examples` | `tools/examples.ts` | `topic`, `language?`, `market?` | Research examples from the docs, with their page. Examples that send orders are left out and counted |
| `get_strategy_templates` | `tools/templates.ts` | `id?`, `market?`, `engine?` | Tested backtest templates from `server/templates/` |
| `get_cli_command` | `tools/cli.ts` | `command?` | Commands, flags and examples of the `openalgo` command line |
| `get_quant_guide` | `tools/quant.ts` | `goal` (`strategy`, `indicator`, `scanner`, `alert`, `review`) | How to interview the user, agree on a plan, build and explain. The text of the skill `openalgo-quant` |
| `get_release_notes` | `tools/releases.ts` | `version?`, `query?` | What changed, newest first |

### Data files

`npm run build:data` runs every `build/*.build.ts`; each writes its own folder under `data/` and nothing else, prints
one line of counts, and fails loudly when a source has changed shape. Each fact that is written by hand (for example in
the market rules) carries `source` (page URL) and `quote` (a short text that must still be in that page or file); the
build fails when the quote is gone. That is how the assistant stays correct when the docs change.

| Folder | Written by | Content |
|---|---|---|
| `data/corpus/` | `corpus.build.ts` | pages, sections and the search index, in shards |
| `data/api/`, `data/markets/`, `data/brokers/` | `reference.build.ts` | |
| `data/flow/`, `data/cli/` | `builders.build.ts` | |
| `data/sdk/`, `data/examples/`, `data/indicators/`, `data/releases/` | `library.build.ts` | |
| `data/templates/` | `templates.build.ts` | from `server/templates/*` |

`build/lib.ts` has shared helpers (sources, reading, GitBook cleaning, writing). Only `corpus.build.ts`'s owner edits it;
others import from it or keep a helper in their own file.

### Speed

The Worker should also run on Cloudflare's free plan, which allows about 10 ms of CPU per request. So: small files, no
work at start that a request does not need, no parsing of a large index. Measure CPU with `process.cpuUsage()` after a
warm-up and once cold, and report both.

## Skills (`plugin/skills/<name>/SKILL.md`)

`openalgo-quant`, `openalgo-expert`, `openalgo-symbols-and-orders`, `openalgo-python-strategy`, `openalgo-backtesting`, `openscript`,
`openalgo-flow-builder`, `openalgo-alerts`, `openalgo-agent-setup`, `openalgo-api-and-sdk`, `openalgo-cli`,
`openalgo-charts`, `tradingview-pinescript`, `amibroker-afl`, `openalgo-troubleshooting`.

- Frontmatter: `name` (same as the folder) and `description` only. The description is at most 500 characters here (all
  of them are always loaded), says what it does and when to use it, and does not overlap with another skill.
- `SKILL.md` under 300 lines. Longer material goes to `references/*.md`, linked with when to read it.
- A skill says which tools to call, in which order, and what a good answer looks like. It does not repeat facts that a
  tool returns, except the few that are needed to choose correctly. ChatGPT has no shell on the user's computer: do
  not tell it to run local validators; use `check_openscript` and `check_flow_workflow`.
- In ChatGPT a skill may be used without the server being reachable: then say so and do not invent details.
