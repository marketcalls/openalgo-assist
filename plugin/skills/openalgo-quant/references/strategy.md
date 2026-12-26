# Interview: a strategy

Ask in this order. Strike out what is already known. Five questions are usually enough.

1. **What do you want to test it on?** One symbol they know, a list, an index, or crypto. This settles India or crypto,
   and with it the engine, the costs and the trading hours. Suggest one well-known, liquid symbol. Look the symbol up
   with `build_symbol` or `explain_symbol`. An index has prices but cannot be traded itself: test its future, or an option
   on it.
2. **What do you see on the chart that makes you want to get in?** Let them tell it in their own words, then give it
   back as a rule with a number. Most ideas are one of four kinds:
   - it is rising, go along with it (trend)
   - it dipped inside a rise (pullback)
   - it broke out of a range (breakout)
   - it fell too far and should come back (reversal)
3. **How long do you want to stay in?** Minutes to hours, a few days, or weeks to months. Suggest daily candles for a
   first test: fewer false signals, lower costs, more years of data. For trades within a day in India, ask when it must be
   out; crypto has no closing bell.
4. **How do we know that we are wrong?** A fixed percentage, a distance that adapts to how much the symbol moves (ATR), or
   the opposite signal. Suggest 2 ATR and explain it: "twice the size of a normal day". Then: do we take profit at a
   target, or stay until the signal ends? Suggest staying until the signal ends, with trend ideas.
5. **Where do you want to use it?** A Python script with a full report, the OpenAlgo chart (OpenScript), or no code. Do
   not make a beginner choose a library: say what each one feels like.
6. Only when it matters: **up only, or also down?** Suggest up only for shares in India held overnight.

**An idea with Indian options** needs three answers instead of question 4: which option (suggest the strike nearest to the
price, and the monthly expiry), when to give up (suggest 15% of the price paid), and how long at most (suggest two hours,
because a bought option loses value while you wait). Up means buy a call, down means buy a put. The signal comes from the
future, because an index has no volume and so no VWAP. If they want to sell options, say first that this cannot be tested
today. A real test also needs stored prices of those options; without them the script is ready, but there is no result yet.

You decide these yourself, and list them under "I decided for you":

- Pretend money: 1,00,000 rupees for shares, enough for the margin of one lot for futures, 10,00,000 rupees for bought
  options when about 1% is at risk in a trade (with less, one lot is often too big), 10,000 USDT for crypto. The same part of it in
  every trade.
- Costs: brokerage, taxes and slippage from the template; for crypto also the exchange fee, and funding for perpetuals.
- Years: as many as the data has, with the last part kept aside. The rules are chosen without looking at that part.
- When it acts: after the candle has closed, at the next candle's open.

"It is not working if", good examples: "it earns less than simply holding the symbol, after costs"; "it only works with
exactly these settings, and not with the ones next to them"; "it fails in the years that we kept aside".

Say it once, kindly, when it applies: fewer than about 30 trades cannot tell skill from luck.
