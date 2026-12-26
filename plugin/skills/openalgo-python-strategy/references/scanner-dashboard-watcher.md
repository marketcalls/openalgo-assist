# Scanner, dashboard, watcher

Three complete scripts. All read candles only. Each was run on invented candles, not against a live OpenAlgo.

## Scanner: many symbols, one rule

Good habits in it: one request at a time with a pause, finished days only, and a list of what could **not** be checked. In
India, run it the next morning before the open, or in the evening after changing the "finished days" line to `<=`.

```python
"""Scanner: which of my symbols fit the rule on the last closed daily bar? Sends no orders."""
import os
import time

import pandas as pd
from openalgo import api, ta

WATCHLIST = [("RELIANCE", "NSE"), ("INFY", "NSE"), ("SBIN", "NSE"), ("ITC", "NSE")]
# crypto: [("BTCUSDFUT", "CRYPTO"), ("ETHUSDFUT", "CRYPTO")]
PAUSE = 0.4                      # seconds between requests: brokers limit history calls

client = api(api_key=os.environ["OPENALGO_API_KEY"],
             host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))


def check(symbol: str, exchange: str) -> dict:
    # A daily candle ends with the exchange day in India and with the UTC day in crypto.
    today = pd.Timestamp.now(tz="UTC" if exchange == "CRYPTO" else "Asia/Kolkata")
    df = client.history(symbol=symbol, exchange=exchange, interval="D",
                        start_date=(today - pd.Timedelta(days=500)).strftime("%Y-%m-%d"),
                        end_date=today.strftime("%Y-%m-%d"))
    if isinstance(df, dict):
        return {"symbol": symbol, "problem": df.get("message", "no data")}
    df = df[df.index.normalize() < today.tz_localize(None).normalize()]   # finished days only
    if len(df) < 210:
        return {"symbol": symbol, "problem": f"only {len(df)} days"}
    close, volume = df["close"], df["volume"]
    rsi, trend = ta.rsi(close, 14), ta.ema(close, 200)
    high_before = df["high"].rolling(20).max().shift(1)       # without the day itself
    return {
        "symbol": symbol,
        "date": f"{df.index[-1]:%Y-%m-%d}",
        "close": round(close.iloc[-1], 2),
        "rsi": round(rsi.iloc[-1], 1),
        "above_200": bool(close.iloc[-1] > trend.iloc[-1]),
        "breakout": bool(close.iloc[-1] > high_before.iloc[-1]),
        "volume_x": round(volume.iloc[-1] / volume.iloc[-21:-1].mean(), 2),
    }


if __name__ == "__main__":
    rows = []
    for symbol, exchange in WATCHLIST:
        rows.append(check(symbol, exchange))
        time.sleep(PAUSE)
    table = pd.DataFrame(rows)
    table.to_csv("scan.csv", index=False)
    if "problem" in table:                                    # never hide what was not checked
        print("Not checked:\n", table.dropna(subset=["problem"])[["symbol", "problem"]], "\n")
        table = table[table["problem"].isna()].drop(columns="problem")
    if len(table):
        hits = table[table["breakout"] & table["above_200"]]
        print(f"{len(hits)} of {len(table)} symbols broke their 20 day high above the 200 day average")
        if len(hits):
            print(hits.sort_values("volume_x", ascending=False).to_string(index=False))
```

- The user supplies the list. Indian index members change; a list written from memory is out of date. Say so.
- "Passed the scan" means "worth a look". Sort by something the user cares about, and never call the first row the best.
- For live prices of a list use `client.multiquotes(symbols=[{"symbol": "SBIN", "exchange": "NSE"}, ...])` instead of
  many single calls.

## Dashboard: Streamlit with Plotly

`pip install streamlit plotly openalgo`, save as `dashboard.py`, then `streamlit run dashboard.py`. It opens in the
browser on this computer. The key stays in the environment and never reaches the page.

