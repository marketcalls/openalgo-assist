"""Monte Carlo and cost stress for a list of trades

Idea: a backtest shows one order of trades. The same trades in another order, or with a
few of them missing, would have felt very different. This script plays the list again
RUNS times and shows the range. Then it asks how much worse the costs may get before
the profit is gone.

It reads a CSV file of closed trades and works for both markets:
    openalgo.backtest   result.trade_list().to_csv("trades.csv")
    VectorBT            portfolio.trades.closed.records_readable.to_csv("trades.csv")

VectorBT leaves the funding of a perpetual out of its trades. A position that pays it
earned less than the file says, so the ranges below look better than they were.

It describes trades of the past. It does not say how future trades will go. The draws
treat trades as independent, so runs of losses that belong together look rarer than they are.
"""
import numpy as np
import pandas as pd

# ---- Settings: change these ----
FILE = "trades.csv"
CAPITAL = 100_000           # the account the trades were made with, in the same currency
RUNS = 5_000                # how many times to play the list again
BAD_LOSS_PCT = 30           # count the runs whose drawdown is deeper than this
EXTRA_COST_PCT = (0, 0.02, 0.05, 0.1, 0.2, 0.5)  # extra cost, percent of the value of each order
SEED = 1                    # the same seed gives the same draws

# Column names: openalgo.backtest first, VectorBT second.
NAMES = {"pnl": ("net_pnl", "PnL"), "quantity": ("quantity", "Size"),
         "entry": ("entry_price", "Avg Entry Price"), "exit": ("exit_price", "Avg Exit Price")}


def load_trades():
    table, trades = pd.read_csv(FILE), pd.DataFrame()
    for name, known in NAMES.items():
        column = next((c for c in known if c in table), None)
        if column is None:
            raise SystemExit(f"{FILE} has none of the columns {known}")
        trades[name] = table[column].astype(float)
    if "PnL" in table:
        print("From VectorBT: fees and slippage are in, the funding of a perpetual is not.")
    return trades.dropna()


def deepest_fall(pnl):
    """Max drawdown in percent of the highest value so far, for each row of trades."""
    equity = CAPITAL + np.cumsum(pnl, axis=1)
    peak = np.maximum(np.maximum.accumulate(equity, axis=1), CAPITAL)
    return ((equity - peak) / peak).min(axis=1) * 100


def main():
    trades = load_trades()
    pnl, count = trades["pnl"].to_numpy(), len(trades)
    print(f"{count} closed trades, net result {pnl.sum():,.2f}, max drawdown {deepest_fall(pnl[None])[0]:.1f}%")
    if count < 30:
        print("Fewer than 30 trades: the ranges below rest on too little to be trusted.")

    rng = np.random.default_rng(SEED)
    # 1. The same trades in another order: the result stays, the way there changes.
    shuffled = rng.permuted(np.tile(pnl, (RUNS, 1)), axis=1)
    falls = deepest_fall(shuffled)
    print(f"\n1. Same trades, {RUNS:,} other orders")
    print(f"   Max drawdown: middle {np.median(falls):.1f}%, 1 in 20 is deeper than {np.percentile(falls, 5):.1f}%")

    # 2. Draw trades from the list with replacement: some twice, some not at all.
    drawn = rng.choice(pnl, size=(RUNS, count))
    totals, falls = drawn.sum(axis=1), deepest_fall(drawn)
    low, middle, high = np.percentile(totals, [5, 50, 95])
    print(f"\n2. {RUNS:,} lists of {count} trades drawn from yours")
    print(f"   Net result: {low:,.0f} (1 in 20 is worse), middle {middle:,.0f}, {high:,.0f} (1 in 20 is better)")
    print(f"   Lists that lose money: {(totals < 0).mean():.0%}")
    print(f"   Lists with a drawdown deeper than {BAD_LOSS_PCT}%: {(falls < -BAD_LOSS_PCT).mean():.0%}")

    # 3. The costs in the file stay, and each order pays a bit more on top.
    turnover = (trades["quantity"].abs() * (trades["entry"] + trades["exit"])).sum()
    stress = pd.DataFrame({"extra cost %": EXTRA_COST_PCT})
    stress["net result"] = pnl.sum() - turnover * stress["extra cost %"] / 100
    print("\n3. Extra cost on every order, on top of the costs already in the file")
    print(stress.round(2).to_string(index=False))
    if pnl.sum() > 0:
        print(f"   The profit is gone at {pnl.sum() / turnover * 100:.3f}% extra per order.")
    return {"totals": totals, "falls": falls, "stress": stress}


if __name__ == "__main__":
    main()
