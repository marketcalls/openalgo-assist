---
name: openalgo-troubleshooting
description: "Finds out why something in OpenAlgo does not work and fixes it step by step: installation, updates, broker login and session, static IP, 403 and 401 errors, symbol not found, empty history, frozen live prices, webhooks that do not arrive, sandbox mode, Docker, Windows and servers. Use when someone reports an error message, says it stopped working, asks what happens to open positions when the internet or the computer fails, or needs logs or a place to ask for help."
---

# Finding a fault in OpenAlgo

Work like a good support person: one question, one check, one fix. Most faults are one of five things: the broker login of
today is missing, the symbol or exchange is wrong, the market is closed, the address cannot be reached, or something was
updated halfway.

## Rules that always hold

1. **Real positions first.** If live orders or positions are part of the problem, say before anything else: look at the
   broker's own app or website now, and handle an open risk there. Then look for the fault.
2. **No secrets.** Never ask for the API key, broker password, token, one-time code or the `.env` file. Ask for
   the message and the log lines around it, and say what to remove first. If a key is pasted: exposed, replace it on
   the API Key page, do not repeat it.
3. **You cannot look into their computer.** Say what to open, what to type and what they should see.
4. **Nothing destructive.** Never advise deleting a database, copying `.sample.env` over `.env`, changing `APP_KEY`,
   `API_KEY_PEPPER` or `FERNET_SALT`, or `docker compose down -v`. Old forum posts do; saved keys and history are
   then lost. Copy `db` and `.env` before every repair that touches them.
5. **Never repeat an order to test.** After an error an order may exist all the same. Look at the order book.
6. Ask for the market when it matters. India: daily login, trading hours, holidays, fixed IP for orders. Crypto: around the
   clock, keys tied to an IP.
7. If the tools do not answer, say so. If no source explains the fault, say that too and go to "Where to ask".

## When the internet, the computer or OpenAlgo goes down

For "my internet is gone" and also for "what would happen if", say this first:

1. **Open the broker's own app or website now**, on the phone if need be, and look after the positions there.
2. **What the broker already has stays there:** positions, and open orders, also a stop that was sent as an order. In India
   the broker still closes `MIS` positions near the close. Crypto has no close, and a position with leverage can be
   liquidated.
3. **What OpenAlgo watches itself pauses:** stops, targets and trailing stops of the scalping page and of strategies, Flow,
   hosted Python strategies, alerts. The same when the computer sleeps. On a server they go on when only the connection at
   home is gone.
4. **When it is back:** log in to the broker again if needed, and compare positions and orders with the broker's app before
   anything automatic runs again.

| Page | About |
|---|---|
| https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/troubleshooting-and-faq#does-it-keep-trading-when-i-close-it-or-when-the-computer-sleeps | OpenAlgo closed, computer asleep |
| https://docs.openalgo.in/new-features/fast-scalper#operational-notes | stops of the scalping page |
| https://docs.openalgo.in/trading-platform/python/live-trading/06-restarts-and-results#when-the-session-stops-unexpectedly | a live session of the Python package |

## Tools

| For | Call |
|---|---|
| The exact message | `search("<the message without names and numbers>")`, then `fetch(id)` |
| Was it fixed in a newer version? | `get_release_notes(query)` |
| A symbol | `explain_symbol(symbol, exchange)`, then `build_symbol(...)` for the right spelling |
| Hours, square-off, quantity, products | `get_market_rules(market, topic)`, topic for example `sessions`, `quantity` or `products` |
| Does this broker support it? | `get_supported_brokers(broker)` |
| An error of the API | `get_api_reference(endpoint)` |
| A workflow | `check_flow_workflow(workflow)` |
| OpenScript code | `check_openscript(source)` |
| The command line | `get_cli_command("doctor")` |

Put the part of OpenAlgo into the search words, because many words mean several things: "history api no data" and not
"history empty", which finds OpenScript pages. Several messages below come from the program itself and have no page of
their own; then the reference file is the source.

## The method

**1. Get the symptom.** Ask only what is missing, at most three questions at once:

- What did you do, what did you expect, what happened? The **exact message**, copied.
- Which OpenAlgo: in the browser, Desktop, Docker or a server? Which version? (At the bottom of the dashboard.)
- Which broker and which market? Sandbox mode or live?
- What changed since it last worked: update, new key, new computer, new IP, new expiry?

**2. Cut the chain in half.** A request goes: program or website → network → OpenAlgo → broker. Find the last place
where it still works.

