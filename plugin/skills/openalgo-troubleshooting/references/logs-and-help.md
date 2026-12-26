# Logs, and where to ask

## Which log answers which question

| Question | Look at |
|---|---|
| What went wrong inside OpenAlgo? | The window in which it runs, and `log/errors.jsonl` in the `openalgo` folder. It holds errors with all details and is always on |
| Did my webhook arrive, and with which code? | `/logs/traffic` |
| Which orders came through the API? | `/logs`; in sandbox mode the analyzer page |
| Is an IP address blocked? | `/logs/security` |
| Is it slow? | `/logs/latency` |
| Does the live feed work? | `/websocket/test` |
| What did a workflow do? | The run log in the Flow editor |
| What did a Python strategy print? | **View Logs** in the Python host |
| What did an AI program call through MCP? | `/admin/remote-mcp`, or `log/mcp.jsonl` |
| Docker | `docker compose logs --tail=100` |
| Server | `sudo journalctl -n 100 -u openalgo` |
| Command line | The same command with `--debug`; the key is hidden there |

There is no `openalgo.log`. A log file for each day exists only with `LOG_TO_FILE='True'` in `.env` and a restart; it is
then `log/openalgo_<date>.log`. For a fault that comes back rarely, switch it on.

OpenAlgo Desktop keeps its files in its own data folder:
https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/data-security-and-backups

## Before a log is shown to anybody

OpenAlgo hides keys in its logs, but no filter is perfect. Remove:

- API keys, tokens, secrets, webhook addresses with a secret part;
- client number, name, e-mail, phone;
- order numbers;
- IP address and domain, if it goes to a public place.

Never send `.env`, a file from `db`, or a screenshot of the broker's key page. Ten lines around the error say more than the
whole file. Say this **before** you ask for a log.

If a key did go out: make a new one on the API Key page. A broker secret is replaced at the broker.

## Where to ask

| What | Where |
|---|---|
| Questions, installation, "is this normal?" | Discord: https://www.openalgo.in/discord |
| A fault that others can repeat | https://github.com/marketcalls/openalgo/issues |
| Desktop | https://github.com/marketcalls/openalgo-desktop/issues |
| Command line | https://github.com/marketcalls/openalgo-cli/issues |
| Account, fixed IP, permission for the API, refused orders | The broker |
| A security hole | Privately, as `SECURITY.md` in the repository says. Never in public |

OpenAlgo is supported by its community. Nobody owes an answer, and none is certain during market hours. So nobody should
trade live with something they cannot stop themselves.

Page: https://docs.openalgo.in/community-support

## A report that gets an answer

Offer to write it for them. Fill in what is known, leave gaps visible:

> **What happens:** History for `BANKNIFTY` on `NSE_INDEX`, interval `5m`, comes back empty since this morning.
> **Expected:** Candles, as yesterday.
> **Steps:** `/playground`, history, start and end date 2026-12-24.
> **Tried:** Daily candles work. `RELIANCE` on `NSE` with `5m` works.
> **OpenAlgo:** version from the bottom of the dashboard, installed with the one-line installer
> **System:** Windows 11, Python 3.12
> **Broker:** (name)
> **Log:** (ten lines from `log/errors.jsonl`, keys and order numbers removed)

One fault for each report. A title with the symptom, not "please help".
