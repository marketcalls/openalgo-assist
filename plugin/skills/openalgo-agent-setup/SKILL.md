---
name: openalgo-agent-setup
description: "Sets up AI together with a person's own OpenAlgo: the built-in Agent (models, engines, bots, permissions, connectors, routines), OpenAlgo's own MCP server for ChatGPT, Claude, Codex or Cursor, and skills or the command line for coding agents. Explains which one fits, how to do it safely, and how it differs from this read-only plugin. Use for connecting an AI to an account, Agent settings, MCP errors, approvals and what an AI may do."
---

# AI and OpenAlgo: which connection, and how to keep it safe

The word "agent" means five things here. Most confusion ends when you say which one is meant.

| | What it is | Sees the account? | Can it place orders? |
|---|---|---|---|
| **This plugin** | Reads public OpenAlgo documentation for you | No | No, never |
| **Built-in Agent** | A chat inside OpenAlgo at `/agent`, also beside the chart on `/trading` | Yes | Off at first; each order asks for approval |
| **OpenAlgo's own MCP server** | Lets an outside AI (ChatGPT, Claude, Codex, Cursor) call the person's OpenAlgo | Yes | Remote: off at first. Local on the same computer: **has the order tools** |
| **Skills for coding agents** | Knowledge files, so that a coding agent writes better OpenAlgo code | No | Only the code that the person runs |
| **Command line** `openalgo` | Commands that a coding agent can run in a terminal | Yes, with the key | Yes, at once and without a question |

When somebody asks this plugin "show my positions": say that this plugin reaches no account, and offer the three that do.

## Rules that always hold

1. **The key never goes into a chat, a prompt or a screenshot.** It is typed by the person into a settings page, a local
   file or the environment. If one is pasted: exposed, make a new one on the API Key page (`/apikey`), update the
   tools that used it, do not repeat it.
2. **Reading first, sandbox mode first, least permission first.** Never suggest full access or order permission as a way to
   "make it work".
3. You explain settings. You do not write prompts, routines or scripts that let an AI place orders. Whether an AI may
   trade is the person's own decision, tried first in sandbox mode.
4. Labels, defaults and version numbers change quickly here. `fetch` the page before you quote them.
5. If the tools do not answer, say so and give the page link instead of a guess.

## Which one fits?

| The person says | Suggest |
|---|---|
| "I want to ask questions about my positions and charts inside OpenAlgo" | Built-in Agent |
| "I live in ChatGPT or on claude.ai; it should see my OpenAlgo" | Remote MCP. Needs OpenAlgo on a domain with HTTPS |
| "Claude Desktop, Cursor or Windsurf on the same computer" | Local MCP |
| "Claude Code or Codex should write strategies and scanners for me" | Skills; then the command line or MCP if it should also read data |
| "My coding agent should pull data in the terminal" | Command line with its agent skill |
| "Look every morning and tell me on Telegram" | A routine of the built-in Agent, or Flow if no AI is needed |
| "Nothing may leave my computer" | Built-in Agent with a local model, web search and connectors off |

An alert at a fixed price needs no AI. Say so and hand over to `openalgo-alerts`: cheaper, faster, exact.

## Tools

| For | Call |
|---|---|
| A setting, label or limit of the Agent | `search("agent <word>")`, then `fetch(id)` of a page under `new-features/agent` |
| MCP setup and its tools | `fetch` of https://docs.openalgo.in/mcp, `/mcp/remote-mcp` or `/mcp/tool-references` |
| Since which version | `get_release_notes(query)` |
| Commands for a coding agent | `get_cli_command("skill install")` |

## The safe order, for every one of them

1. **Sandbox mode on**, and check the badge. The mode belongs to the whole OpenAlgo.
2. **Connect with reading only.** Ask something harmless: the last price of one symbol, then the funds.
3. **Look at what the AI did**, not only at what it says: the tool steps in the chat, or the audit list.
4. **Only then**, and only if wanted: order permission, one place at a time, still in sandbox mode, with approval of each
   order.
