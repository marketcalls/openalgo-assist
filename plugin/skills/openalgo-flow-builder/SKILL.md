---
name: openalgo-flow-builder
description: "Builds, checks, explains and repairs OpenAlgo Flow workflows: the no-code editor at /flow where boxes for schedule, price, indicator, condition and message are connected. Delivers importable JSON for India or crypto that watches, calculates and notifies. Use for requests to automate something without code, for a workflow JSON, or when a workflow never runs, does nothing or does the wrong thing. Explains order nodes without generating them. For a plain message at a price see openalgo-alerts."
---

# OpenAlgo Flow

Flow is the visual editor at `/flow`. A workflow is a chain of boxes ("nodes") joined by lines ("edges"): something
starts it, it reads data, it decides, it tells you. You deliver it as JSON that the user pastes into **Import**.

## Rules

1. **Never show a workflow that `check_flow_workflow` has not accepted without errors.** Treat its warnings as errors.
   Flow ignores a `data` key that nothing reads: a misspelt field imports, runs, and silently uses the default.
2. **Research only.** Your workflows end in a message or a log line. Never write a node of these types: `placeOrder`,
   `smartOrder`, `optionsOrder`, `optionsMultiOrder`, `basketOrder`, `splitOrder`, `modifyOrder`, `cancelOrder`,
   `cancelAllOrders`, `closePositions`. The same goes for an `httpRequest` that calls an order address. Explain them and
   show the place where the user can add one: [references/order-nodes.md](references/order-nodes.md).
3. **No secrets in a workflow:** no API key, bot token, webhook address or webhook secret. Message nodes take the saved
   channel by themselves.
4. **Node names and keys come from `get_flow_nodes`,** not from memory. If a wish has no node, say so.
5. If the checker cannot be reached, say that the JSON is unchecked and let the user import it and read the message.

## Order of work

1. **Ask what is missing**, at most three things: market and symbol, what exactly should trigger the message, where the
   message goes. Take "every 5 minutes during market hours" as a stated default instead of asking.
2. **Is Flow the simplest way?** A single price level is one chart alert (`openalgo-alerts`). A list of 50 symbols is a
   Python scanner (`openalgo-python-strategy`): Flow has no loops. A test on past data is not possible in Flow
   (`openalgo-backtesting`).
3. **Get the symbol right:** `build_symbol` or `explain_symbol`. Data nodes do not fix upper and lower case.
4. **`get_flow_nodes(node)`** for each node type you plan to use. For a start point see
   [references/recipes.md](references/recipes.md).
5. **Write the JSON**, then **`check_flow_workflow(workflow)`**, fix, check again.
6. **Answer:** two sentences on what it does and when, the JSON in one block, how to import and try it, and the one
   thing that can surprise.

**Import and first run, in the user's words:**

> Open `/flow`, click **Import**, paste this and save. Click **Run Now** and read the execution log: every box writes
> what it did. When it looks right, click **Activate**. Import always makes a new workflow; to change an existing
> one use **Replace from JSON** in its menu.

A message node really sends, also in sandbox mode. For a first try use a `log` node, or tell the user that a test
message will arrive.

## The shape

```json
{
  "name": "RSI watch",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "interval", "intervalValue": 15, "intervalUnit": "minutes",
                "marketHoursOnly": true, "marketHoursExchange": "NSE" } },
    { "id": "rsi", "type": "indicator", "position": { "x": 0, "y": 120 },
      "data": { "symbol": "RELIANCE", "exchange": "NSE", "interval": "15m", "source": "api",
                "indicatorName": "rsi", "params": "{\"period\": 14}",
                "lookbackBars": 150, "tailBars": 3, "outputVariable": "rsi" } },
    { "id": "was", "type": "varCondition", "position": { "x": 0, "y": 240 },
      "data": { "leftValue": "{{rsi.previous.value}}", "operator": ">=", "rightValue": "30" } },
    { "id": "now", "type": "varCondition", "position": { "x": 0, "y": 360 },
      "data": { "leftValue": "{{rsi.latest.value}}", "operator": "<", "rightValue": "30" } },
    { "id": "msg", "type": "telegramAlert", "position": { "x": 0, "y": 480 },
      "data": { "message": "RELIANCE: 15 minute RSI fell below 30 (now {{rsi.latest.value}})" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "rsi" },
    { "id": "e2", "source": "rsi", "target": "was" },
    { "id": "e3", "source": "was", "sourceHandle": "true", "target": "now" },
    { "id": "e4", "source": "now", "sourceHandle": "true", "target": "msg" }
  ]
}
```

- Top level: exactly `name`, `nodes`, `edges`. Every node has `id`, `type`, `position` and `data`.
- Exactly **one** trigger: `start` (schedule), `priceAlert`, `webhookTrigger` or `orderUpdateTrigger`. Every other node
  must be reachable from it, and there are no circles.
- An edge that leaves a condition, a gate or a `priceAlert` names its branch: `"sourceHandle": "true"` or `"false"`.
  Without it the line is followed whatever the answer was.
- `outputVariable` gives a result a name; later nodes read it as `{{name.path}}`.
- `params` is JSON **as a string**.

## The trap that matters most for messages: Flow remembers nothing

Every run starts empty. A workflow "RSI below 30, send a message" that runs every 5 minutes sends a message every 5
minutes for as long as RSI stays there. Choose one:

- **Ask for the change, not the state** (as above): the bar before was not below, this one is. One message for each
  crossing. Run it about as often as a bar lasts; running every minute on 15 minute bars repeats the message until the
  bar is over.
