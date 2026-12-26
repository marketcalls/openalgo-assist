# No message arrived: where it got lost

First question: **did the alert fire?** Look in the **Log** tab of the Alerts panel on `/trading` (kept for 90 days),
in the run history of the Flow, or in the output of the script.

## It did not fire

| Look at | Because |
|---|---|
| Was the `/trading` tab open at that time? | chart alerts are checked by the open page. A computer that sleeps checks nothing |
| Status in the Alerts tab | *Fired* (only once), *Expired* (two months by default), *Stopped* |
| On bar close | the wick touched the level and the close did not. The chart shows it as touched, the alert did not count it |
| The level was already passed when the alert was made | "crossing up" needs a bar that is not yet above |
| The study's plot | the right plot? After a script was changed the plots can have another order: `p0`, `p1` |
| Agent watch | does it still run? A week by default. Is OpenAlgo connected to the broker? |
| Flow | is the workflow active, inside its hours, and does the condition say *true* in a test run? |
| Python watcher | is it running? What did it print last? |
| Market hours and data | a closed market makes no new bars. A lost broker login makes none either |

## It fired, and the message did not come

| Channel | Usual reasons |
|---|---|
| All | the box of this channel was not ticked in the alert. A failed message is reported once on the page and is not sent again |
| Telegram | the bot is stopped (`/telegram`, **Start Bot**), or the account is not linked: send `/status` to the bot |
| WhatsApp | the linked device was logged out: pair again on `/whatsapp` |
| Slack, Discord | no address saved on `/slack` or `/discord`, the channel is switched off on `/alerts`, or the webhook was deleted on their side |
| Desktop notification | shown only while the `/trading` tab is in the background, and only with the browser's permission. Also look at the "do not disturb" setting of the computer |
| Sound | the browser tab is muted |

What the message endpoints answer: **404** the Telegram or WhatsApp user is not linked; **409** the channel is not
connected, its bot is stopped, or it is switched off; **429** too many messages in a minute; **502** Slack or Discord
refused the message (only told with `wait_for_delivery`); **503** too many messages are waiting.

## A quick test

**Send test** on `/alerts` checks the channel alone. For the whole way: put a price alert a little above and one a
little below the current price, *Intrabar touch*, *Only once*, with the channel ticked. One of them fires within
minutes in a moving market. Remove the other one afterwards.
