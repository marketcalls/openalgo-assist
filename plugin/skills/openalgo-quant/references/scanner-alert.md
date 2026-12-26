# Interview: a scanner or an alert

A **scanner** answers "which symbols match now?" An **alert** answers "tell me when it happens." If it is not clear, that is
question 1.

## Scanner

1. **Which symbols?** Their own list, or an index such as the NIFTY 50; for crypto, a list of pairs. Suggest 20 to 50 for
   the first version. A long list takes longer, because the server and the broker limit how many requests per second are
   allowed.
2. **What must be true?** Give it back as one rule with numbers. Two conditions are plenty.
3. **On which candles, and when do you look?** Suggest daily candles after the close.
4. **What do you want to see?** A table, a dashboard page, or a message with the names.

## Alert

1. **What should happen?** A price, an indicator, a time, or something in their orders.
2. **On which symbol and candles?** A price alert needs no candle. An indicator alert should wait for the closed candle, or
   it can come and vanish again.
3. **Where should the message arrive?** Sound or desktop, Telegram, WhatsApp, Slack or Discord. The messenger must be
   connected in OpenAlgo first.
4. **Once, or every time?** Suggest once per signal, not on every bar while it stays true.

Choose the simplest way that works: an alert on the OpenAlgo chart, then a Flow workflow, then a Python script. Say what
must keep running for the message to arrive: OpenAlgo, the computer or server, and the broker login.

You decide these yourself, and list them under "I decided for you": the text of the message, the waiting time between two
messages, and what happens when data is missing (skip the symbol and say so).

An alert says that something happened. It does not say that it is a good moment to trade. Leave words such as "BUY NOW" out
of the message: write what happened, with the symbol, the price and the time.
