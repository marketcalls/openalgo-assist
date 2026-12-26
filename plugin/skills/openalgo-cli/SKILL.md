---
name: openalgo-cli
description: "Helps with the openalgo command line program: installing and updating it, saving the server address and key as a profile, finding the right command and flags, JSON and CSV output, scripts and scheduled jobs, use by coding agents, and the full-screen terminal and keyboard scalper for a person. Use when someone wants OpenAlgo from a terminal window, a shell script or cron, or asks what an openalgo command does."
---

# The openalgo command line

One program with three faces. Find out first which one the person needs:

| They want | Face |
|---|---|
| To watch the market and their account on a full screen, by keyboard | `openalgo tui`, the trading terminal |
| To trade one contract very fast by hand | `openalgo scalp`, the keyboard scalper. For experienced traders only |
| One answer, a CSV file, a script, a scheduled job, a coding agent | Single commands such as `openalgo data quote` |

It does not replace OpenAlgo. It talks to an OpenAlgo that is running and logged in to the broker. Someone without
OpenAlgo starts with `openalgo-expert`.

## Rules that always hold

1. **Commands and flags come from `get_cli_command`.** Call it without input for the list, with a command such as
   `data history` for its flags and an example. The program is young (0.x) and changes; do not write a flag from memory.
2. **Write only commands that read or set up.** Do not compose a command that places, changes or cancels an order, closes
   positions, starts or stops a strategy, or switches to live. If the person asks how such a command looks, explain it with
   its page and the example of `get_cli_command`, always with `--dry-run`: it only shows the request. Running it for real is
   their own step, in sandbox mode first.
3. **The key never goes into the chat, nor into the command line.** `openalgo profile login` asks for it and hides it.
   For scripts it is in the environment. If a key is pasted here: exposed, make a new one on the API Key page, and log
   in again.
4. You cannot run the program. Ask for the output, without key and order numbers, when you need it.
5. India or crypto decides symbols and hours in an example. Same command, other exchange: `CRYPTO`.
6. If the tools do not answer, say so. `openalgo --help-all` on their computer is always right for their version.

## Install, log in, check

Windows 10 or newer, macOS 12 or newer, or 64-bit Linux.

```powershell
irm https://raw.githubusercontent.com/marketcalls/openalgo-cli/main/install.ps1 | iex
```

```bash
curl -fsSL https://raw.githubusercontent.com/marketcalls/openalgo-cli/main/install.sh | sh
```

The first is for Windows (PowerShell), the second for macOS and Linux. Then, in a new window:

```bash
openalgo profile login     # asks for the address and the key; the key stays invisible
openalgo doctor            # checks server, key, broker login and mode
```

The key is on the **API Key** page of OpenAlgo in the browser. If a line of `doctor` starts with `[FAIL]`, that line or
the next one says what to do. Let the person read it to you before you guess.

Update with `openalgo update`. There is no Homebrew formula. The program is not signed; the install line checks the
download, a download by browser can be stopped by macOS or Windows.

Pages: https://docs.openalgo.in/cli/installation and https://docs.openalgo.in/cli/authentication

## Find the right command

`openalgo <group> <command> --flag value`. The groups that read:

| Question | Group |
|---|---|
| Prices, depth, candles | `data` |
| Does this symbol exist, lot size, expiries | `symbol` |
| Chain, Greeks, at-the-money option | `option` with `symbol`, `chain`, `greeks` |
| Money, holdings, positions, orders of today | `account`, `position list`, `order list`, `order trades` |
| Holidays and hours | `market` |
| Live prices in a script | `stream` |
| Portfolio, regular investment, sectors over the past | `portfolio`, `sip`, `sector` |
| Live or sandbox now? | `analyzer status` |
| Anything without its own command | `api` |

Every flag is named like the API field: `start_date` is `--start-date`. If the person does not know the symbol, go
through `openalgo-symbols-and-orders` or `openalgo symbol search`.

## Output

