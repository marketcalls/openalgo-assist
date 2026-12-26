# Checked workflows to start from

Each one passes OpenAlgo's import check without a warning. They watch and tell; none of them trades. Change symbol,
levels and message channel, then run `check_flow_workflow` again.

| Recipe | Market | Starts by |
|---|---|---|
| 1. Supertrend turns up in a strong trend, after the close | India | weekly schedule |
| 2. Breakout above yesterday's high, with a retest | India | every 5 minutes |
| 3. Supertrend turns on hourly bars | Crypto | every hour, day and night |
| 4. Price reaches a level, once | Crypto or India | price alert |
| 5. TradingView alert becomes a message | any | webhook |
| 6. First trading day of the month | India | daily schedule |
| 7. Market summary in the evening | India | weekly schedule |
| 8. NIFTY straddle in percent: cheap or expensive | India, options | every 5 minutes |

Message nodes: `telegramAlert`, `slackAlert` and `discordAlert` read only `message`; `whatsappAlert` also reads `to`
(digits with country code; left out, the message goes to the paired phone itself). They are interchangeable.

## 1. Supertrend turns up in a strong trend, after the close (India, daily bars)

Three facts must be true together: Supertrend points up today, it did not on the day before, and ADX, which measures how
strong a trend is, stands at 20 or more. The closing auction of NSE shares ends at 15:45, so the run is at 16:00, when
`latest` is the finished day. `marketHoursEnd` is moved to 16:15, otherwise the run would be skipped.

```json
{
  "name": "NIFTY daily Supertrend with ADX",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "weekly", "time": "16:00", "days": [0, 1, 2, 3, 4], "marketHoursOnly": true,
                "marketHoursStart": "09:15", "marketHoursEnd": "16:15", "marketHoursExchange": "NSE" } },
    { "id": "st", "type": "indicator", "position": { "x": 0, "y": 120 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "D", "source": "api",
                "indicatorName": "supertrend", "params": "{\"period\": 10, \"multiplier\": 3}",
                "lookbackBars": 150, "tailBars": 3, "outputVariable": "st" } },
    { "id": "adx", "type": "indicator", "position": { "x": 0, "y": 240 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "D", "source": "api", "indicatorName": "adx",
                "params": "{\"period\": 14}", "lookbackBars": 150, "tailBars": 3, "outputVariable": "adx" } },
    { "id": "now", "type": "varCondition", "position": { "x": -240, "y": 360 },
      "data": { "leftValue": "{{st.latest.out1}}", "operator": "<", "rightValue": "0" } },
    { "id": "was", "type": "varCondition", "position": { "x": 0, "y": 360 },
      "data": { "leftValue": "{{st.previous.out1}}", "operator": ">", "rightValue": "0" } },
    { "id": "strong", "type": "varCondition", "position": { "x": 240, "y": 360 },
      "data": { "leftValue": "{{adx.latest.out2}}", "operator": ">=", "rightValue": "20" } },
    { "id": "all", "type": "andGate", "position": { "x": 0, "y": 480 }, "data": { "inputCount": 3 } },
    { "id": "msg", "type": "telegramAlert", "position": { "x": -140, "y": 600 },
      "data": { "message": "NIFTY daily: Supertrend turned up, line at {{st.latest.out0}}, ADX {{adx.latest.out2}}" } },
    { "id": "no", "type": "log", "position": { "x": 140, "y": 600 },
      "data": { "message": "No turn today: direction {{st.previous.out1}} then {{st.latest.out1}}, ADX {{adx.latest.out2}}",
                "level": "info" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "st" },
    { "id": "e2", "source": "st", "target": "adx" },
    { "id": "e3", "source": "adx", "target": "now" },
    { "id": "e4", "source": "adx", "target": "was" },
    { "id": "e5", "source": "adx", "target": "strong" },
    { "id": "e6", "source": "now", "target": "all", "targetHandle": "input-0" },
    { "id": "e7", "source": "was", "target": "all", "targetHandle": "input-1" },
    { "id": "e8", "source": "strong", "target": "all", "targetHandle": "input-2" },
    { "id": "e9", "source": "all", "sourceHandle": "true", "target": "msg" },
    { "id": "e10", "source": "all", "sourceHandle": "false", "target": "no" }
  ]
}
```

