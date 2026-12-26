"""Scanner: which symbols of a list gave a signal on their last closed bar

Idea: check one rule on many symbols and print only those where it just became true.
Here the rule is a new high: the close is above the highest high of the last BARS bars,
with more volume than usual. Change the function `signals` to scan for something else.

It works for Indian shares and for crypto. OpenAlgo is connected to one broker at a time,
so list symbols that your broker offers. A signal is a line in a table, not a
recommendation, and this script sends no order.
"""
import os

import pandas as pd
from openalgo import api, ta

# ---- Settings: change these ----
MARKET = "india"            # "india" or "crypto"
WATCHLIST = {
    "india": [("SBIN", "NSE"), ("RELIANCE", "NSE"), ("INFY", "NSE"), ("ITC", "NSE"),
              ("HDFCBANK", "NSE"), ("LT", "NSE"), ("SUNPHARMA", "NSE")],
    "crypto": [("BTCUSDFUT", "CRYPTO"), ("ETHUSDFUT", "CRYPTO"), ("SOLUSDFUT", "CRYPTO")],
}
INTERVAL = "D"              # must be one that your broker offers
BARS = 20                   # a new high of this many bars
VOLUME_TIMES = 1.2          # and this many times the usual volume
HISTORY_DAYS = 300          # days of bars to load for each symbol
# A daily bar is complete from this time on (IST). MCX closes at 23:30 in summer.
SESSION_END = {"NSE": "15:30", "BSE": "15:30", "NSE_INDEX": "15:30", "BSE_INDEX": "15:30",
               "NFO": "15:45", "BFO": "15:45", "CDS": "17:00", "BCD": "17:00",
               "MCX": "23:55", "NCO": "23:55"}


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


def now():
    return pd.Timestamp.now("UTC")


def closed_bars(client, symbol, exchange):
    """The bars that have closed. The newest bar can still be moving and is left out."""
    today = now().tz_convert("Asia/Kolkata")
    bars = client.history(symbol=symbol, exchange=exchange, interval=INTERVAL,
                          start_date=f"{today - pd.Timedelta(days=HISTORY_DAYS):%Y-%m-%d}",
                          end_date=f"{today:%Y-%m-%d}")
    if isinstance(bars, dict):  # the SDK returns a dict instead of bars on an error
        raise ValueError(bars.get("message", "no data"))
    if INTERVAL != "D":
        end = bars.index + pd.Timedelta(INTERVAL)
    elif exchange == "CRYPTO":  # a daily crypto bar runs from 00:00 to 24:00 UTC
        end = bars.index.tz_localize("UTC") + pd.Timedelta(days=1)
    else:                       # other daily bars end with the session of their exchange
        end = bars.index.tz_localize("Asia/Kolkata") + pd.Timedelta(f"{SESSION_END[exchange]}:00")
    return bars[end <= now()]


def signals(bars):
    """True on each bar where the rule holds, from that bar and older ones only."""
    before = pd.Series(ta.highest(bars["high"], BARS), index=bars.index).shift(1)
    usual = pd.Series(ta.sma(bars["volume"], BARS), index=bars.index).shift(1)
    return (bars["close"] > before) & (bars["volume"] > VOLUME_TIMES * usual)


def main():
    client, rows = connect(), []
    watchlist = WATCHLIST[MARKET]
    for symbol, exchange in watchlist:
        try:
            bars = closed_bars(client, symbol, exchange)
        except ValueError as problem:
            print(f"{symbol}: skipped, {problem}")
            continue
        if len(bars) <= BARS + 1:
            print(f"{symbol}: skipped, only {len(bars)} closed bars")
            continue
        found, last = signals(bars), bars.iloc[-1]
        rows.append({
            "symbol": symbol, "bar": f"{bars.index[-1]:%Y-%m-%d %H:%M}", "close": last["close"],
            "change %": (last["close"] / bars["close"].iloc[-2] - 1) * 100,
            "signal": bool(found.iloc[-1]),
            # How often the rule fired before: a rule that fires daily tells you little.
            "signals before": int(found.iloc[:-1].sum()), "bars": len(bars),
        })
    table = pd.DataFrame(rows)
    if table.empty:
        raise SystemExit("No symbol had data: check the watchlist, the interval and the broker login.")
    hits = table[table["signal"]].drop(columns="signal")
    zone = "UTC days" if MARKET == "crypto" and INTERVAL == "D" else "Indian time"
    print(f"{len(hits)} of {len(table)} symbols with a signal on their last closed {INTERVAL} bar ({zone})")
    if not hits.empty:
        print(hits.sort_values("change %", ascending=False).round(2).to_string(index=False))
    return table


if __name__ == "__main__":
    main()
