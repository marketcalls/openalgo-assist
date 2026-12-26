# OpenAlgo Assist

A patient quant inside ChatGPT, Codex, Claude and other AI apps, for traders and investors who use OpenAlgo or want to
start with it. Tell it an idea in your own words. It asks a few short questions, agrees with you on a plan, builds the
strategy test, indicator, scanner or alert, and explains it in simple words, for Indian markets and for crypto.

[![OpenAlgo Assist in ChatGPT: a Supertrend and VWAP strategy on NIFTY options, a lot size calculator, optimization, walk-forward and Monte Carlo scripts, a straddle alert, an OpenScript indicator, a Bitcoin iron condor, and an order that it refuses](docs/images/demo.gif)](https://openalgo.in/assist/demo.mp4)

A real recording in ChatGPT, with the waiting time shortened. [Watch the video](https://openalgo.in/assist/demo.mp4)
(88 seconds, no sound). A backtest shows the past, not the future.

Start with this:

> Be my quant: interview me about my trading idea, then build it and explain it in simple words.

Or ask directly:

- "I am new to OpenAlgo. How do I install it, and what can I build first?"
- "Build a NIFTY options strategy with Supertrend and VWAP. You choose the rest."
- "Write a Python backtest of an RSI strategy on Bitcoin that counts trading fees."
- "Send me a Telegram message when NIFTY crosses a price. No orders, only the message."
- "Here is my backtest result. Explain it. Can I trust it?"
- "Show me the API request for the NIFTY option chain and what comes back. I use Postman, no SDK."
- "My API request returns 'Invalid openalgo apikey', but the key is right. Why?"

You do not need to know how to code. If you do, you get the exact parameters, the source page and code to build on.

## What it does and what it does not do

It explains OpenAlgo from its documentation, also every endpoint of the REST and WebSocket API and the SDKs. It writes
indicators, signals, scanners, alerts and backtests, and it checks OpenScript code and Flow workflows before you use them.

It is for research and learning:

- It places no orders and writes no code that places orders.
- It does not tell you what to buy or sell. A backtest shows the past, not the future.
- It has no connection to your OpenAlgo or your broker, and it cannot see your account.
- It never needs an API key, a password or a one-time code. Do not paste one into a chat. If it happened, create a new
  one and delete the old one.

What you build runs in your own OpenAlgo installation.

## Two parts

| Part | What it is |
| --- | --- |
| The plugin (`plugin/`) | What ChatGPT and Codex install: the listing, the icons and the skills. Skills are instructions that tell the assistant how to help with a topic. |
| The server (`server/`) | A small public web service with the OpenAlgo knowledge. The assistant asks it for names, parameters, symbols and examples instead of guessing. It only reads, and it needs no login. Other AI programs can use it too. |

## Use it

The server has one public address:

```text
https://mcp.openalgo.in/mcp
```

Anyone may use it, in ChatGPT, Codex, Claude and every other program that can connect to a remote MCP server. MCP is a
common way for AI programs to use outside tools. You need no account with us, no login and no API key. To see whether the
server is online, open `https://mcp.openalgo.in/health` in a browser: it answers `ok`.

This is not the MCP server that is part of your own OpenAlgo. That one has your own address, sees your account and can be
allowed to place orders, see [docs.openalgo.in/mcp](https://docs.openalgo.in/mcp). You can use both. Always add this one as
`openalgo-assist`: many people have the other one saved as `openalgo`, and the same name would replace it.

The address gives your AI the tools. The skills come only with the plugin, see [below](#the-whole-plugin-with-the-skills).
Menus change from time to time, and some programs allow connectors of your own only in certain plans.

The steps for ChatGPT, Claude, Claude Code, Perplexity, Antigravity CLI, Cursor, Codex, VS Code, Windsurf, Zed, OpenAlgo's
own Agent and other programs are on [openalgo.in/assist](https://openalgo.in/assist). For two of them it is one line in a
terminal:

```bash
claude mcp add --transport http openalgo-assist https://mcp.openalgo.in/mcp
codex mcp add openalgo-assist --url https://mcp.openalgo.in/mcp
```

`claude mcp remove openalgo-assist` and `codex mcp remove openalgo-assist` take it away again.

In another program, look in its settings for custom connectors or MCP servers, and enter the address
`https://mcp.openalgo.in/mcp`. If it asks for the type, choose "Streamable HTTP", sometimes only called "HTTP". If it asks for
a login or a key, choose none.

## The whole plugin, with the skills

The plugin is not in the public directory of ChatGPT yet. You can install it from here. It brings the server's address with
it, so you do not have to add the address yourself.

**In ChatGPT:** make the ZIP file as described under [Build and test](#build-and-test). In ChatGPT, OpenAI's own **Plugin
Creator** can save this file as a private plugin in your account. Only you see it. That is not a submission to the public
directory.

**In Codex:** open a terminal:

```bash
codex plugin marketplace add marketcalls/openalgo-assist
codex plugin add openalgo-assist@openalgo
```

Start a new Codex session and ask a question. To take it away again:

```bash
codex plugin remove openalgo-assist@openalgo
codex plugin marketplace remove openalgo
```

## A server on your own computer

To try a change before it goes online, start the server with `npm run dev` in `server/`. Codex runs on your computer, so it
can use it:

```bash
codex mcp add openalgo-dev --url http://127.0.0.1:8788/mcp
```

`codex mcp remove openalgo-dev` takes it away again. ChatGPT and claude.ai cannot reach a server that runs only on your own
computer. How the server goes online: [docs/DEPLOY.md](docs/DEPLOY.md).

## Folders

```text
plugin/            the package: plugin.json, mcp.json, assets/, skills/
server/src/        the server and its tools
server/build/      scripts that turn the documentation into data files
server/data/       these data files (made by the scripts, not kept in git)
server/templates/  tested backtest templates
server/test/       tests
tools/             check and pack the plugin, fetch the sources
docs/              design, deployment, updates
sources/           copies of source repositories (not kept in git)
.agents/plugins/   lets Codex install the plugin from this folder
```

The rules for the content are in [docs/DESIGN.md](docs/DESIGN.md).

## Build and test

You need Node.js 22.18 or later and Python 3.10 or later. Next to this folder there must be `openalgo-docs`,
`openalgo-webpage`, `openalgo-charts`, `openalgo-cli` and `openalgo`, because the knowledge is made from them.

```bash
sh tools/update-sources.sh
cd server
npm ci
npm run build:data
npm run check
```

On Windows, run the first line in Git Bash.

The backtest templates have their own test, without a network and without orders. It needs a Python environment with
`openalgo`, `vectorbt`, `ccxt`, `pandas` and `pytest`, here `.venv-test`:

```bash
.venv-test/bin/python -m pytest tools/test_templates.py -q
```

Then check the plugin and make the ZIP file, from this folder:

```bash
python3 -B tools/check_plugin.py
python3 -B tools/pack.py
```

On Windows, use `python` instead of `python3`. The result is `dist/openalgo-assist.zip`. The same files always give the
same ZIP. To pack it with another server address for a private test, add `--url https://<your address>/mcp`; the lasting
address is in `plugin/mcp.json` and nowhere else in the package.

## Update

When the OpenAlgo documentation or a new version changes something: [docs/UPDATE.md](docs/UPDATE.md).

## Help

OpenAlgo is supported by its community: [docs.openalgo.in/community-support](https://docs.openalgo.in/community-support).

## License

- The plugin and everything outside `server/`: Apache License 2.0, see [LICENSE](LICENSE).
- The server in [server/](server): GNU Affero General Public License 3.0, the license of OpenAlgo, see
  [server/LICENSE](server/LICENSE). Its Flow checker is a translation of code from OpenAlgo.

OpenAlgo itself and its SDKs have their own licenses: [openalgo.in/licensing](https://openalgo.in/licensing). The
documentation that the server reads is not part of this repository.
