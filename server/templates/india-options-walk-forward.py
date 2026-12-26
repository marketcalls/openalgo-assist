"""Optimization, walk-forward and Monte Carlo for the bought index options (India, openalgo.backtest)

Save this next to india-supertrend-vwap-options.py. It takes the rules, the contracts, the
dates and the costs from that file and asks three questions about them:

1. Optimization: which Supertrend settings did best in the first period? The second period
   stays out of it.
2. Walk-forward: pick the settings on some days, trade the days after them with that pick,
   move on and pick again. Did the picks hold on days they had not seen?
3. Monte Carlo: draw the days of the plain setting again at random, then its trades, many
   times. How would the same rules have felt with other luck?

Parts 2 and 3 use the second period as well. After that it is no longer new to you: a rule
that you change now needs other days for an honest test.

A backtest shows what would have happened in the past. It is not a forecast.
"""
import importlib
import math

import openalgo.backtest as bt
import pandas as pd

STRATEGY = "india-supertrend-vwap-options"  # the file next to this one, without .py
try:
    rules = importlib.import_module(STRATEGY)
except ModuleNotFoundError as problem:
    if problem.name != STRATEGY:
        raise
    raise SystemExit(f"\nStopped: {STRATEGY}.py is not in this folder.\n"
                     "Save that template next to this file under this name, then run this again.")

# ---- Settings: change these. EXPIRY, PERIODS and all others are in the strategy file ----
GRID = {                            # every combination is tried, so keep it small
    "atr_period": (7, 10, 14),      # Supertrend: bars in the average move
    "multiplier": (2.0, 3.0, 4.0),  # Supertrend: how many moves away
    # "stop_pct": (10, 15, 20),     # the stop-loss too: three times as many runs
}
FOLDS = 3                           # how many times to pick and then test
IN_SAMPLE = 0.7                     # share of each fold used for picking
RUNS, SEED = 1_000, 7               # Monte Carlo runs. The same seed gives the same draws
ENOUGH = 30                         # with fewer closed trades, luck decides too much

Strategy = rules.SupertrendVwapOptions
ACCOUNT = {"capital": rules.CAPITAL, "slippage": bt.pct(rules.SLIPPAGE_PCT),
           "square_off": rules.SQUARE_OFF, "max_trades_per_day": rules.MAX_TRADES}
# workers=1 below: a worker process reads the strategy file anew and knows the future, but none
# of the options that contracts() found. bt.walk_forward then shows 0 trades and no error.


def figure(value):
    return "cannot be judged" if math.isnan(value) else f"{value:.2f}"


def optimization(client, start, end):
    """Every combination on the first period, and how much of the best one may be luck."""
    print(f"\n1. Optimization, {start} to {end} only")
    print("Every combination on the same days, after costs. The best row fits the past best, no more.")
    Strategy.symbols = rules.contracts(client, start, end)
    sweep = bt.optimize(Strategy, client, start=start, end=end, workers=1, **GRID, **ACCOUNT)
    table = sweep.neighbourhood.table.assign(place="")
    earned = table["net_profit"].max() > 0
    if earned:
        table.loc[table["neighbour"], "place"] = "next to it"
        table.loc[table["best"], "place"] = "best"
    table["drawdown %"] = table["max_drawdown"] * 100
    print(table[[*GRID, "net_profit", "drawdown %", "trades", "place"]].round(2).to_string(index=False))
    if not earned:
        print("No combination made money in these days: there is nothing to pick.")
        return sweep
    beside = table.loc[table["neighbour"], "net_profit"]
    if len(beside):  # a good setting has good neighbours. A lone one was probably luck
        print(f"Next to the best        : {(beside > 0).mean():.0%} made money, the middle one Rs "
              f"{beside.median():,.0f}. The best: Rs {table['net_profit'].max():,.0f}")
    for text in sweep.warnings:
        print("Note:", text.split(":")[0])
    # Try enough settings and one looks good by luck. These two figures allow for that.
    print(f"Deflated Sharpe ratio   : {figure(sweep.deflated_sharpe)}  (chance that the best is "
          f"better than the luck of {len(table)} tries. Near 1: it stands out. 0.5 or less: it may be "
          "all luck)")
    print(f"Overfitting probability : {figure(sweep.overfitting_probability)}  (how often the best "
          "on one half of the days was in the lower half on the rest. 0.5 or more: a bad sign)")
    print(f"Both rest on {sweep.overfitting['sessions']:.0f} trading days: a hint and no verdict.")
    return sweep