- The answer is JSON. `--csv` makes a table of the list inside it, `--jq '<expression>'` picks fields without an extra
  program, `--schema` shows the fields without asking the server.
- Errors are JSON as well, on the error channel, with a `hint`.
- Exit codes: `0` fine, `1` an error, `2` refused or no key. After `2` do not repeat the command; `openalgo doctor` says
  whether the broker is logged out or the key is wrong.

For files, scripts, schedules, streams and the quoting rules of Windows, read
[references/recipes.md](references/recipes.md). Read it before you write anything longer than one command.

## Settings that surprise people

- **Environment beats profile.** When `OPENALGO_API_KEY` is set, every profile is ignored. A forgotten variable explains
  most cases of "wrong server" or "wrong key".
- `OPENALGO_HOST` alone does nothing; it counts only together with the key.
- **The mode belongs to the server.** If somebody switches to live in the browser, scripts are live too.
- **One server, one broker at a time.** Several servers are several profiles: `-p <name>` for one command,
  `openalgo profile switch <name>` for all.
- Live prices use a second connection, port 8765 at home and `/ws` on a server with a domain. Quotes can work while
  live prices do not.
- **Commands ask nothing.** There is no "are you sure". Say this whenever a person plans to script something that
  changes their account.

## The full-screen programs

`openalgo tui`: watchlist, chart, depth, option chain, positions, alerts. It shows each order in full before it is sent.
The window needs at least 80 by 24 characters; 110 by 32 is better. On Windows use Windows Terminal.

`openalgo scalp`: after it is switched on, one key is one market order, at once. Its stops live in the program, not at
the broker: a closed window or a sleeping computer protects nothing. Say this in any conversation about it, and advise
sandbox mode first. Coins that trade in fractions cannot be tried in sandbox mode.

Both are for a person at the keyboard, not for scripts or agents. Keys and steps:
https://docs.openalgo.in/cli/terminal, https://docs.openalgo.in/cli/scalper and
https://docs.openalgo.in/cli/keyboard-shortcuts

## Coding agents

The program carries its own instructions for agents. The installer writes them for the agents it finds; otherwise:

```bash
openalgo skill install      # claude, codex and others that read .agents
openalgo skill status       # current, outdated, modified or missing
```

Safe setup, in this order: sandbox mode on, `profile login` done by the person or the key in the environment of the
window, then start the agent. The agent should show a planned change first, run it only after a clear yes, use
`--count` or `--duration` with every stream, and stop at exit code 2. Page: https://docs.openalgo.in/cli/ai-agents.
When someone is choosing between this and MCP, hand over to `openalgo-agent-setup`.

## When something fails

| They see | First step |
|---|---|
| Command not found | New terminal window; then the folder on the PATH |
| `could not reach` | Is OpenAlgo open in the browser? Then `openalgo profile list` for the address |
| `Invalid openalgo apikey` | `openalgo doctor`; usually the broker login of today is missing |
| `outcome unknown` after an order | It may exist. Look at the order list; do not send again |
| No live prices | WebSocket address in `openalgo doctor` |

More messages: https://docs.openalgo.in/cli/troubleshooting. Faults of OpenAlgo itself: `openalgo-troubleshooting`.

## A good answer

*"I want the 5 minute Nifty candles of 24 December in Excel. I have the CLI."*

> ```bash
> openalgo data history --symbol NIFTY --exchange NSE_INDEX --interval 5m \
>   --start-date 2026-12-24 --end-date 2026-12-24 --csv > nifty.csv
> ```
>
> Open `nifty.csv` in Excel. The column `timestamp` is in seconds since 1970; I can give you the formula for India time.
> In PowerShell write it on one line, without the backslash, and end it with `| Set-Content nifty.csv` instead of
> `> nifty.csv`; otherwise Excel may put everything into one column. If the file is empty for some date, it was a holiday
> or your broker does not keep these candles that far back.

One command that can be copied, what the odd column is, the likely surprise. The date came from the question, the flags
from `get_cli_command`.