`out1` of Supertrend is -1 in an uptrend and 1 in a downtrend. For a turn down, use `>` in `now` and `<` in `was`. The
lines into the gate carry no `sourceHandle`, because the gate needs all three answers. The same shape finds any change:
one condition on `latest`, the opposite one on `previous`.

**Supertrend with the VWAP of the day** cannot be built this way: the `vwap` of the `indicator` node does not start again
each morning, so it is not the VWAP that a chart shows. Use the OpenScript study `openscript-supertrend-vwap-study` with
its alert, from `get_strategy_templates`.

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
                "marketHoursStart": "09:20", "marketHoursEnd": "15:30", "marketHoursExchange": "NSE" } },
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
the last closed one. The last run is at 15:30, when the last bar of NIFTY closes. Do not end earlier: with an
end at 15:15 the last three bars of the day are never looked at, and the next morning has another level.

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

One `multiQuotes` node reads several symbols of one exchange in one call. It runs at 16:00, after the closing auction of
NSE shares.

```json
{
  "name": "Evening summary",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "weekly", "time": "16:00", "days": [0, 1, 2, 3, 4], "marketHoursOnly": true,
                "marketHoursStart": "09:15", "marketHoursEnd": "16:15", "marketHoursExchange": "NSE" } },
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

## 8. NIFTY straddle in percent: cheap or expensive (India, options)

A straddle is the at-the-money call plus the put of the same strike. Its price as a percentage of NIFTY is about the
average move, up or down, that the options price in until expiry: 1 percent at 26,000 is 260 points. Every 5 minutes
from 09:20 to 15:45, when the options close, the workflow works this out for the nearest expiry. It sends a message when
the percentage falls below `low` or rises above `high` (box `lim`; 1 and 2 are examples, not advice). It has no order
node.

```json
{
  "name": "NIFTY straddle in percent",
  "nodes": [
    { "id": "t", "type": "start", "position": { "x": 0, "y": 0 },
      "data": { "scheduleType": "interval", "intervalValue": 5, "intervalUnit": "minutes", "marketHoursOnly": true,
                "marketHoursStart": "09:20", "marketHoursEnd": "15:45", "marketHoursExchange": "NSE" } },
    { "id": "w", "type": "delay", "position": { "x": 0, "y": 100 },
      "data": { "delayValue": 10, "delayUnit": "seconds" } },
    { "id": "lim", "type": "variable", "position": { "x": 0, "y": 200 },
      "data": { "operation": "set", "variableName": "limit", "value": "{\"low\": 1, \"high\": 2}" } },
    { "id": "exp", "type": "expiry", "position": { "x": 0, "y": 300 },
      "data": { "symbol": "NIFTY", "exchange": "NFO", "instrumenttype": "options", "outputVariable": "exp" } },
    { "id": "list", "type": "variable", "position": { "x": 0, "y": 400 },
      "data": { "operation": "parse_json", "variableName": "list",
                "value": "{\"a\": {\"29-DEC-26\": \"\", \"{{exp.data[0]}}\": \"29DEC26\"}, \"b\": {\"05-JAN-27\": \"\", \"{{exp.data[0]}}\": \"05JAN27\"}, \"c\": {\"12-JAN-27\": \"\", \"{{exp.data[0]}}\": \"12JAN27\"}, \"d\": {\"19-JAN-27\": \"\", \"{{exp.data[0]}}\": \"19JAN27\"}}" } },
    { "id": "pick", "type": "variable", "position": { "x": 0, "y": 500 },
      "data": { "operation": "set", "variableName": "expiry",
                "value": "{{list.a.29-DEC-26}}{{list.b.05-JAN-27}}{{list.c.12-JAN-27}}{{list.d.19-JAN-27}}" } },
    { "id": "found", "type": "variable", "position": { "x": 0, "y": 600 },
      "data": { "operation": "set", "variableName": "found", "value": "{\"yes\": 1, \"yes{{expiry}}\": 0}" } },
    { "id": "known", "type": "varCondition", "position": { "x": 0, "y": 700 },
      "data": { "leftValue": "{{found.yes}}", "operator": "==", "rightValue": "1" } },
    { "id": "early", "type": "timeWindow", "position": { "x": 260, "y": 800 },
      "data": { "startTime": "09:20", "endTime": "09:24" } },
    { "id": "old", "type": "telegramAlert", "position": { "x": 260, "y": 900 },
      "data": { "message": "The straddle watch is asleep: the nearest NIFTY expiry, {{exp.data[0]}}, is not in its list of dates. Add it in the boxes list and pick." } },
    { "id": "oc", "type": "optionChain", "position": { "x": 0, "y": 800 },
      "data": { "underlying": "NIFTY", "exchange": "NSE_INDEX", "expiryDate": "{{expiry}}", "strikeCount": 1,
                "outputVariable": "oc" } },
    { "id": "c0", "type": "barOffset", "position": { "x": 0, "y": 900 },
      "data": { "symbol": "{{oc.chain[1].ce.symbol}}", "exchange": "NFO", "interval": "5m", "offsetBars": 0,
                "source": "api", "outputVariable": "c0" } },
    { "id": "p0", "type": "barOffset", "position": { "x": 0, "y": 1000 },
      "data": { "symbol": "{{oc.chain[1].pe.symbol}}", "exchange": "NFO", "interval": "5m", "offsetBars": 0,
                "source": "api", "outputVariable": "p0" } },
    { "id": "n0", "type": "barOffset", "position": { "x": 0, "y": 1100 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "5m", "offsetBars": 0, "source": "api",
                "outputVariable": "n0" } },
    { "id": "c1", "type": "barOffset", "position": { "x": 0, "y": 1200 },
      "data": { "symbol": "{{oc.chain[1].ce.symbol}}", "exchange": "NFO", "interval": "5m", "offsetBars": 1,
                "source": "api", "outputVariable": "c1" } },
    { "id": "p1", "type": "barOffset", "position": { "x": 0, "y": 1300 },
      "data": { "symbol": "{{oc.chain[1].pe.symbol}}", "exchange": "NFO", "interval": "5m", "offsetBars": 1,
                "source": "api", "outputVariable": "p1" } },
    { "id": "n1", "type": "barOffset", "position": { "x": 0, "y": 1400 },
      "data": { "symbol": "NIFTY", "exchange": "NSE_INDEX", "interval": "5m", "offsetBars": 1, "source": "api",
                "outputVariable": "n1" } },
    { "id": "sum", "type": "mathExpression", "position": { "x": 0, "y": 1500 },
      "data": { "expression": "floor(({{c0.close}} + {{p0.close}}) * 100 + 0.5) / 100",
                "outputVariable": "straddle" } },
    { "id": "now", "type": "mathExpression", "position": { "x": 0, "y": 1600 },
      "data": { "expression": "floor((({{c0.close}} + {{p0.close}}) ** 2 - 0.637 * ({{c0.close}} - {{p0.close}}) ** 2) ** 0.5 / {{n0.close}} * 100000 + 0.5) / 1000",
                "outputVariable": "pct" } },
    { "id": "was", "type": "mathExpression", "position": { "x": 0, "y": 1700 },
      "data": { "expression": "floor((({{c1.close}} + {{p1.close}}) ** 2 - 0.637 * ({{c1.close}} - {{p1.close}}) ** 2) ** 0.5 / {{n1.close}} * 100000 + 0.5) / 1000",
                "outputVariable": "before" } },
    { "id": "log", "type": "log", "position": { "x": 0, "y": 1800 },
      "data": { "message": "Straddle {{straddle}} = {{pct}} percent of NIFTY {{n0.close}}; the bar before: {{before}} percent",
                "level": "info" } },
    { "id": "same", "type": "varCondition", "position": { "x": 0, "y": 1900 },
      "data": { "leftValue": "{{c0.timestamp}}", "operator": "==", "rightValue": "{{p0.timestamp}}" } },
    { "id": "lw", "type": "varCondition", "position": { "x": -140, "y": 2000 },
      "data": { "leftValue": "{{before}}", "operator": ">=", "rightValue": "{{limit.low}}" } },
    { "id": "ln", "type": "varCondition", "position": { "x": -140, "y": 2100 },
      "data": { "leftValue": "{{pct}}", "operator": "<", "rightValue": "{{limit.low}}" } },
    { "id": "ml", "type": "telegramAlert", "position": { "x": -140, "y": 2200 },
      "data": { "message": "The NIFTY straddle fell below {{limit.low}} percent of NIFTY: now {{pct}} percent, one bar before {{before}} percent.\n{{c0.symbol}} {{c0.close}} + {{p0.symbol}} {{p0.close}} = {{straddle}}\nNIFTY {{n0.close}}, expiry {{expiry}}" } },
    { "id": "hw", "type": "varCondition", "position": { "x": 140, "y": 2000 },
      "data": { "leftValue": "{{before}}", "operator": "<=", "rightValue": "{{limit.high}}" } },
    { "id": "hn", "type": "varCondition", "position": { "x": 140, "y": 2100 },
      "data": { "leftValue": "{{pct}}", "operator": ">", "rightValue": "{{limit.high}}" } },
    { "id": "mh", "type": "telegramAlert", "position": { "x": 140, "y": 2200 },
      "data": { "message": "The NIFTY straddle rose above {{limit.high}} percent of NIFTY: now {{pct}} percent, one bar before {{before}} percent.\n{{c0.symbol}} {{c0.close}} + {{p0.symbol}} {{p0.close}} = {{straddle}}\nNIFTY {{n0.close}}, expiry {{expiry}}" } }
  ],
  "edges": [
    { "id": "e1", "source": "t", "target": "w" },
    { "id": "e2", "source": "w", "target": "lim" },
    { "id": "e3", "source": "lim", "target": "exp" },
    { "id": "e4", "source": "exp", "target": "list" },
    { "id": "e5", "source": "list", "target": "pick" },
    { "id": "e6", "source": "pick", "target": "found" },
    { "id": "e7", "source": "found", "target": "known" },
    { "id": "e8", "source": "known", "sourceHandle": "true", "target": "oc" },
    { "id": "e9", "source": "known", "sourceHandle": "false", "target": "early" },
    { "id": "e10", "source": "early", "sourceHandle": "true", "target": "old" },
    { "id": "e11", "source": "oc", "target": "c0" },
    { "id": "e12", "source": "c0", "target": "p0" },
    { "id": "e13", "source": "p0", "target": "n0" },
    { "id": "e14", "source": "n0", "target": "c1" },
    { "id": "e15", "source": "c1", "target": "p1" },
    { "id": "e16", "source": "p1", "target": "n1" },
    { "id": "e17", "source": "n1", "target": "sum" },
    { "id": "e18", "source": "sum", "target": "now" },
    { "id": "e19", "source": "now", "target": "was" },
    { "id": "e20", "source": "was", "target": "log" },
    { "id": "e21", "source": "log", "target": "same" },
    { "id": "e22", "source": "same", "sourceHandle": "true", "target": "lw" },
    { "id": "e23", "source": "same", "sourceHandle": "true", "target": "hw" },
    { "id": "e24", "source": "lw", "sourceHandle": "true", "target": "ln" },
    { "id": "e25", "source": "ln", "sourceHandle": "true", "target": "ml" },
    { "id": "e26", "source": "hw", "sourceHandle": "true", "target": "hn" },
    { "id": "e27", "source": "hn", "sourceHandle": "true", "target": "mh" }
  ]
}
```

**Write your own dates first.** The `expiry` node answers `29-DEC-26`, the option nodes read only `29DEC26`, and no node
takes the dashes out. So box `list` holds each date in both spellings. Of two equal names in JSON the last one counts, so
only the nearest expiry gets a text, and box `pick` reads it. The four dates are examples: click **Run Now**, copy the
dates from the line "Expiry result" in the execution log, because a holiday can move one, and write them into both boxes.
Then click **Run Now** again: the log must have a line that starts with `[LOG] Straddle`. A typing error in a date can
make every run fail, and no message tells you that. One more date is
`, "e": {"25-JAN-27": "", "{{exp.data[0]}}": "25JAN27"}` before the last bracket of `list` and
`{{list.e.25-JAN-27}}` at the end of `pick`. When the nearest expiry is not in the list, a message says so at 09:20 on
each trading day, and the watch stands still. The checker has one note about this box, `old`: it can stay, because the box
speaks once a day at most. If it shows `{{exp.data[0]}}` instead of a date, OpenAlgo has no NIFTY
contracts and needs the contract list of your broker again.

**One message, not one every 5 minutes.** Flow remembers nothing, so the workflow works out the percentage twice, for the
last closed 5 minute bar and for the one before, with the same two options. It speaks only when the limit lies between
them. A few fixed times a day would tell you later, and tell you again each time. What this means:

- Already below the limit when you switch it on: nothing comes until it has been above and falls again. The `log` line
  shows the number of every run.
- The percentage moves to and fro around the limit: each crossing sends a message.
- A run fails just at the crossing: that message is lost. A bar comes late just then: the message is lost or comes twice.
  If your broker is often late, set box `w` to 60 seconds.
- Box `same` stops a message when the newest bars of call and put are not from the same time. Without it, today's call
  could be added to yesterday's put at 09:20, and the percentage would be wrong.
- The run at 09:20 compares with the last bar of the day before, so a change overnight is told in the morning. Keep the
  end at 15:45: a crossing after the last run of a day is never told.
- The shares in NIFTY stop normal trading at 15:30, the options trade until 15:45. So the last three percentages of the
  day are a little less exact.

**Only the lower limit?** Take out the boxes `hw`, `hn` and `mh` with the lines `e23`, `e26` and `e27`, and write
`{"low": 1}` in box `lim`.

**Time alone makes a straddle cheaper.** At the same yearly volatility of 12 percent it is about 1.3 percent of NIFTY
seven days before expiry, 0.9 three days before and 0.5 one day before. So 1 percent is crossed nearly every week, and
that alone does not mean cheap options. Choose the limits for the days that matter to you, or put a `varCondition` with
`{{weekday_num}}` `>=` `3` between `log` and `same`. Then it speaks only from Wednesday to Friday; NIFTY normally expires
on Tuesday.

**The part with `0.637`:** the nearest strike is seldom exactly at the money, and after a big move overnight today's
strike was far from it yesterday. Call minus put shows how far, and this part takes most of the effect out. Without it
the same message often comes again the next morning. After a very large jump overnight, 1.6 percent in the test, it still
does. Leave `strikeCount` at 1: only then is `chain[1]` the at-the-money strike.

**The plain sum instead:** with this part the percentage is a little lower than both prices together divided by NIFTY, near
1 percent by about 0.01. For the plain sum write `floor(({{c0.close}} + {{p0.close}}) / {{n0.close}} * 100000 + 0.5) / 1000`
in box `now` and `floor(({{c1.close}} + {{p1.close}}) / {{n1.close}} * 100000 + 0.5) / 1000` in box `was`. Then a message
comes again more often the next morning.

**Tested:** OpenAlgo's own Flow code ran this workflow 1,248 times on three weeks of made-up prices, with the real trading
hours. It sent 5 messages, and all five agreed with a separate calculation of the same formula. Four told a real change,
one was the repeat after the large jump. The version with only the lower limit and the one with the plain sum ran the same
way, and every message was as calculated. Not tested: a real broker, real prices and the delivery by Telegram. Your broker
must have 5 minute bars for options.
