# Messages from a program

For the exact fields use `get_api_reference(endpoint: "telegram")` (or `whatsapp`, `slack`, `discord`) and
`get_sdk_reference(language: "python", topic: "telegram")`. The channel must be connected in OpenAlgo first.

## Python

```python
import os

from openalgo import api

client = api(api_key=os.environ["OPENALGO_API_KEY"],
             host=os.getenv("OPENALGO_HOST", "http://127.0.0.1:5000"))
text = "BTCUSDFUT closed above its 20 bar high on 1h"

client.slack(text)
client.discord(text)
client.whatsapp(text)                                                      # to your own number
client.telegram(username=os.environ["OPENALGO_USERNAME"], message=text)    # your OpenAlgo login name
```

Each call returns a dictionary; look at `status` and print `message` when it is not `success`. For Slack, Discord and
Telegram, `success` means that OpenAlgo accepted the message; pass `wait_for_delivery=True` in `client.slack` and
`client.discord` to learn whether it was delivered.

## Over HTTP

| Endpoint | Fields besides `apikey` | Limits |
|---|---|---|
| `POST /api/v1/telegram/notify` | `username` (OpenAlgo login name), `message`, `priority` 1 to 10 | the account must be linked, the bot running |
| `POST /api/v1/whatsapp/notify` | `message`, and one of `self`, `username`, `phone`, `phones` (up to 5) | 4096 characters |
| `POST /api/v1/slack/notify` | `message`, `wait_for_delivery` | 4000 characters, 30 a minute |
| `POST /api/v1/discord/notify` | `message`, `wait_for_delivery` | 2000 characters, 30 a minute |

```bash
curl -X POST http://127.0.0.1:5000/api/v1/slack/notify \
  -H "Content-Type: application/json" \
  -d "{\"apikey\": \"$OPENALGO_API_KEY\", \"message\": \"The scan has finished\"}"
```

The key travels in the body. Use `https` as soon as OpenAlgo is reached from outside this computer, and never put the
key into a page, a public repository or a sheet that others can read.

## Good manners for a script

- Decide on the last **closed** bar, and remember its time, so each signal is reported once.
- Collect the results of a scan into one message instead of forty.
- When sending fails, print the reason and go on. A watcher that stops because of one message is worse than none.
- A complete watcher that runs until it is stopped: skill `openalgo-python-strategy`, or the template
  `telegram-alert` from `get_strategy_templates`.
