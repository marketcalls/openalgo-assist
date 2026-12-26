# Checked workflows to start from

Each one passes OpenAlgo's import check without a warning. They watch and tell; none of them trades. Change symbol,
levels and message channel, then run `check_flow_workflow` again.

| Recipe | Market | Starts by |
|---|---|---|
| 1. EMA crossover after the close | India | weekly schedule |
| 2. Breakout above yesterday's high, with a retest | India | every 5 minutes |
| 3. Supertrend turns on hourly bars | Crypto | every hour, day and night |
| 4. Price reaches a level, once | Crypto or India | price alert |
| 5. TradingView alert becomes a message | any | webhook |
| 6. First trading day of the month | India | daily schedule |
| 7. Market summary in the evening | India | weekly schedule |

Message nodes: `telegramAlert`, `slackAlert` and `discordAlert` read only `message`; `whatsappAlert` also reads `to`
(digits with country code; left out, the message goes to the paired phone itself). They are interchangeable.

## 1. EMA crossover after the close (India, daily bars)

A crossover is two facts: fast is above slow now, and was not on the bar before. The run at 15:45 is after the NSE close,
so `latest` is the finished day; `marketHoursEnd` is moved to 16:00, otherwise the run would be skipped.

```json
{
  "name": "NIFTY EMA 9 and 21 crossover",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "weekly", "time": "15:45", "days": [0, 1, 2, 3, 4], "marketHoursOnly": true,
                "marketHoursStart": "09:15", "marketHoursEnd": "16:00", "marketHoursExchange": "NSE" } },
    { "id": "f", "type": "indicator", "position": { "x": 0, "y": 120 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "D", "source": "api", "indicatorName": "ema",
                "params": "{\"period\": 9}", "lookbackBars": 150, "tailBars": 3, "outputVariable": "fast" } },
    { "id": "s", "type": "indicator", "position": { "x": 0, "y": 240 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "D", "source": "api", "indicatorName": "ema",
                "params": "{\"period\": 21}", "lookbackBars": 150, "tailBars": 3, "outputVariable": "slow" } },
    { "id": "now", "type": "varCondition", "position": { "x": -140, "y": 360 },
      "data": { "leftValue": "{{fast.latest.value}}", "operator": ">", "rightValue": "{{slow.latest.value}}" } },
    { "id": "was", "type": "varCondition", "position": { "x": 140, "y": 360 },
      "data": { "leftValue": "{{fast.previous.value}}", "operator": "<=", "rightValue": "{{slow.previous.value}}" } },
    { "id": "both", "type": "andGate", "position": { "x": 0, "y": 480 }, "data": { "inputCount": 2 } },
    { "id": "msg", "type": "telegramAlert", "position": { "x": -140, "y": 600 },
      "data": { "message": "NIFTY daily: EMA 9 crossed above EMA 21 ({{fast.latest.value}} / {{slow.latest.value}})" } },
    { "id": "no", "type": "log", "position": { "x": 140, "y": 600 },
      "data": { "message": "No crossover today: {{fast.latest.value}} / {{slow.latest.value}}", "level": "info" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "f" },
    { "id": "e2", "source": "f", "target": "s" },
    { "id": "e3", "source": "s", "target": "now" },
    { "id": "e4", "source": "s", "target": "was" },
    { "id": "e5", "source": "now", "target": "both", "targetHandle": "input-0" },
    { "id": "e6", "source": "was", "target": "both", "targetHandle": "input-1" },
    { "id": "e7", "source": "both", "sourceHandle": "true", "target": "msg" },
    { "id": "e8", "source": "both", "sourceHandle": "false", "target": "no" }
  ]
}
```

For a cross below, use `<` on `latest` and `>=` on `previous`. The lines into the gate carry no `sourceHandle`, because
the gate needs both answers.

## 2. Breakout above yesterday's high, with a retest (India)

Flow cannot remember that the price came back to a level this morning. The day's low from the quote says it: if today's
low is at or below yesterday's high, the price has been there. To send one message and not one every 5 minutes, the
last condition asks that the 5 minute bar before was still at or below the level.

