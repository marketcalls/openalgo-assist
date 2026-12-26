# Flow nodes for research workflows

What each node needs, what else it reads, and how to read its answer. `get_flow_nodes(node)` is the current source;
this page is for choosing and for the case that the tool is not reachable. "Needs" is refused at import when missing.
A key that is not listed here is ignored without a word.

Every node also accepts `label`. Nodes with a result take `outputVariable`; the paths below assume it is `v`.

## Starting (exactly one)

| Node | Keys | Notes |
|---|---|---|
| `start` | `scheduleType`, `time`, `days`, `executeAt`, `intervalValue`, `intervalUnit`, `marketHoursOnly`, `marketHoursStart`, `marketHoursEnd`, `marketHoursExchange` | `manual` as type registers no schedule: only **Run Now** starts it |
| `priceAlert` | needs `symbol`, `exchange`, `condition`; `price` or `priceLower` and `priceUpper` or `percentage`; `trigger` (`once`, `every_time`), `expiration` (`none`, `1h`, `4h`, `1d`, `1w`) | outgoing lines take `sourceHandle` |
| `webhookTrigger` | `label` only | the body is `{{webhook.<key>}}` |
| `orderUpdateTrigger` | `orderId` or `symbol`, `exchange`, `status`, `trigger` | tells about the user's own orders: `{{webhook.order_status}}`, `{{webhook.symbol}}`, `{{webhook.average_price}}` |

`priceAlert` conditions: `greater_than`, `less_than`, `crossing`, `crossing_up`, `crossing_down` (with `price`);
`entering_channel`, `inside_channel`, `exiting_channel`, `outside_channel` (with both limits); `moving_up`,
`moving_down`; `moving_up_percent`, `moving_down_percent` (with `percentage`).

Trigger fields take plain values, never a `{{reference}}`: nothing has been calculated yet.

## Reading market data

| Node | Needs | Also reads | Read it as |
|---|---|---|---|
| `getQuote` | `symbol`, `exchange` | | `{{v.data.ltp}}`, `open`, `high`, `low`, `prev_close`, `volume`, `oi`, `bid`, `ask`; high and low are today's so far |
| `multiQuotes` | `symbols` (one text, comma separated) | `exchange` (one for all) | `{{v.results[0].symbol}}`, `{{v.results[0].data.ltp}}` |
| `getDepth` | `symbol`, `exchange` | | `{{v.data.bids[0].price}}`, `asks`, `totalbuyqty`, `totalsellqty` |
| `indicator` | `indicatorName`; `symbol` and `exchange` unless `sourceSeries` is set | `interval`, `params` (JSON as text), `source`, `lookbackBars`, `tailBars`, `offsetBars`, `sourceSeries`, `sourceField` | `{{v.latest.value}}`, `previous`, `at_offset`; `out0`, `out1` when it has several results |
| `barOffset` | `symbol`, `exchange` | `interval`, `offsetBars`, `source` | `{{v.close}}`, `open`, `high`, `low`, `volume`; closed bars only. With `D`, offset 0 is never today's bar, also after the close: it is the last day before today |
| `priorPeriodOhlc` | `symbol`, `exchange` | `period` (`previous_hour`, `previous_day`, `previous_week`, `previous_month`), `source` | `{{v.pdh}}`, `{{v.pdl}}`, `{{v.pdc}}` or `high`, `low`, `close` |
| `history` | `symbol`, `exchange`, `interval` | `days`, or `startDate` and `endDate` | `{{v.data}}`, at most 200 bars; feed it to `indicator` as `sourceSeries` |
| `subscribeLtp` | `symbol`, `exchange` | | `{{v.ltp}}` |
| `subscribeQuote`, `subscribeDepth` | `symbol`, `exchange` | | `{{v.data.ltp}}` |
| `intervals` | | | which intervals the broker offers |

An indicator of an indicator: `"sourceSeries": "{{rsi.series}}"`, with enough `tailBars` on the first one. It works for
indicators of one series (`sma`, `ema`, `wma`, `stdev`, `highest`, `lowest`), not for `atr` or `supertrend`.

Not available as `indicator`: `crossover`, `crossunder`, `cross`, `correlation`, `beta`, `exrem`, `flip`, `valuewhen`,
`median_bands`, `ulcerindex`, `vi`. For a crossover use two indicators and an `andGate`.

`vwap` runs, but not as the VWAP of the day: it does not start again each morning and covers all bars the node loaded, up
to 200. Do not use it for "price above VWAP".

## Symbols and options

| Node | Needs | Also reads | Read it as |
|---|---|---|---|
| `symbol` | `symbol`, `exchange` | | `{{v.data.lotsize}}`, `tick_size`, `expiry` |
| `expiry` | `symbol`, `exchange` | `instrumenttype` (`options`, `futures`) | `{{v.data[0]}}`, nearest first |
| `optionSymbol` | `underlying`, `optionType`, usually `expiryDate` (`28OCT25`) | `exchange`, `offset` (`ATM`, `ITM1`, `OTM2`, ...) | `{{v.symbol}}`, `lotsize`, `underlying_ltp` (no `data`) |
| `optionChain` | `underlying`, usually `expiryDate` | `exchange`, `strikeCount` | `{{v.atm_strike}}`, `{{v.chain[0].ce}}` |
| `syntheticFuture` | `underlying`, `expiryDate` | `exchange` | `{{v.synthetic_future_price}}` |