def walk_forward(client, start, end):
    """Pick, trade the days after the pick, move on. Only the tested days count."""
    print(f"\n2. Walk-forward, {start} to {end}")
    print("Pick on some days, trade the next days with that pick, move on. Only the tested days count.")
    Strategy.symbols = rules.contracts(client, start, end)
    # The price step of the future follows from a close of the month before. bt.walk_forward looks for
    # it only among the bars it loaded and stops without it, so the future is described here.
    bars = bt.data.load_bars(rules.FUTURE, rules.EXCHANGE, rules.INTERVAL, start, end, client=client).bars
    future = bt.reference.default_tables().instrument(
        rules.FUTURE, rules.EXCHANGE, start, reference_price=bars["close"].iloc[0])
    walk = bt.walk_forward(Strategy, client, start=start, end=end, folds=FOLDS, in_sample=IN_SAMPLE,
                           instrument={rules.FUTURE: future}, workers=1, **GRID, **ACCOUNT)
    folds = walk.folds
    names = {"in_sample_start": "picked from", "in_sample_end": "to",
             "out_of_sample_start": "tested from", "out_of_sample_end": "until"}
    print(folds[[*names, *GRID, "net_profit", "trades"]].rename(columns=names).round(2).to_string())
    tested = folds[folds["trades"].notna()]
    for fold in folds.index.difference(tested.index):
        print(f"Fold {fold} was not tested: a contract had no usable price in one of its two parts. The net "
              "profit leaves it out, and the efficiency needs all folds. Fewer FOLDS make longer parts.")
    if tested.empty:
        return walk
    print(f"Net profit, tested days : Rs {walk.net_profit:,.2f}, "
          f"{(tested['net_profit'] > 0).sum()} of {len(tested)} tested folds made money")
    # The engine would count a lost fold as days without a profit, and as a fold that lost.
    efficiency = walk.efficiency if len(tested) == len(folds) else math.nan
    print(f"Efficiency              : {figure(efficiency)}  (profit per year on the tested days "
          "as a share of the picking days. Near 1: the picks held. Near 0 or less: they did not)")
    for fold in folds.index[folds["in_sample"] <= 0]:
        print(f"Fold {fold}: no combination made money on the picking days, so its pick says nothing.")
    if (folds["trades"].fillna(0) < ENOUGH).any():
        print(f"Too few trades to judge: a tested part with under {ENOUGH} trades is mostly luck. "
              "This shows how the test works. For a verdict, repeat it over many expiries.")
    return walk


def monte_carlo(result):
    """The plain setting with its days, and then its trades, drawn again at random."""
    count, days = len(result.trade_list()), len(result.performance.session_returns)
    print(f"\n3. Monte Carlo of the plain setting: {days} days and {count} trades, "
          f"drawn again {RUNS:,} times")
    print("The same days or trades with other luck: how far could return and drawdown have swung?")
    if count == 0:
        print("Without a trade there is nothing to draw.")
        return {}
    studies, rows = {}, {}
    for what, resample in (("days", "sessions"), ("trades", "trades")):
        study = result.monte_carlo(simulations=RUNS, seed=SEED, resample=resample)
        table = study.percentiles.loc[[0.05, 0.5, 0.95], ["final_return", "max_drawdown"]]
        table.index = ["bad", "middle", "good"]
        table.loc["real run"] = [study.actual[name] for name in table]
        studies[what], rows[what] = study, table * 100
    print(pd.concat(rows).set_axis(["return %", "max drawdown %"], axis=1).round(2).to_string())
    print("Bad: 1 run in 20 was worse. Good: 1 in 20 was better. Each column stands alone. Return is in\n"
          "percent of the capital. Max drawdown is the deepest fall from a high, in percent of that high.\n"
          "It is read after each day or trade only, so within a day it can be deeper. Some days or trades\n"
          "come twice in a run and some never. Bad days in a row are torn apart: a real losing streak can\n"
          "be longer.")
    if count < ENOUGH:
        print(f"Under {ENOUGH} trades these ranges rest on too little to be trusted.")
    return studies


def main():
    client, periods = rules.connect(), list(rules.PERIODS.values())
    start, end = periods[0][0], periods[-1][1]
    sweep = optimization(client, *periods[0])
    walk = walk_forward(client, start, end)
    # The setting of the strategy file and not the best one, which was picked with hindsight.
    result = bt.backtest(Strategy, client, start=start, end=end, **ACCOUNT)
    print(f"\nThe plain setting (as in the strategy file), {start} to {end}")
    rules.report(result, Strategy.no_price)  # also untraded signals and what the engine noted
    studies = monte_carlo(result)
    print("\nAll of this is one expiry. It can show that a rule is weak, not that it will earn money.")
    return {"sweep": sweep, "walk": walk, "plain": result, "studies": studies}


if __name__ == "__main__":
    try:
        main()
    except bt.errors.BacktestError as problem:
        raise SystemExit(f"\nStopped: {problem}\nCheck GRID and FOLDS here, and EXPIRY and PERIODS in the "
                         "strategy file. An expired contract needs daily and 1-minute bars in Historify, "
                         "stored while it traded.")