```json
{
  "name": "NIFTY above yesterday's high",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "interval", "intervalValue": 5, "intervalUnit": "minutes", "marketHoursOnly": true,
                "marketHoursStart": "09:20", "marketHoursEnd": "15:15", "marketHoursExchange": "NSE" } },
    { "id": "pd", "type": "priorPeriodOhlc", "position": { "x": 0, "y": 120 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "period": "previous_day", "source": "api",
                "outputVariable": "pd" } },
    { "id": "b0", "type": "barOffset", "position": { "x": 0, "y": 240 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "5m", "offsetBars": 0, "source": "api",
                "outputVariable": "bar" } },
    { "id": "b1", "type": "barOffset", "position": { "x": 0, "y": 360 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "5m", "offsetBars": 1, "source": "api",
                "outputVariable": "before" } },
    { "id": "q", "type": "getQuote", "position": { "x": 0, "y": 480 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "outputVariable": "q" } },
    { "id": "c1", "type": "varCondition", "position": { "x": 0, "y": 600 },
      "data": { "leftValue": "{{q.data.low}}", "operator": "<=", "rightValue": "{{pd.pdh}}" } },
    { "id": "c2", "type": "varCondition", "position": { "x": 0, "y": 720 },
      "data": { "leftValue": "{{bar.close}}", "operator": ">", "rightValue": "{{pd.pdh}}" } },
    { "id": "c3", "type": "varCondition", "position": { "x": 0, "y": 840 },
      "data": { "leftValue": "{{before.close}}", "operator": "<=", "rightValue": "{{pd.pdh}}" } },
    { "id": "msg", "type": "whatsappAlert", "position": { "x": 0, "y": 960 },
      "data": { "message": "NIFTY closed a 5 minute bar at {{bar.close}}, above yesterday's high {{pd.pdh}}" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "pd" },
    { "id": "e2", "source": "pd", "target": "b0" },
    { "id": "e3", "source": "b0", "target": "b1" },
    { "id": "e4", "source": "b1", "target": "q" },
    { "id": "e5", "source": "q", "target": "c1" },
    { "id": "e6", "source": "c1", "sourceHandle": "true", "target": "c2" },
    { "id": "e7", "source": "c2", "sourceHandle": "true", "target": "c3" },
    { "id": "e8", "source": "c3", "sourceHandle": "true", "target": "msg" }
  ]
}
```

Conditions in a row are an "and" too, and stop at the first "no". `barOffset` reads closed bars only: `offsetBars` 0 is
the last closed one.

## 3. Supertrend turns on hourly bars (crypto, day and night)

`marketHoursOnly` is false, because crypto has no closing time. `out1` is the direction: -1 up, +1 down.

```json
{
  "name": "BTC hourly Supertrend turn",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "interval", "intervalValue": 1, "intervalUnit": "hours", "marketHoursOnly": false } },
    { "id": "w", "type": "delay", "position": { "x": 0, "y": 60 }, "data": { "delayValue": 60, "delayUnit": "seconds" } },
    { "id": "st", "type": "indicator", "position": { "x": 0, "y": 160 },
      "data": { "symbol": "BTCUSDFUT", "exchange": "CRYPTO", "interval": "1h", "source": "api",
                "indicatorName": "supertrend", "params": "{\"period\": 10, \"multiplier\": 3}",
                "lookbackBars": 150, "tailBars": 3, "offsetBars": 2, "outputVariable": "st" } },
    { "id": "turn", "type": "varCondition", "position": { "x": 0, "y": 240 },
      "data": { "leftValue": "{{st.previous.out1}}", "operator": "!=", "rightValue": "{{st.at_offset.out1}}" } },
    { "id": "up", "type": "varCondition", "position": { "x": 0, "y": 360 },
      "data": { "leftValue": "{{st.previous.out1}}", "operator": "<", "rightValue": "0" } },
    { "id": "mu", "type": "discordAlert", "position": { "x": -140, "y": 480 },
      "data": { "message": "BTC hourly: Supertrend turned up, line at {{st.previous.out0}}" } },
    { "id": "md", "type": "discordAlert", "position": { "x": 140, "y": 480 },
      "data": { "message": "BTC hourly: Supertrend turned down, line at {{st.previous.out0}}" } }
  ],
  "edges": [
    { "id": "e0", "source": "t", "target": "w" },
    { "id": "e1", "source": "w", "target": "st" },
    { "id": "e2", "source": "st", "target": "turn" },
    { "id": "e3", "source": "turn", "sourceHandle": "true", "target": "up" },
    { "id": "e4", "source": "up", "sourceHandle": "true", "target": "mu" },
    { "id": "e5", "source": "up", "sourceHandle": "false", "target": "md" }
  ]
}
```

The minute of waiting lets the new bar open, so `previous` and `offsetBars: 2` are always the last two closed bars: a turn
is reported once. How soon depends on the clock of the server. Hourly crypto bars close on the full hour in UTC, which is
half past in India, while the schedule runs on the full hour of the server: about a minute after the bar closed on a
server in UTC, about half an hour after it on one in Indian time.

`BTCUSDFUT` is the perpetual future; check the symbol for the user's exchange with `build_symbol`.

## 4. Price reaches a level, once

The trigger does the watching. `"once"` switches the workflow off after the message; `"every_time"` keeps it on.

```json
{
  "name": "BTC above 100000",
  "nodes": [
    { "id": "t", "type": "priceAlert", "position": { "x": 0, "y": 0 },
      "data": { "symbol": "BTCUSDFUT", "exchange": "CRYPTO", "condition": "crossing_up", "price": 100000,
                "trigger": "once", "expiration": "none", "outputVariable": "hit" } },
    { "id": "q", "type": "getQuote", "position": { "x": 0, "y": 120 },
      "data": { "symbol": "BTCUSDFUT", "exchange": "CRYPTO", "outputVariable": "q" } },
    { "id": "msg", "type": "telegramAlert", "position": { "x": 0, "y": 240 },
      "data": { "message": "BTC is above 100000, now {{q.data.ltp}} ({{timestamp}})" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "sourceHandle": "true", "target": "q" },
    { "id": "e2", "source": "q", "target": "msg" }
  ]
}
```

