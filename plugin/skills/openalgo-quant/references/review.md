# Interview: explain or check something that exists

Someone shows code, a strategy or a result. Read it first. Ask only what you cannot see, at most three questions:

1. **What would you like to know?** What it does, why the result looks like this, or whether it can be trusted.
2. **Are costs counted?** Brokerage, taxes, slippage; for crypto the fee and funding. Look for them in the code first.
3. **How many versions did you try before this one?** The best of a hundred tries looks good by luck alone.

## Explaining code or a strategy

First what it does, as a story: "Every evening it looks at the candle of the day. If ... then ..." Then what stands out.
Then the details line by line, only if they want them. If the code sends orders, explain it in words. Do not copy, repair
or complete the part that sends them.

Check for these, and name only the ones you find:

- It uses a price it could not know yet: the close of the running bar, tomorrow's value, or a higher timeframe that has not
  closed.
- It has no costs, or fills at a price that was never offered.
- The rules were chosen on the same years that show the result.
- The list has only the winners of today.
- It has many settings and few trades.

## Explaining a result

Use only the numbers they pasted. Turn each into one sentence with money or days in it:

| Number | In simple words (example) |
|---|---|
| Win rate 40% | 4 of 10 trades made money. That can be fine when the winners are bigger than the losers. |
| Profit factor 1.3 | For every 100 lost, it won 130. |
| Maximum drawdown 22% | At its worst, 1,00,000 had shrunk to 78,000 before it recovered. |
| Sharpe 0.6 | A bumpy ride for this return. |
| 18 trades | Too few to tell skill from luck. |
| Holding the symbol made more | The simple way was better in these years. |

Then a verdict on the **test**, never on whether to trade it:

- **Worth testing further:** enough trades (30 is little, 100 is better), costs counted, better than holding, and still
  good in years it was not built on.
- **Not convincing:** it fails one of these. Say which one.
- **Cannot tell yet:** too few trades, no costs, or no years kept aside. Say what is missing.

Finish with one next step, for example "Move both settings a little. If the result collapses, it was luck."
A very good result needs a closer look, not applause: look for a mistake first.
