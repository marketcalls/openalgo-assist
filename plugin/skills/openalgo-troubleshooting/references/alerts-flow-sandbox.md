# Webhooks, Flow, sandbox mode, "nothing happened"

## Contents

1. The alert does not arrive
2. It arrives but nothing happens
3. Flow does nothing
4. Flow does the wrong thing
5. The order was accepted, but nothing is at the broker
6. Sandbox mode
7. Python strategies on the host

## 1. The alert does not arrive

A website cannot reach a computer at home. `127.0.0.1` and `localhost` always mean "this computer", also for
TradingView.

1. Send the alert once and open `/logs/traffic`. **No line: it never arrived.** A line with a code: go to section 2.
2. Never arrived:
   - Is the address public and does it start with `https://`? A tunnel or a domain is needed.
   - Is the tunnel running now, and is its address still the same? Free tunnels can change it.
   - Is `HOST_SERVER` in `.env` this public address, and was OpenAlgo restarted? Then copy the address again from the page
     of TradingView, ChartInk or Flow.
   - Is the **full** address in the alert, not only the domain?
   - TradingView: is the webhook ticked in the alert, does the plan include webhooks, has the alert expired?
   - Desktop: open, signed in, computer awake, tunnel "online"?

Pages: https://docs.openalgo.in/trading-platform/tradingview and
https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/webhooks-and-ngrok-tunnel

## 2. It arrives but nothing happens

| Answer | Where | Cause |
|---|---|---|
| 400 | TradingView | The message is not valid JSON or has an unknown field. Curly quotation marks from a chat or a text program are a classic |
| 403 `Invalid openalgo apikey` | TradingView | Old key in the message, or no broker login |
| 404 | ChartInk, Flow | The secret part of the address is wrong or was made new |
| **200, "Strategy is inactive"** | ChartInk | The strategy is off in OpenAlgo. The code looks like success |
| 400, no keyword | ChartInk | The name of the alert must contain `BUY`, `SELL`, `SHORT` or `COVER` |
| 400, before start, after end or square-off time | ChartInk | The hours of an intraday strategy |
| 400, no symbol mappings | ChartInk | The symbols were not entered in OpenAlgo |
| 403, not active or disabled | Flow | Activate the workflow; switch its webhook on |
| 401 | Flow | The secret is missing or in the wrong place |

ChartInk strategies take shares on NSE and BSE only, not futures, options or crypto.

Page: https://docs.openalgo.in/trading-platform/chartink

## 3. Flow does nothing

Start with the run log of the workflow. **Is there a run at all?**

**No run:**

- Is it saved and **activated**? After an import it is off. After a change of the trigger switch it off and on.
- Schedule: which exchange's hours? A workflow for crypto or MCX that uses the hours of NSE sleeps in the evening. Is
  today a holiday? Does the server run in India time?
- A price alert set to fire once switches the workflow off after it fired.
- The price was already beyond the level, and the condition waits for a crossing.
- The previous run still works; a second one is dropped.

**A run, but it stops:**

- A gate waits for more inputs: "waiting for N more input(s)". A branch did not come.
- `{{...}}` still stands in the log as text: the name of the variable is wrong, or this node runs before the one that
  makes it.
- "Symbol not found": index on `NSE` instead of `NSE_INDEX`, or lower-case letters.
- Broker logged out: every data node fails.

Ask for the exported JSON, without secrets, and call `check_flow_workflow(workflow)`. It finds misspelled fields, which
Flow itself ignores without a word.

## 4. Flow does the wrong thing

| Observation | Cause |
|---|---|
| A setting seems to have no effect | Misspelled field name; Flow used the default |
| Signals one candle late or early | The last candle may still be open. `barOffset` reads the last closed one for certain |
| 1-minute workflow uses an old candle | The shared memory for candles keeps 30 seconds: `FLOW_HISTORY_CACHE_TTL` |
| Supertrend signals reversed | In Flow `-1` means rising and `+1` falling |
| It forgets that it already acted today | Variables live for one run only |
| A long wait ends in an error | Waiting inside a run is limited; use a schedule |

**Say this early to anybody with real positions:** the node that closes positions closes the **whole account** in live
mode, although it shows a symbol. In sandbox mode it obeys the symbol, so a test does not show the problem.

Page: https://docs.openalgo.in/flow-editor/flow-editor/limitations

## 5. The order was accepted, but nothing is at the broker

In this order:

1. **Sandbox mode is on.** Then the order is in the sandbox. The badge at the top right of OpenAlgo reads **Analyze**.
2. **It waits in the Action Center** (`/action-center`), because order approval is on (Semi-Auto).
3. **The broker refused it.** "Accepted" means only that it was received. The reason is in the broker's own app or website,
   in the order history. In OpenAlgo look at the **Orders** table at the bottom of `/trading`: it shows the reason when the
   broker sends it with its live order updates. The Order Book page shows only the status "rejected".
4. **It is waiting for its price** (limit or trigger).
5. **The answer got lost** (timeout, 500, 502). Look at the order book of the broker. Do not send it again before.

Page: https://docs.openalgo.in/new-features/action-center

## 6. Sandbox mode

| What they see | Explanation |
|---|---|
| Orders fail, no prices | Sandbox mode takes prices from the broker: log in |
| "MIS orders cannot be placed after square-off time" | Intraday positions are closed at a fixed time, 15:15 for NSE and BSE at first. `get_market_rules("india", "sessions")`; the times can be changed at `/sandbox` |
| The position closed by itself in the afternoon | The same square-off; not for crypto |
| "Quantity must be in multiples of lot size" | Options and futures in whole lots; look up today's lot size |
| "Quantity must be positive" with crypto `0.001` | Sandbox mode takes whole quantities only. Parts of a coin cannot be tried there |
| `CNC` or `NRML` refused | The product does not fit the segment: `CNC` for shares, `NRML` for futures, options and crypto |
| Results better than live | No queue, no real slippage. It tests the logic, not the profit |
| The switch of the mode is refused | Order approval (Semi-Auto) is on |

Page: https://docs.openalgo.in/new-features/api-analyzer

## 7. Python strategies on the host

- **View Logs** of the strategy first. The last lines name the cause.
- The key is in the environment variable `OPENALGO_API_KEY`. The address of the live feed is not given automatically.
- "Not running" outside the hours is right: look at the schedule and its exchange.
- A stopped strategy leaves its positions open. Say so.
- "Works on my computer": a package is missing on the host, or a path belongs to the own computer.

Page: https://docs.openalgo.in/new-features/python-strategy-hosting