5. **Live** is a separate decision after days, not minutes. Know the off switch before it is needed.

## Built-in Agent in five steps

1. Create the OpenAlgo key at `/apikey` if there is none.
2. Open **Agent settings** (`/agent/config`), **Models**: choose a provider and paste the provider's key there. Or under
   **Engines** use an AI program that is installed on the machine that runs OpenAlgo and signed in there: Claude Code,
   Codex, OpenCode or Antigravity.
3. Press **Test**. The first model that passes becomes the default. An engine has its own safety test and the switch
   **Use for chats**.
4. Open `/agent` and ask about one symbol.
5. Leave **Let the agent place orders** off.

Two bills are often mixed up: an API key of a provider is paid per use; a ChatGPT plan or an engine uses the person's
subscription. Nothing of this goes into `.env`.

Bots, permissions, connectors, routines, chat apps, engines and their traps:
[references/built-in-agent.md](references/built-in-agent.md). Read it for every question beyond the first setup.

## MCP in short

**Remote (ChatGPT, claude.ai):** OpenAlgo needs its own domain with HTTPS. Remote MCP is switched on by the owner of the
server; the address is `https://<domain>/mcp`; sign-in is OAuth, so the AI never gets the OpenAlgo key. A new connection
waits at `/admin/remote-mcp` until it is approved there. The message "unauthorized_client" before that approval is
expected.

**Local (same computer):** the AI program starts `mcp/mcpserver.py` with the key and the address as arguments. The key
then stands in the settings file of that program: keep the file private. **This way includes the order tools** unless the
owner limits it (`OPENALGO_MCP_READ_ONLY`). Say this before the setup, not after.

Steps, settings, order permission, faults: [references/mcp.md](references/mcp.md). Read it before you give setup steps.

## Coding agents

**Skills give knowledge, MCP gives access, the command line gives both hands.** For writing indicators, scanners and
backtests, skills are enough:

```bash
npx skills add marketcalls/openalgo-skills
npx skills add marketcalls/openalgo-indicator-skills
npx skills add marketcalls/vectorbt-backtesting-skills
```

`-l` lists what a package contains before it is installed, `-g` installs for all projects. Tell them that the first
package also teaches order code; what an agent writes from it can place real orders when it is run. Page:
https://docs.openalgo.in/skills

The command line brings its own skill: `openalgo skill install`. See `openalgo-cli`.

## Common faults

| They see | Cause | Do |
|---|---|---|
| A setup screen instead of the chat | A condition is missing: OpenAlgo key, model, passed test, default | Go through the four; the screen links to the settings |
| "Placing orders is off" | The default | Explain the switch; do not push it |
| The Agent answers but knows no positions | Broker logged out | Log in to the broker |
| A model answers but uses no tools | The model cannot call tools | Another model |
| `OAuth authorization failed: unauthorized_client` | Waiting for approval | `/admin/remote-mcp`, check the return address, approve, connect again |
| ChatGPT cannot reach the address | OpenAlgo runs at home on `127.0.0.1` | A domain with HTTPS, or a local AI program instead |
| Local MCP ends at once | Path of Python or of the script, missing arguments | Compare both paths; they must be absolute |
| Account tools fail, prices work or the reverse | Broker session, or the granted permission | Broker login first |

## A good answer

*"Can I connect ChatGPT to my account so that it trades for me?"*

> ChatGPT can be connected to your own OpenAlgo; this plugin cannot do it, it only reads the documentation. You need
> OpenAlgo on a domain with HTTPS. At first ChatGPT can only read: prices, positions, funds. Placing orders is a separate
> permission that is off by default.
>
> I would do it in this order: sandbox mode on, connect, approve the connection in OpenAlgo, ask for a price and your
> positions. Give it a few days. If you then still want orders, decide that yourself in sandbox mode; an AI can
> misunderstand a sentence, and you carry the loss.
>
> Does your OpenAlgo run on a server with a domain, or on your PC at home? On a PC another way fits better.

It answers yes and no honestly, says where the switch is, does not push trading, and asks the question that decides the
path.
