# Testing in AmiBroker

These are functions of AmiBroker itself. OpenAlgo's docs do not describe them; AmiBroker's own help has every option.

## Settings that belong in the formula

Written in the formula they travel with it; set only in the window they are forgotten.

| Line | Meaning |
|---|---|
| `SetOption("InitialEquity", 500000)` | capital at the start |
| `SetOption("MaxOpenPositions", 5)` | several symbols at once |
| `SetPositionSize(20, spsPercentOfEquity)` | size; also `spsValue`, `spsShares` |
| `SetOption("CommissionMode", 1); SetOption("CommissionAmount", 0.15)` | percent of the value for each side; mode 2 is an amount for each trade, 3 for each share |
| `RoundLotSize = 1` | whole shares; the lot for futures; `0` for fractions |
| `SetTradeDelays(1, 1, 1, 1)` | buy, sell, short, cover one bar later |
| `BuyPrice = Open; SellPrice = Open;` | the price on that later bar |
| `PositionScore = ROC(Close, 60);` | which symbols come first when there are more signals than places |

**Indian futures:** `SetOption("FuturesMode", True)`, `PointValue`, `MarginDeposit` for each contract. Lot sizes
change over the years, so a test with today's lot is an approximation.

## Stops

```c
ApplyStop(stopTypeLoss, stopModePercent, 6, 1);        // 6 percent, checked inside the bar
ApplyStop(stopTypeTrailing, stopModePoint, 3 * Ref(ATR(14), -1), 1, True);
```

The fourth value is where it leaves: `1` at the stop price inside the bar, `0` only judged and left at the trade
price, `2` reached inside the bar and left at the trade price of the next one. With `1`, the high and the low of one
candle are known but not their order; test on smaller bars, or use `2`, which is the more cautious choice. A gap jumps
over a stop.

## Optimize

`Entry = Optimize("Entry", 55, 20, 100, 10);` gives the default 55 outside of a search. Two of them with 9 and 4
values are 36 runs, which is enough. Then the 3D chart or a sorted table: a wide hill is good, a single peak is luck.

## Walk-forward

*Analysis*, *Settings*, tab *Walk-Forward*:

1. In-sample start and end, for example three years; step one year; *Easy mode* fills in the out-of-sample part.
2. Optimization target: something that counts risk (`CAR/MDD`), not the profit alone.
3. *Optimize*, *Walk Forward*. Look only at the *Out-of-sample* summary and at how the chosen values jump from year to
   year. Jumping values mean that there is nothing stable to find.

## Is the test honest?

- [ ] No `Ref` with a positive number, no `Zig`, `Peak`, `Trough`, no `LastValue` in a rule.
- [ ] Delay of one bar, or a price that was really possible.
- [ ] Commission **and** slippage in the percentage. Indian delivery: put in the user's own brokerage, STT, stamp duty
      and exchange charges, or compare with `openalgo.backtest`, which works them out by date.
- [ ] The list of symbols did not come from today's index.
- [ ] At least 30 closed trades, better hundreds, in good and bad years.
- [ ] A part of the data was not looked at before.
- [ ] Compared with holding the index.