If the price is already above the level when the workflow is switched on, `crossing_up` can fire at once.

## 5. TradingView alert becomes a message

The alert message in TradingView is JSON the user writes, without an API key and without an order. The value of `secret`
is the webhook secret that the Flow editor shows; the user copies it, you never ask for it.

```text
{"secret": "<from the Flow editor>", "symbol": "{{ticker}}", "price": "{{close}}", "note": "RSI crossed up"}
```

```json
{
  "name": "TradingView note to Telegram",
  "nodes": [
    { "id": "t", "type": "webhookTrigger", "position": { "x": 0, "y": 0 }, "data": { "label": "TradingView" } },
    { "id": "l", "type": "log", "position": { "x": 0, "y": 120 },
      "data": { "message": "Received {{webhook.symbol}} {{webhook.price}} {{webhook.note}}", "level": "info" } },
    { "id": "msg", "type": "telegramAlert", "position": { "x": 0, "y": 240 },
      "data": { "message": "{{webhook.symbol}} at {{webhook.price}}: {{webhook.note}}" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "l" },
    { "id": "e2", "source": "l", "target": "msg" }
  ]
}
```

The user copies the workflow's own address from the editor into TradingView, and switches the workflow on. TradingView
can only reach a public address, never `127.0.0.1`. Without the secret the call is refused. Plain text instead of JSON
arrives as `{{webhook.message}}`, but then the webhook has to be switched to the secret in the address.

## 6. First trading day of the month (India)

Runs every day; the calendar decides. This is right when the first is a Sunday or a holiday, where `{{day}}` is wrong.

```json
{
  "name": "Month opening reminder",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "daily", "time": "09:20", "marketHoursOnly": true, "marketHoursExchange": "NSE" } },
    { "id": "cal", "type": "calendar", "position": { "x": 0, "y": 120 }, "data": { "outputVariable": "cal" } },
    { "id": "get", "type": "variable", "position": { "x": 0, "y": 240 },
      "data": { "operation": "get", "sourceVariable": "cal", "jsonPath": "is_new_month", "variableName": "flag" } },
    { "id": "num", "type": "variable", "position": { "x": 0, "y": 360 },
      "data": { "operation": "add", "variableName": "flag", "value": "0" } },
    { "id": "new", "type": "varCondition", "position": { "x": 0, "y": 480 },
      "data": { "leftValue": "{{flag}}", "operator": "==", "rightValue": "1" } },
    { "id": "msg", "type": "telegramAlert", "position": { "x": 0, "y": 600 },
      "data": { "message": "First trading day of the month: {{cal.date}} ({{cal.weekday}}). Time to review." } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "cal" },
    { "id": "e2", "source": "cal", "target": "get" },
    { "id": "e3", "source": "get", "target": "num" },
    { "id": "e4", "source": "num", "target": "new" },
    { "id": "e5", "source": "new", "sourceHandle": "true", "target": "msg" }
  ]
}
```

`varCondition` compares numbers only. The calendar answers with true or false, so `get` takes the answer out and `add 0`
turns it into 1 or 0. Comparing `{{cal.is_new_month}}` with `true` imports without a complaint and then never sends.

Also available: `is_new_week`, `is_new_quarter`, `is_new_year`, `is_last_day_of_month`. The calendar is the Indian one.

## 7. Market summary in the evening (India)

One `multiQuotes` node reads several symbols of one exchange in one call.

```json
{
  "name": "Evening summary",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "weekly", "time": "15:40", "days": [0, 1, 2, 3, 4], "marketHoursOnly": true,
                "marketHoursStart": "09:15", "marketHoursEnd": "16:00", "marketHoursExchange": "NSE" } },
    { "id": "m", "type": "multiQuotes", "position": { "x": 0, "y": 120 },
      "data": { "symbols": "NIFTY,BANKNIFTY", "exchange": "NSE_INDEX", "outputVariable": "m" } },
    { "id": "r", "type": "indicator", "position": { "x": 0, "y": 240 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "D", "source": "api", "indicatorName": "rsi",
                "params": "{\"period\": 14}", "lookbackBars": 150, "tailBars": 3, "outputVariable": "rsi" } },
    { "id": "msg", "type": "slackAlert", "position": { "x": 0, "y": 360 },
      "data": { "message": "{{date}}\n{{m.results[0].symbol}} {{m.results[0].data.ltp}}\n{{m.results[1].symbol}} {{m.results[1].data.ltp}}\nNIFTY daily RSI {{rsi.latest.value}}" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "m" },
    { "id": "e2", "source": "m", "target": "r" },
    { "id": "e3", "source": "r", "target": "msg" }
  ]
}
```

The change in percent needs a `mathExpression` for each symbol:
`({{m.results[0].data.ltp}} - {{m.results[0].data.prev_close}}) / {{m.results[0].data.prev_close}} * 100`.