- `exchange` of the `expiry` node is where the contracts trade: `NFO`, `BFO`, `MCX`, `CRYPTO` and so on, never `NSE_INDEX`.
- **Crypto works too:** `underlying` `BTC` or `ETH`, `exchange` `CRYPTO`. Which options exist depends on the connected
  exchange.
- The `expiry` node answers `04-AUG-26`, the other three want `04AUG26` and refuse a date with dashes. So its answer cannot
  be put into `expiryDate` as `{{v.data[0]}}`. For a workflow that always follows the nearest expiry, keep the list of
  dates from [recipe 8](recipes.md) (boxes `exp`, `list` and `pick`). For a few days a date written by hand is enough, but
  after that expiry every run fails and no message comes.

## The user's own account (reading only)

| Node | Read it as |
|---|---|
| `funds` | `{{v.data.availablecash}}`, `utiliseddebits` |
| `positionBook` | `{{v.data[0].symbol}}`, `quantity`, `pnl` |
| `holdings` | `{{v.data.holdings[0].symbol}}` |
| `orderBook` | `{{v.data.orders[0]}}`, `{{v.data.statistics.total_buy_orders}}` |
| `tradeBook` | `{{v.data[0].symbol}}` |
| `openPosition` (needs `symbol`, `exchange`) | `{{v.quantity}}` (negative is short), `{{v.pnl}}` |
| `strategyPnl` | `{{v.total}}`, `today_total`, `open_quantity` for orders sent through OpenAlgo with this strategy name |
| `getOrderStatus` (needs `orderId`) | `{{v.data.order_status}}` |
| `margin` | pre-trade margin for legs in `positionsJson`; it calculates, it sends nothing |

A message with such values contains private figures. Point that out for a shared Slack or Discord channel.

## Deciding

| Node | Needs | Also reads | Notes |
|---|---|---|---|
| `varCondition` | `leftValue`, `operator` (`>`, `<`, `>=`, `<=`, `==`, `!=`) | `rightValue` | compares any two numbers; the general choice. True or false is not a number: turn it into 1 or 0 first (recipe 6) |
| `priceCondition` | `symbol`, `exchange`, `operator` | `field` (`ltp`, `open`, `high`, `low`, `prev_close`, `change_percent`), `value` | reads a fresh quote |
| `timeWindow` | | `startTime`, `endTime`, `invertCondition` | may cross midnight; it reads no weekdays |
| `timeCondition` | | `targetTime`, `operator`, `conditionType` (a label only) | branches `yes` and `no` |
| `positionCheck` | `symbol`, `exchange`, `condition` (`exists`, `not_exists`, `quantity_above`, `quantity_below`, `pnl_above`, `pnl_below`) | `product`, `threshold` | |
| `fundCheck` | `minAvailable` | | |
| `andGate`, `orGate` | | `inputCount` (2 to 5) | incoming `targetHandle` `input-0`, `input-1`, ... |
| `notGate` | | | branches `yes` and `no` |

`true` and `yes` mean the same, so do `false` and `no`. A condition writes no variable: repeat its inputs in the message.

## Calendar and time

| Node | Read it as |
|---|---|
| `calendar` (`date` optional) | `{{v.is_trading_day}}`, `is_new_week`, `is_new_month`, `is_last_day_of_month`, `next_trading_day`, `weekday` |
| `holidays` (`year`), `timings` (`date`) | the Indian exchange calendar |

Always available without a node: `{{date}}`, `{{time}}`, `{{timestamp}}`, `{{hour}}`, `{{minute}}`, `{{weekday}}`,
`{{weekday_num}}` (Monday is 1), `{{day}}`, `{{month}}`, `{{quarter}}`, `{{year}}`.

## Calculating, telling, waiting

| Node | Needs | Also reads | Notes |
|---|---|---|---|
| `mathExpression` | `expression` | | `+ - * / % **`, brackets, `floor()`; no comparison; result `{{v}}` |
| `variable` | `variableName` | `operation` (`set`, `get`, `add`, `subtract`, `multiply`, `divide`, `increment`, `decrement`, `parse_json`, `stringify`, `append`), `value`, `sourceVariable`, `jsonPath` | lives for this run only |
| `log` | | `message`, `level` (`info`, `warn`, `error`) | the best tool for finding a fault |
| `telegramAlert`, `slackAlert`, `discordAlert` | `message` | | to the user's own saved channel |
| `whatsappAlert` | `message` | `to` | |
| `httpRequest` | `url` | `method`, `headers`, `body`, `timeout` (milliseconds) | public addresses only; for a public data source, never for an order and never with a key in the text |
| `delay` | | `delayValue`, `delayUnit` or `delayMs` | at most 300 seconds, silently |
| `waitUntil` | `targetTime` | | at most 30 minutes |
| `group`, `unsubscribe` | | | a frame on the canvas; ends a price stream |

Limits of one workflow: 500 nodes and 1,000 edges.
