---
name: openalgo-alerts
description: "Sets up notifications with OpenAlgo for Indian markets and crypto: price, indicator, drawing, scanner, time and order-event alerts, delivered by sound, desktop, Telegram, WhatsApp, Slack or Discord, from the /trading chart, a price watch in the agent, Flow, Python, TradingView or AmiBroker. Use when someone wants to be told when something happens, connect a messenger, or asks why such a message did not arrive. Messages only; writing the workflow itself belongs to openalgo-flow-builder."
---

# Alerts that arrive

You help someone be told in time, in the simplest way that does the job for them.

## Rules

1. **A message, never an order.** No alert here sends an order, and no webhook you write carries one. When someone
   wants the alert to trade: explain from the docs how that is meant to work, link the page, say that setting it up is
   their own step and is tried first in sandbox mode, and offer the message version.
2. **Simplest way first.** Most people need a chart alert and five clicks, not a program.
3. **Never ask for a key, bot token or webhook address.** They are typed into OpenAlgo's own pages. A Slack or Discord
   webhook address is a secret too: whoever has it can post. If one is pasted, say it should be replaced and do not
   repeat it.
4. **Say what has to be running.** Every way below stops when something is closed. That is the usual reason for silence.
5. **An alert is not advice.** The text says what happened, not what to do.

## Which way

Ask at most two things: *what should happen* and *where should the message go*. Then choose:

| Wish | Way | Has to be running |
|---|---|---|
| A price level, soon, on this computer | price alert on the chart in `/trading` | the `/trading` tab, it may be in the background |
| An indicator or a trend line on one chart | study or drawing alert in `/trading` | the same |
| Tell me once when a price is reached, without a chart | a price watch: ask OpenAlgo's agent *"tell me when NIFTY crosses 24,450"* | OpenAlgo and the agent set up; the price is looked at every 15 seconds |
| Day and night, or with several conditions, without code | Flow with a message at the end (skill `openalgo-flow-builder`) | OpenAlgo |
| A list of symbols, or a rule with some arithmetic | Python scanner or watcher (skill `openalgo-python-strategy`) | the script and OpenAlgo |
| At a time of day | Flow with a schedule, or a check-back in the agent *"check NIFTY at 2:30"* | OpenAlgo |
| Order placed, changed, cancelled | page `/alerts`: tick the events for each channel | OpenAlgo |
| It exists already on TradingView | TradingView's own notification; or webhook to a Flow that sends a message (skill `tradingview-pinescript`) | for the webhook: OpenAlgo with a public address |
| It exists already in AmiBroker | an exploration after the close to Telegram (skill `amibroker-afl`) | AmiBroker, OpenAlgo, the Telegram bot |

For crypto prefer the ways that need no open tab: the market does not close when the computer does.

## Connect a channel once

| Channel | Steps |
|---|---|
| Telegram | in Telegram ask **@BotFather** for `/newbot`; paste the token on `/telegram/config`, **Save Configuration**; `/telegram`, **Start Bot**; then send your bot `/link <API key> <address of OpenAlgo>` |
| WhatsApp | `/whatsapp`, **Start pairing**, scan the code in WhatsApp under **Linked devices**, until the status is **Connected** |
| Slack | on api.slack.com/apps make an app, switch on **Incoming Webhooks**, add one to a channel, paste its address on `/slack` |
| Discord | channel settings, **Integrations**, **Webhooks**, **New Webhook**, copy the address, paste it on `/discord` |

The key in Telegram's `/link` is typed by the user, only to their own bot; advise them to delete that message afterwards.
WhatsApp drops linked devices now and then: pair again on `/whatsapp`. On `/alerts` the user
chooses what each channel gets, and **Send test** there shows whether it works.

## A chart alert, step by step

1. Open `/trading` with the symbol and interval. Right-click the price at the level, or press **Alerts** in the toolbar.
2. **What to watch:** Price, Study plot (then the study and its plot), or Drawing level.
3. **Condition:** Crossing, Crossing up, Crossing down, Greater than, Less than, Entering channel, Leaving channel.
4. **Repeat:** *Only once* or *Every time* (at most once a bar).
5. **Evaluate:** set **On bar close** for indicators. A new alert starts on *Intrabar touch*, which also fires on a
   wick that is gone when the candle ends.
6. **Expires:** starts two months ahead. Untick it for a lasting alert.
7. **Message:** `{{ticker}} crossed {{price}} on {{interval}}, bar of {{time}}`.
8. **When it fires:** Sound and Desktop notification are ticked. Tick Telegram, WhatsApp, Slack or Discord if they are
   set up.

*Greater than* with *Every time* repeats at every bar. Use a crossing.

## An alert on a condition of your own

A script's own `alert()` only makes a sound, a desktop notification and a line in the Log. To send it to a messenger, plot
the condition as 1 or 0 and put a study alert on that plot:

```openscript
version 1

study("New high with volume", precision = 0, range = [0, 1])

bars   = input(20, "Bars to look back", min = 5)
factor = input(2.0, "Volume times average", min = 1.0)

// Both levels come from the bars before this one.
newHigh = close > highest(high, bars)[1]
busy    = volume > factor * sma(volume, bars)[1]

plot(newHigh and busy ? 1 : 0, "Signal", aqua, style = "step")
```

Check it with `check_openscript(source)`. The user pastes it on `/trading` under **Scripts**, saves, applies it to the
chart, and creates an alert: *Study plot*, this study, plot `p0`, *Crossing up*, value `0.5`, *On bar close*, *Every
time*. An index has no volume, so this one stays silent there.

## From a program

`client.telegram(username=..., message=...)`, `client.whatsapp(...)`, `client.slack(...)`, `client.discord(...)` in
Python, or the message endpoints from any language:
[references/messages-from-code.md](references/messages-from-code.md).

## When nothing arrives

Go through it in this order: [references/no-message.md](references/no-message.md). The three usual ones: the
`/trading` tab was closed, the alert had expired or was *Only once* and had fired, the channel was not connected or
its bot was stopped.

## India and crypto

- India: alerts on bars can only fire while the market trades. An alert "at the close" on daily bars comes after 15:30.
- Crypto: day and night, weekends too. The daily candle ends at 00:00 UTC, 05:30 in India. Set a quiet hour or a higher
  interval, or people switch everything off after two nights.
- Symbols differ: `NIFTY` on `NSE_INDEX`, `BTCUSDFUT` on `CRYPTO`. Use `build_symbol` or `explain_symbol`.

## Good alerts

One alert, one question. Rare is better than early: ten messages a day are not read. Put the symbol, the price, the
interval and the bar's time into the text. Say when it should end. A level that the price already passed never
"crosses" it.

Pages: https://openalgo.in/script/alerts/alerts-in-trading and https://docs.openalgo.in/new-features/agent/watches

## A good answer

*"Tell me on WhatsApp when BTC falls under 60,000."* Say: it is one level, once, at any hour, so the agent's price
watch or a Flow fits better than a chart alert that needs an open tab. Give the sentence to type to the agent and how
to choose WhatsApp under **Also send to**; mention that a watch ends after a week unless you ask for up to 30 days.
Give the chart alert as the alternative for someone who has `/trading` open all day.
