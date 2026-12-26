"""Indicator dashboard: price, averages, Supertrend, RSI and volume in one web page (plotly)

What it does: loads the bars of one symbol, works out the indicators and writes a page
with a chart that you can zoom. Open dashboard.html in your browser. Above the chart
stand the values of the last closed bar.

It works for Indian shares and for crypto: set the symbol and the exchange. An indicator
describes the past prices. It does not say what comes next.
"""
import os

import pandas as pd
import plotly.graph_objects as go
from openalgo import api, ta
from plotly.subplots import make_subplots

# ---- Settings: change these ----
SYMBOL, EXCHANGE = "SBIN", "NSE"   # crypto, for example: "BTCUSDFUT", "CRYPTO"
INTERVAL = "15m"                   # must be one that your broker offers
DAYS = 30                          # days of bars to load
FAST, SLOW = 20, 50                # length of the two averages, in bars
ATR_PERIOD, MULTIPLIER = 10, 3.0   # Supertrend
RSI_PERIOD = 14
FILE = "dashboard.html"


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


def now():
    return pd.Timestamp.now("Asia/Kolkata")


def load_bars(client):
    today = now()
    bars = client.history(symbol=SYMBOL, exchange=EXCHANGE, interval=INTERVAL,
                          start_date=f"{today - pd.Timedelta(days=DAYS):%Y-%m-%d}",
                          end_date=f"{today:%Y-%m-%d}")
    if isinstance(bars, dict):  # the SDK returns a dict instead of bars on an error
        raise SystemExit(f"No data: {bars.get('message', bars)}")
    # The newest bar can still be moving and would change the indicators: leave it out.
    end = bars.index + pd.Timedelta("1D" if INTERVAL == "D" else INTERVAL)
    return bars[end <= (today if bars.index.tz else today.tz_convert("UTC").tz_localize(None))]


def indicators(bars):
    """Each value comes from its own bar and older ones only."""
    out = pd.DataFrame(index=bars.index)
    out["fast"], out["slow"] = ta.ema(bars["close"], FAST), ta.ema(bars["close"], SLOW)
    out["supertrend"], out["direction"] = ta.supertrend(
        bars["high"], bars["low"], bars["close"], ATR_PERIOD, MULTIPLIER)
    out["rsi"] = ta.rsi(bars["close"], RSI_PERIOD)
    return out


def draw(bars, values):
    # A text axis leaves no gaps for nights, weekends and holidays.
    when = bars.index.strftime("%d %b %y" if INTERVAL == "D" else "%d %b %H:%M")
    page = make_subplots(rows=3, cols=1, shared_xaxes=True, vertical_spacing=0.04,
                         row_heights=[0.62, 0.2, 0.18],
                         subplot_titles=(f"{SYMBOL} {INTERVAL}", f"RSI {RSI_PERIOD}", "Volume"))
    page.add_trace(go.Candlestick(x=when, open=bars["open"], high=bars["high"], low=bars["low"],
                                  close=bars["close"], name="Price",
                                  increasing_line_color="#2a78d6", decreasing_line_color="#e07b39"),
                   row=1, col=1)
    lines = {"fast": (f"EMA {FAST}", "#1baf7a"), "slow": (f"EMA {SLOW}", "#8a63d2"),
             "supertrend": ("Supertrend", "#555555")}
    for column, (name, color) in lines.items():
        page.add_trace(go.Scatter(x=when, y=values[column], name=name,
                                  line={"color": color, "width": 1.5}), row=1, col=1)
    page.add_trace(go.Scatter(x=when, y=values["rsi"], name="RSI", showlegend=False,
                              line={"color": "#2a78d6", "width": 1.5}), row=2, col=1)
    for level in (30, 70):
        page.add_hline(y=level, line_dash="dot", line_color="#999999", row=2, col=1)
    page.add_trace(go.Bar(x=when, y=bars["volume"], name="Volume", showlegend=False,
                          marker_color="#b5b5b5"), row=3, col=1)
    page.update_xaxes(type="category", nticks=12, rangeslider_visible=False)
    page.update_layout(template="plotly_white", height=820, hovermode="x unified",
                       legend={"orientation": "h", "y": 1.06}, title=headline(bars, values))
    return page


def headline(bars, values):
    last, zone = values.iloc[-1], "UTC day" if EXCHANGE == "CRYPTO" and INTERVAL == "D" else "Indian time"
    trend = "up" if last["direction"] == -1 else "down"  # openalgo.ta: -1 is an uptrend
    return (f"{SYMBOL} at {bars['close'].iloc[-1]:,.2f}, bar of {bars.index[-1]:%d %b %Y %H:%M} ({zone}). "
            f"Supertrend {trend}, RSI {last['rsi']:.0f}")


def main():
    bars = load_bars(connect())
    if len(bars) <= SLOW:
        raise SystemExit(f"Only {len(bars)} closed bars: raise DAYS.")
    page = draw(bars, indicators(bars))
    page.write_html(FILE)  # the chart library is inside the file, so it opens offline
    print(page.layout.title.text)
    print(f"{len(bars)} bars drawn. Open {os.path.abspath(FILE)} in your browser.")
    return page


if __name__ == "__main__":
    main()