```python
"""Dashboard. Start with: streamlit run dashboard.py"""
import os

import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from openalgo import api, ta
from plotly.subplots import make_subplots

st.set_page_config(page_title="My signals", layout="wide")
client = api(api_key=os.environ["OPENALGO_API_KEY"],
             host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))

symbol = st.sidebar.text_input("Symbol", "RELIANCE")
exchange = st.sidebar.selectbox("Exchange", ["NSE", "NSE_INDEX", "NFO", "MCX", "CRYPTO"])
interval = st.sidebar.selectbox("Interval", ["D", "1h", "15m", "5m"])
length = st.sidebar.slider("EMA length", 5, 100, 20)


@st.cache_data(ttl=60)                                        # one request a minute, not one per click
def load(symbol: str, exchange: str, interval: str) -> pd.DataFrame | str:
    today = pd.Timestamp.now(tz="Asia/Kolkata")
    days = {"D": 500, "1h": 90, "15m": 30, "5m": 10}[interval]
    df = client.history(symbol=symbol, exchange=exchange, interval=interval,
                        start_date=(today - pd.Timedelta(days=days)).strftime("%Y-%m-%d"),
                        end_date=today.strftime("%Y-%m-%d"))
    return df.get("message", "no data") if isinstance(df, dict) else df


df = load(symbol.strip().upper(), exchange, interval)
if isinstance(df, str):
    st.error(f"No data: {df}")
    st.stop()

ema, rsi = ta.ema(df["close"], length), ta.rsi(df["close"], 14)
shown = df.index[-250:]
label = shown.strftime("%d %b %y" if interval == "D" else "%d %b %H:%M")

fig = make_subplots(rows=2, cols=1, shared_xaxes=True, row_heights=[0.75, 0.25], vertical_spacing=0.03)
part = df.loc[shown]
fig.add_trace(go.Candlestick(x=label, open=part["open"], high=part["high"], low=part["low"],
                             close=part["close"], name=symbol), row=1, col=1)
fig.add_trace(go.Scatter(x=label, y=ema.loc[shown], name=f"EMA {length}"), row=1, col=1)
fig.add_trace(go.Scatter(x=label, y=rsi.loc[shown], name="RSI 14"), row=2, col=1)
fig.add_hline(y=70, line_dash="dot", row=2, col=1)
fig.add_hline(y=30, line_dash="dot", row=2, col=1)
fig.update_xaxes(type="category", nticks=12)                  # no gaps for nights and weekends
fig.update_layout(height=700, xaxis_rangeslider_visible=False)

change = df["close"].iloc[-1] / df["close"].iloc[-2] - 1
a, b, c = st.columns(3)
a.metric("Last price", f"{df['close'].iloc[-1]:,.2f}", f"{change:.2%}")
b.metric("RSI 14", f"{rsi.iloc[-1]:.1f}")
c.metric("Above EMA", "yes" if df["close"].iloc[-1] > ema.iloc[-1] else "no")
st.plotly_chart(fig)
st.caption("The last bar may still be forming.")
```

- `type="category"` closes the gaps of nights and weekends. For crypto a normal time axis is fine as well.
- Do not put it on the internet without a login: it shows whatever the key can read.

## Watcher: a message for each new signal

Runs until it is stopped, on the user's computer or on OpenAlgo's `/python` page. It asks shortly after each bar has
closed and reports a signal once.

```python
"""Watcher: a message for each new signal on a closed bar. Sends no orders."""
import os
import signal
import threading

import pandas as pd
from openalgo import api, ta

SYMBOL, EXCHANGE, INTERVAL = "BTCUSDFUT", "CRYPTO", "15m"     # India: "SBIN", "NSE", "15m"
CHANNEL = "discord"                                           # or slack, telegram, whatsapp

client = api(api_key=os.environ["OPENALGO_API_KEY"],
             host=os.getenv("HOST_SERVER") or os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))
stop = threading.Event()
length = pd.Timedelta(INTERVAL.replace("m", "min"))


def tell(text: str) -> None:
    if CHANNEL == "telegram":
        answer = client.telegram(username=os.environ["OPENALGO_USERNAME"], message=text)
    else:                                                     # discord, slack, whatsapp
        answer = getattr(client, CHANNEL)(text)
    print(text, "|", answer.get("status"), answer.get("message", ""), flush=True)


def last_signal() -> tuple[pd.Timestamp, str] | None:
    now = pd.Timestamp.now(tz="Asia/Kolkata")
    df = client.history(symbol=SYMBOL, exchange=EXCHANGE, interval=INTERVAL,
                        start_date=(now - pd.Timedelta(days=15)).strftime("%Y-%m-%d"),
                        end_date=now.strftime("%Y-%m-%d"))
    if isinstance(df, dict):
        print("No data:", df.get("message"), flush=True)
        return None
    df = df[df.index + length <= now]                         # closed bars only
    if len(df) < 60:
        return None
    line, direction = ta.supertrend(df["high"], df["low"], df["close"], 10, 3)
    if direction.iloc[-1] == direction.iloc[-2]:
        return None
    side = "up" if direction.iloc[-1] < 0 else "down"         # -1 is an uptrend
    return df.index[-1], f"{SYMBOL} {INTERVAL}: Supertrend turned {side}, line {line.iloc[-1]:,.2f}"


def main() -> None:
    signal.signal(signal.SIGTERM, lambda *_: stop.set())      # Stop on the /python page
    told = None
    while not stop.is_set():
        found = last_signal()
        if found and found[0] != told:
            told = found[0]
            tell(found[1])
        now = pd.Timestamp.now(tz="Asia/Kolkata")
        stop.wait((now.ceil(length) - now).total_seconds() + 5)   # 5 seconds after the next close


if __name__ == "__main__":
    main()
```

- Set up the channel in OpenAlgo first (`/telegram`, `/whatsapp`, `/slack`, `/discord`): see the skill `openalgo-alerts`.
  Telegram needs `OPENALGO_USERNAME`, the OpenAlgo login name that is linked to the bot; the others need no name.
- For India add a check of the clock, or start and stop it with the schedule of the `/python` page. Outside market hours
  the last closed bar stays the same, and the message is not repeated.
- After a restart it can repeat the last message, because it remembers only while it runs.
- Without code the same is possible with a chart alert or Flow. Offer that if the person does not program.