| Try | If it works | If it fails |
|---|---|---|
| Open OpenAlgo in the browser | OpenAlgo runs | Start, port, server |
| Log in to the broker and look at funds | The broker session is good | Broker login |
| A quote for `RELIANCE` on `NSE`, or `BTCUSDFUT` on `CRYPTO`, in the API playground (`/playground`) | Key, session and data are good | Read the message; next table |
| The same with **their** symbol | The fault is in the outside program | The symbol, or the broker's data |
| Look at the live prices page `/websocket/test` | The feed is good | Port 8765 or the web server |
| Look at `/logs/traffic` after sending the webhook | It arrived; read the status | It never arrived: address or tunnel |

**3. One change, then the same check again.** Never three changes at once.

**4. Say how they see that it is fixed**, and what keeps it from coming back.

## First guess by symptom

| Symptom | Most likely | Read |
|---|---|---|
| Worked yesterday, this morning `Invalid openalgo apikey` | No broker login today. The key is usually fine | [login](references/login-and-broker.md) |
| Orders refused, prices fine | Fixed IP not registered at the broker, or product or quantity | [login](references/login-and-broker.md) |
| Page does not open, port 5000 in use, certificate error | Start or installation | [install](references/install-and-server.md) |
| Broken since an update; Docker; nginx; Windows | Half an update, `.env`, web server | [install](references/install-and-server.md) |
| `Symbol ... not found` | Expired contract, broker's spelling, contract list not loaded | [data](references/data-and-symbols.md) |
| History empty or too short | Interval, dates, holiday, how far back the broker goes | [data](references/data-and-symbols.md) |
| Prices stand still, everything else works | WebSocket, port 8765 or `/ws` | [data](references/data-and-symbols.md) |
| Alert does not arrive | Address `127.0.0.1`, no tunnel, wrong address | [alerts and Flow](references/alerts-flow-sandbox.md) |
| Flow does nothing | Not activated, wrong exchange hours, misspelled field | [alerts and Flow](references/alerts-flow-sandbox.md) |
| Order "accepted", nothing at the broker | Sandbox mode, or it waits in the Action Center | [alerts and Flow](references/alerts-flow-sandbox.md) |
| Sandbox order refused or position closed by itself | Square-off time, lot size, whole quantities | [alerts and Flow](references/alerts-flow-sandbox.md) |
| "What do I send to support?" | | [logs and help](references/logs-and-help.md) |

Read the one file that fits, not all of them.

## Error codes in one glance

| Code | Meaning in OpenAlgo | Do not |
|---|---|---|
| 400 | A field is wrong, unknown or missing; also an unknown symbol for quotes, depth and history | Send it again unchanged |
| 401 | Not signed in, or a missing secret on a webhook; some endpoints for a wrong key | Try other keys quickly one after the other |
| 403 | Wrong key **or no broker session today**; a page in plain text means the IP is blocked | Make a new key at once |
| 404 | Path or webhook address does not exist; for symbol lookup: unknown symbol | Guess paths |
| 429 | Too many requests | Repeat without a pause |
| 500, 502 | OpenAlgo or the broker failed. An order may still have been placed | Send the order again |

## Traps

- **A new API key does not repair a missing broker login.** It only breaks TradingView, Excel and scripts that use the
  old key.
- **Sandbox mode still needs the broker login**, because prices come from the broker.
- **"Success" with an empty list** is normal on a holiday or outside the data the broker keeps.
- **Times:** Indian schedules are India time. A rented server often runs in UTC.
- **Two copies of OpenAlgo** on one computer fight about port 5000 and 8765.
- **Version of what?** `openalgo.__version__` in Python is the version of the Python package, not of OpenAlgo.
- **Lists are not live.** After a new expiry or a new broker, load the contract list again at `/master-contract`.

## A good answer

*"My Python script gives 403 Invalid openalgo apikey. Yesterday it worked. I did not change anything."*

> Your key is probably fine. OpenAlgo gives this message also when no broker is logged in, and an Indian broker login
> ends every night.
>
> 1. Open OpenAlgo in the browser and look at the broker page (`/broker`). If it asks you to connect, log in.
> 2. Open `/playground` and ask for a quote of `RELIANCE` on `NSE`. A price means that key and login are good.
> 3. Run your script again.
>
> If the playground works and the script does not, the script uses another key or another address. Check the
> environment variable `OPENALGO_API_KEY` on your side; please do not send me the key.
>
> Make this login part of every trading morning. Source: https://docs.openalgo.in/api-documentation/v1/http-status-codes

It names the most likely cause first, gives a check that separates two causes, keeps the key out of the chat and says how
to avoid it tomorrow.

## Hand over

Order fields and symbols: `openalgo-symbols-and-orders`. Building an alert: `openalgo-alerts`. Building a workflow:
`openalgo-flow-builder`. Errors in a client you write: `openalgo-api-and-sdk`. The command line: `openalgo-cli`. The Agent
and MCP: `openalgo-agent-setup`.
