# Recipes: files, scripts, schedules, streams

Read this before writing more than a single command. Everything here reads; nothing changes an account. Check each
command with `get_cli_command` before you hand it over, and replace expiries: they run out.

## Files

```bash
openalgo position list --csv > positions.csv
openalgo data history --symbol BTCUSDFUT --exchange CRYPTO --interval 1h \
  --start-date 2026-12-01 --end-date 2026-12-26 --csv > btc.csv
openalgo symbol instruments --exchange NFO --format csv > nfo.csv
```

PowerShell writes a file like this:

```powershell
openalgo position list --csv | Set-Content positions.csv
```

`--jq` runs before `--csv`, so columns can be chosen and renamed:

```bash
openalgo option chain --underlying NIFTY --exchange NSE_INDEX --expiry-date <DDMMMYY> --strike-count 5 \
  --csv --jq '[.chain[] | {strike, call: .ce.ltp, put: .pe.ltp}]'
```

## Only one value

```bash
openalgo data quote --symbol SBIN --exchange NSE --jq '.data.ltp'
openalgo symbol get --symbol <symbol> --exchange NFO --jq '.data.lotsize'
openalgo analyzer status
```

`--schema` shows the names to use in `--jq`. A text comes back with its quotation marks.

## Several symbols

```bash
openalgo data quotes --symbols '[{"symbol":"RELIANCE","exchange":"NSE"},{"symbol":"INFY","exchange":"NSE"}]'
```

A list can come from a file: `--symbols @watchlist.json`. In PowerShell put it in quotes: `--symbols "@watchlist.json"`.
Windows PowerShell 5.1 and the Command Prompt spoil double quotes inside a command; a file avoids the problem.

## A script that stops cleanly

```bash
#!/bin/sh
# Needs a saved profile, or OPENALGO_API_KEY and OPENALGO_HOST in the environment.
if ! openalgo ping --quiet > /dev/null; then
  echo "OpenAlgo is not ready: server, broker login or key." >&2
  exit 1
fi
openalgo data history --symbol SBIN --exchange NSE --interval D \
  --start-date 2026-01-01 --end-date 2026-12-26 --csv --quiet > sbin.csv
```

- Test the exit code, not the text of the error.
- `--quiet` leaves only data. Leave it out while you look for a fault, because it hides the hints.
- The program repeats a read by itself when the server is busy. Do not build a second loop around it.

## On a schedule

- Use the full path of the program (`command -v openalgo` shows it), because cron does not know your PATH.
- The broker must be logged in at that time. For Indian brokers that means a login each trading day, so a job at night
  or before the login fails with exit code 2.
- cron uses the clock of the computer. A server may run in UTC: 15:35 in India is 10:05 UTC.
- Check the calendar first: `openalgo market timings --date <YYYY-MM-DD>`. Crypto has no closing time.
- Keep the key out of the crontab line; a saved profile of the same user is enough.

## Live prices

```bash
openalgo stream ltp --symbols NSE:RELIANCE,NSE:SBIN --count 5
openalgo stream quote --symbols CRYPTO:BTCUSDFUT --duration 30s
openalgo stream ltp --symbols NSE:INFY --duration 6h --quiet >> ticks.ndjson
```

- One JSON object per line. `--csv` does not work here; `--jq` does.
- Always give `--count` or `--duration` in a script or for an agent. Without them it runs until Ctrl+C.
- After a lost connection it ends with exit code 1; it does not reconnect. A long recording needs a loop around it.

## Past performance of a portfolio

```bash
openalgo portfolio backtest --holdings '[{"symbol":"RELIANCE","weight":60},{"symbol":"INFY","weight":40}]' \
  --start-date 2023-01-01 --end-date 2025-12-31
openalgo sip backtest --symbol INFY --start-date 2020-01-01 --end-date 2025-12-31 --amount 5000 \
  --include-grids=false --jq '.headline'
```

Results describe the past. For a strategy with entries and exits use the skill `openalgo-backtesting`.

## Any other endpoint

`openalgo api` sends a request to a path below `/api/v1` and adds the key. Use it only for reading:

```bash
openalgo api POST /intervals
openalgo api GET /instruments --query "exchange=NSE"
```

It skips the checks of the normal commands and has no dry run, so it is the wrong way to try something out.

Page: https://docs.openalgo.in/cli/output-and-automation