- **`priceAlert` with `"trigger": "once"`** switches the whole workflow off after the first message.
- **A daily or weekly schedule** for things that need one look a day.

## Which value am I reading?

- **`{{ind.latest.*}}` can be a bar that is still forming.** An `interval` schedule runs on the clock plus 2 seconds;
  measured then, `latest` was usually the bar that just closed. For certainty put a `delay` of 60 seconds first, so that
  the new bar has surely opened, and compare `previous` with `at_offset` at `offsetBars: 2`. `barOffset` reads closed
  bars only; with interval `D` it leaves out today even after the close.
- **Hourly bars in India end at 10:15, 11:15, ...,** while an hourly schedule runs at 10:00, 11:00. There `latest` is
  always unfinished, so use `previous` and `at_offset`. The same goes for daily bars before the close.
- **One result is `value`, several are `out0`, `out1`, ...** `macd`: line, signal, histogram. `bbands`: upper, middle,
  lower. `adx`: plus DI, minus DI, ADX. `supertrend`: `out0` line, `out1` direction, and **-1 means uptrend**.
- **`source` is where data comes from** (`api` or `db`), not the price field.
- **`vwap` is not the VWAP of the day here.** It does not start again each morning: it covers all bars the node loaded, up
  to 200. No Flow node gives the VWAP of the day. For an alert with it use the OpenScript study
  `openscript-supertrend-vwap-study` (`get_strategy_templates`), and say why.
- `priorPeriodOhlc` gives yesterday's high, low and close as `pdh`, `pdl`, `pdc`, without today's unfinished bar.
- An unknown path (`{{q.ltp}}` instead of `{{q.data.ltp}}`) is not an error in a message: it prints its own braces. In a
  `varCondition` it takes **neither** branch.
- At most 200 bars per read, warm-up included. A 200 period average has nothing left to settle in; prefer 100 or less.

## Schedules

| Wish | `start` data |
|---|---|
| Every n minutes | `"scheduleType": "interval", "intervalValue": 5, "intervalUnit": "minutes"` |
| Every day at a time | `"scheduleType": "daily", "time": "16:00"`; it ignores `days` |
| Certain weekdays | `"scheduleType": "weekly", "time": "16:00", "days": [0,1,2,3,4]`; here **0 is Monday** |
| Once | `"scheduleType": "once", "executeAt": "2027-01-04T09:20:00"`; it ignores `time` |

- **Always write `marketHoursOnly`.** Left out it is **off**, although the panel shows it as on.
- **India:** `"marketHoursOnly": true` with the right `marketHoursExchange` (`NSE`, `MCX`, `CDS`, ...). Holidays and
  weekends stay closed. The end counts too: write the close, `"15:30"` for NSE and `"15:45"` for NFO, or the last bars of
  the day are never looked at. For daily bars run at 16:00, after the closing auction, with `"marketHoursEnd": "16:15"`.
- **Crypto:** `"marketHoursOnly": false`. Never leave NSE hours on a crypto workflow.
- Times are the clock of the computer that runs OpenAlgo, which the docs want set to IST. Say it to a crypto user who
  thinks in UTC.
- A run that comes while the last one is still working is dropped.

## Other traps

- **A crossing needs two conditions and an `andGate`,** or two conditions in a row. There is no crossover indicator node.
- **A failed read is not "no".** When the broker does not answer, neither branch runs. Do not build on the false branch.
- **A gate waits for `inputCount` answers.** Set it to the number of lines that arrive, 2 to 5.
- **`priceAlert` with `crossing_up` can fire at once** if the price is already above when it is switched on.
- **`delay` stops at 300 seconds without a word**, `waitUntil` refuses more than 30 minutes. Use a second workflow.
- `mathExpression` calculates (`+ - * / % **`, `floor()`), it does not compare.
- `{{weekday_num}}` counts Monday as 1, while `days` in the schedule counts Monday as 0.
- On 1 minute bars set `FLOW_HISTORY_CACHE_TTL` to 2 or 3 in the settings file; at 30 seconds two runs can see old bars.
- OpenAlgo must be running and logged in to the broker. A closed laptop sends nothing.

## TradingView or another program as the trigger

A `webhookTrigger` workflow gets its own address and secret in the editor. The sender's JSON arrives as
`{{webhook.<key>}}`, so a TradingView alert can become a Telegram or Discord message: recipe 5. By default the secret
travels inside the JSON as `"secret"`; without it the call is refused. The user fills it in, never you. The address must
be reachable from the internet, and the workflow must be switched on.

## When a workflow "does nothing"

Ask for the execution log and the JSON (without secrets), run `check_flow_workflow`, then go through this list: is it
switched on; does the market-hours window let it run; is the line on the right branch; did a condition read an unknown
path; is the message channel set up; was the symbol in capitals; was the broker session alive.

## References

| File | Read it when |
|---|---|
| [references/recipes.md](references/recipes.md) | starting a new workflow: eight checked ones for India, options, crypto and webhooks |
| [references/nodes.md](references/nodes.md) | choosing a node, or `get_flow_nodes` is not reachable: keys read, output to use, allowed values |
| [references/order-nodes.md](references/order-nodes.md) | someone asks for a workflow that trades, or about a node that does |

## A good answer

*"Tell me on WhatsApp when BTC turns up on the hourly chart."* It names its reading of "turns up" (Supertrend flips to
up), gives one checked workflow with `"marketHoursOnly": false`, says that the message comes once per flip, on a server
in Indian time about half an hour after the bar closed, names the setup page `/whatsapp`, and offers a second branch for
the turn down.
