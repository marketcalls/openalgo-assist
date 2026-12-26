"""Telegram alert: one message when a rule becomes true on a new closed bar

What it does: looks at one symbol every CHECK_SECONDS. When a bar has closed and the rule
became true on it, you get one message through the Telegram bot of your OpenAlgo server.
Here the rule is RSI crossing down through LEVEL. It sends no order.

Before the first run: start the bot on the Telegram page of OpenAlgo and link your account
by sending /link to it. Set OPENALGO_USERNAME to your OpenAlgo login name (not the Telegram
name). Stop the script with Ctrl+C.
"""
import os
import time

import pandas as pd
from openalgo import api, ta

# ---- Settings: change these ----
SYMBOL, EXCHANGE = "RELIANCE", "NSE"   # crypto, for example: "BTCUSDFUT", "CRYPTO"
INTERVAL = "15m"                       # an intraday interval that your broker offers
RSI_PERIOD, LEVEL = 14, 30
CHECK_SECONDS = 30                     # a pause between two looks; OpenAlgo limits requests
HISTORY_DAYS = 20                      # days of bars to load


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


def now():
    return pd.Timestamp.now("Asia/Kolkata")


def closed_bars(client):
    """The bars that have closed, or None when the data did not arrive this time."""
    bars = client.history(symbol=SYMBOL, exchange=EXCHANGE, interval=INTERVAL,
                          start_date=f"{now() - pd.Timedelta(days=HISTORY_DAYS):%Y-%m-%d}",
                          end_date=f"{now():%Y-%m-%d}")
    if isinstance(bars, dict):  # the SDK returns a dict instead of bars on an error
        print("No data this time:", bars.get("message", bars))
        return None
    # The newest bar can still be moving: a signal on it could vanish again.
    return bars[bars.index + pd.Timedelta(INTERVAL) <= now()]


def signals(bars):
    """True on each bar where RSI crossed down through LEVEL at that bar's close."""
    rsi = ta.rsi(bars["close"], RSI_PERIOD)
    return (rsi < LEVEL) & (rsi.shift(1) >= LEVEL)


def check(client, last_seen):
    """Look at the newest closed bar once. Returns its time, to skip it the next time."""
    bars = closed_bars(client)
    if bars is None or bars.empty or bars.index[-1] == last_seen:
        return last_seen
    newest = bars.index[-1]
    # After a break the newest bar can be old, such as yesterday's last: no message for it.
    fresh = now() - (newest + pd.Timedelta(INTERVAL)) <= pd.Timedelta(INTERVAL)
    if fresh and signals(bars).iloc[-1]:
        text = (f"{SYMBOL} {INTERVAL}: RSI fell below {LEVEL} on the bar of "
                f"{newest:%d %b %H:%M} IST, close {bars['close'].iloc[-1]:,.2f}")
        reply = client.telegram(username=os.environ["OPENALGO_USERNAME"], message=text)
        # "success" means that OpenAlgo took the message, not that Telegram delivered it.
        print(text, "->", reply.get("status"), reply.get("message", ""))
    return newest


def main():
    client, last_seen = connect(), None
    print(f"Watching {SYMBOL} on {INTERVAL} bars. Stop with Ctrl+C.")
    try:
        while True:
            last_seen = check(client, last_seen)
            time.sleep(CHECK_SECONDS)
    except KeyboardInterrupt:
        print("Stopped.")


if __name__ == "__main__":
    main()
