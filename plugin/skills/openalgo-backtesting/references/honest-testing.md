# Reading a backtest honestly

## Look in this order

1. **Is the test itself right?** Fills on the next bar? Costs in? Warnings read? Ten trades checked on the chart?
2. **How many closed trades?** Under 30: no conclusion, whatever the profit. Several hundred: the averages mean something.
3. **Worst fall** (max drawdown) and how long until the old high came back. Would the person have kept going?
4. **Compared with what?** The same money in the index, the share or the coin, with its own worst fall.
5. **Year by year.** Is it one good year with noise around it?
6. **Then the yearly return**, after costs.
7. **How many versions were tried** before this one?

## What the figures say

| Figure | In plain words | Be careful |
|---|---|---|
| Net profit, return | what was left after costs | depends on the first and last day |
| CAGR | the same as a yearly rate | misleading for less than two or three years |
| Max drawdown | the deepest fall from a high | the next one can be deeper; a longer test shows a deeper one |
| Win rate | share of trades with a profit | 35% can be excellent, 90% can ruin: look at average win and average loss |
| Profit factor | gains divided by losses | under 1.2 worse fills eat it; over 3 with few trades is usually luck |
| Sharpe | return for each unit of up and down | above 2 on daily bars, look for a mistake first |
| Exposure | part of the time in the market | a low return with 20% exposure is not the same as with 100% |
| Expectancy | average result of a trade | must be several times the cost of a trade |

The limits in the last column are rules of thumb, not laws. The definitions the engine uses:
https://docs.openalgo.in/trading-platform/python/backtesting/metric-definitions

## Signs that something is wrong

| Sign | Usual reason |
|---|---|
| Sharpe over 3, hardly any losing month | look-ahead, or fills at the price that gave the signal |
| Great daily result, bad with `next_close` or one day of delay | the edge is only the overnight gap, or a mistake |
| Perfect entries at the lowest low | a pivot that is confirmed later and written back |
| Profit disappears at double costs | too many small trades |
| Good only with 13 and 47, bad with 12 and 45 | fitted to noise |
| Good for one symbol only | chosen after looking |
| All profit from three trades | take them out and look again |
| Higher timeframe filter that "knows" the day | today's daily value used at 10:00 |

## Fair tests

- **Keep the last part away.** Choose everything on the earlier data, look at the rest once.
- **Walk forward** instead of one split when there is enough data.
- **Neighbours:** change each setting by a fifth. The result should bend, not break.
- **Worse world:** double the costs, delay by a bar, leave out the best five trades.
- **Other luck (Monte Carlo):** draw the trades again at random many times. The person should be able to live with the bad
  run, not only with the one that happened. It cannot turn a weak rule into a good one.
- **Other markets** with the same rule and the same settings.
- **Fewer settings.** Every extra number is another chance to fit the past. Two or three are enough for most ideas.
- **Write down every try**, also the ones that failed.

After that, sandbox mode (Analyzer mode) shows what a backtest cannot: whether the signals come in time and as
expected. It practises on current prices with simulated money. It is the user's own step.

## The summary to write

1. **What was tested:** the rule in one sentence, symbol, bars, dates, capital, size, costs, and what you assumed.
2. **What came out:** net profit, yearly return, worst fall, closed trades, win rate with average win and loss, costs
   paid.
3. **Year by year**, one line each.
4. **Against holding.**
5. **What it means:** three to five honest sentences, the bad ones first.
6. **What to test next**, one or two things.
7. "Past results do not say what will happen."

Take every number from the user's output. Leave out what is not there.

**Example of point 5:** *"The rule made less than simply holding the share, but its worst fall was half as deep. Eleven
trades in six years are too few to say whether that was skill or luck. All the profit came from one trade in 2021. Before
changing any setting, I would run the same rule on ten other large shares."*
