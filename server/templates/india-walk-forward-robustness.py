"""Walk-forward test and robustness checks (India, openalgo.backtest)

Idea: a single backtest answers "did it work with these settings on these years?".
Walk-forward asks the harder question: if you had picked the settings on past data
again and again, how would the months after each pick have gone? The robustness checks
then try to break the result: worse fills, late orders, luck in the order of trades.

The rule here buys short dips in a rising share: RSI under a level while the price is
above its long average. It trades often, because the checks need 30 closed trades.

How it works: the history is cut into folds. In each fold the settings are picked on
the first part and tested on the part after it. Only the tested parts count.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import os

import openalgo.backtest as bt
from openalgo import api, ta

# ---- Settings: change these ----
SYMBOL, EXCHANGE, INTERVAL = "HDFCBANK", "NSE", "D"
TREND_VALUES = (50, 100, 150)    # days in the long average: each fold picks one
DIP_VALUES = (15, 25, 35)        # buy when RSI is under this: each fold picks one
PLAIN = {"trend": 100, "dip": 25}  # the setting that the robustness checks test
RSI_PERIOD = 3                   # days in the RSI
SELL_ABOVE = 60                  # leave when RSI is over this
FOLDS = 4                        # how many times to pick and test
IN_SAMPLE = 0.7                  # share of each fold used for picking
OBJECTIVE = "sharpe"             # what a pick is ranked by, after charges
RUNS = 200                       # random repeats in the robustness checks
# Which checks to run. None runs all seventeen, which takes much longer.
CHECKS = ("out_of_sample", "vs_random", "permutation", "reshuffle", "delayed", "liquidity",
          "parameters")
SIZE_PCT = 95                    # percent of the account in each trade
CAPITAL = 100_000                # rupees
START, END = "2021-01-01", "2026-11-30"
WORKERS = None                   # processor cores; None uses them all


def connect():
    """Your own OpenAlgo server. The key comes from the environment, not from this file."""
    host = os.environ.get("OPENALGO_HOST", "http://127.0.0.1:5000")
    return api(api_key=os.environ["OPENALGO_API_KEY"], host=host)


class BuyTheDip(bt.Strategy):
    symbol, exchange, interval = SYMBOL, EXCHANGE, INTERVAL
    trend, dip = PLAIN["trend"], PLAIN["dip"]

    def init(self):
        self.average = self.I(ta.sma, self.close, self.trend)
        self.rsi = self.I(ta.rsi, self.close, RSI_PERIOD)

    def on_bar(self, bar):
        if self.position.is_flat and bar.close > self.average[-1] and self.rsi[-1] < self.dip:
            self.buy(size=bt.size.percent(SIZE_PCT))
        elif self.position.is_long and self.rsi[-1] > SELL_ABOVE:
            self.exit()


def main():
    client = connect()
    walk = bt.walk_forward(BuyTheDip, client, start=START, end=END, capital=CAPITAL,
                           trend=TREND_VALUES, dip=DIP_VALUES, folds=FOLDS,
                           in_sample=IN_SAMPLE, objective=OBJECTIVE, workers=WORKERS)
    print("Walk-forward: only the tested parts, stitched together")
    columns = ["in_sample_start", "out_of_sample_start", "out_of_sample_end", "trend", "dip",
               "in_sample", "out_of_sample", "net_profit", "trades"]
    print(walk.folds[columns].round(2).to_string(index=False))
    print(f"Net profit out-of-sample : Rs {walk.net_profit:,.2f}")
    print(f"Folds in profit          : {walk.profitable_share:.0%}")
    # Profit per year in the tested parts, as a share of the profit per year in the parts
    # used for picking. Far below 1, the picks looked better than they were.
    print(f"Efficiency               : {walk.efficiency:.2f}")

    checks = bt.robustness(BuyTheDip, client, start=START, end=END, capital=CAPITAL,
                           params=PLAIN, trend=TREND_VALUES, dip=DIP_VALUES,
                           checks=CHECKS, runs=RUNS, workers=WORKERS)
    verdicts = checks.verdicts
    print("\nRobustness checks of the plain setting")
    for row in verdicts.itertuples():
        print(f"{row.check:<14} {row.verdict:<14} {row.figure}")
    # The checks look for luck in a profit, so a run that lost money is not judged.
    for note in verdicts.loc[verdicts["verdict"] == "not judged", "note"].unique():
        print("Not judged:", note)
    return {"walk": walk, "checks": checks}


# The test starts worker processes, which need this line.
if __name__ == "__main__":
    try:
        main()
    except bt.errors.DataError as problem:
        raise SystemExit(f"\nStopped: {problem}\nIf prices are missing, download them in "
                         "Historify on your OpenAlgo server, then run this again.")
