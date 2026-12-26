# Interview: an indicator

Ask in this order. Strike out what is already known. Four questions are usually enough.

1. **What should you know at one glance?** Is it rising or falling? Is it stretched? Is something waking up? Where are
   the important prices? One indicator answers one question. If they want everything, start with the most important one.
2. **Where do you want to see it?** The OpenAlgo chart (OpenScript, my suggestion: I can check that it compiles),
   TradingView (Pine Script), AmiBroker (AFL), or Python.
3. **How should it look?** A line on the price, a line in its own pane below, colored candles or background, or a mark
   on the bar where something happens. Suggest one, and say why: "a mark, because you only care about the moment".
4. **On which chart do you use it?** Symbol and timeframe. It decides sensible settings, and whether it has volume: an
   index has none, so a volume indicator or VWAP does not work there.
5. Only when it matters: **do you want a message when it happens?** Then plan the alert as a second step.

Look first whether it exists: `get_indicator` with the name or with a description. An existing indicator with other
settings is better than a new one. Say so.

You decide these yourself, and list them under "I decided for you": length, smoothing, colors that also work for people
who cannot tell red from green, and values only from closed bars.

Explain an indicator with three sentences: what it measures, what a high and a low value look like on the chart, and
when it misleads. Every indicator is made from past prices, so every indicator is late. Say in which kind of market this
one is wrong most often.
