# Live prices over the WebSocket

Read this when someone wants prices that update by themselves, builds a dashboard, or sees a stream that stays silent.
Call `get_api_reference("websocket")` for the message fields.

## Use an SDK if there is one

`get_sdk_reference(language, "websocket")`. Three details of the Python SDK that save time:

- Reconnecting, signing in again and restoring the subscriptions are built in and on.
- `verbose=1` prints connection, sign-in and subscription results. Turn it on while you set things up.
- On a server with HTTPS, name the stream address yourself: `ws_url="wss://<domain>/ws"`. Newer versions find it alone,
  older ones do not.

`subscribe_...` returning true means the request was sent. It does not mean that every symbol was accepted.

## The messages

1. Connect to `ws://127.0.0.1:8765`, or `wss://<domain>/ws` on a server.
2. Within 15 seconds: `{"action": "authenticate", "api_key": "..."}`. Wait for `{"type": "auth", "status": "success"}`.
3. `{"action": "subscribe", "mode": "Quote", "symbols": [{"exchange": "NSE", "symbol": "INFY"}]}`. Modes: `LTP`, `Quote`,
   `Depth`, or 1, 2, 3.
4. Read the answer: it has a result **per symbol**. One wrong symbol does not stop the others.
5. Prices come as `{"type": "market_data", "symbol": ..., "exchange": ..., "mode": 2, "data": {"ltp": ...}}`.
6. When done: `unsubscribe` or `unsubscribe_all`, then close.

After a disconnect the server remembers nothing: connect, authenticate and subscribe again. Prices in between are not
sent later. If you build candles from the stream, fill the gap from `history`.

## A plain Python client

For languages without an SDK the steps are the same. Needs `pip install websockets`.

```python
import asyncio
import json
import os

import websockets

URL = os.environ.get("OPENALGO_WS_URL", "ws://127.0.0.1:8765")
SYMBOLS = [{"exchange": "NSE", "symbol": "INFY"}, {"exchange": "NSE_INDEX", "symbol": "NIFTY"}]


async def session():
    async with websockets.connect(URL) as ws:
        await ws.send(json.dumps({"action": "authenticate", "api_key": os.environ["OPENALGO_API_KEY"]}))
        async for raw in ws:
            message = json.loads(raw)
            kind = message.get("type")
            if kind == "auth":
                if message.get("status") != "success":
                    raise PermissionError(message.get("message", "sign-in refused"))
                await ws.send(json.dumps({"action": "subscribe", "mode": "Quote", "symbols": SYMBOLS}))
            elif kind == "subscribe":
                for item in message.get("subscriptions", []):
                    print(item["exchange"], item["symbol"], item["status"])
            elif kind == "market_data":
                data = message.get("data", {})
                print(message["exchange"], message["symbol"], data.get("ltp"))
            elif message.get("status") == "error":
                if message.get("code") in ("AUTHENTICATION_ERROR", "BROKER_ERROR"):
                    raise PermissionError(message.get("message"))
                print("refused:", message.get("message"))


async def main():
    wait = 1
    while True:
        started = asyncio.get_running_loop().time()
        try:
            await session()
        except PermissionError as error:      # wrong key or broker logged out: waiting does not help
            raise SystemExit(f"Not signed in: {error}")
        except (OSError, websockets.WebSocketException) as error:
            print("connection lost:", error)
        if asyncio.get_running_loop().time() - started > 60:
            wait = 1
        await asyncio.sleep(wait)
        wait = min(wait * 2, 60)


asyncio.run(main())
```

For crypto change only the symbols: `{"exchange": "CRYPTO", "symbol": "BTCUSDFUT"}`.

## When nothing arrives

| Seen | Meaning |
|---|---|
| Connection refused | The stream is not running, or another port. Default 8765; behind a domain use `/ws` |
| Closed after some seconds | No authentication within 15 seconds |
| `AUTHENTICATION_ERROR` | Wrong or missing key |
| `BROKER_ERROR` "No broker configuration found for user" | The broker is not logged in |
| `NOT_AUTHENTICATED` | Subscribed before the sign-in was confirmed |
| Subscribed with success, no prices | Market closed, or a quiet contract. Compare with one busy symbol |
| Some fields missing | The broker does not send them. Fields differ by broker |
| Works on the PC, not on the server | The web server does not pass WebSocket upgrades to `/ws` |

OpenAlgo has its own test page for the stream at `/websocket/test`. If prices run there, the problem is in the client.

## Good habits

- One connection for all symbols, not one per symbol.
- Keep the callback short; put slow work into a queue.
- Remember when the last price came, and show it as old after a while.
- Dashboards: several browser windows should share one server connection of yours. The API key stays on your server.

Reference: https://docs.openalgo.in/api-documentation/v1/websockets
