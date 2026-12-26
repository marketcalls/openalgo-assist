# OpenAlgo data in AmiBroker

From OpenAlgo's docs: https://docs.openalgo.in/trading-platform/amibroker/amibroker-plugin and
https://docs.openalgo.in/trading-platform/amibroker/amiquotes

## Plugin or AmiQuote?

| | Data plugin | AmiQuote with `OpenAlgo.ads` |
|---|---|---|
| Live candles and quote window | yes, by WebSocket | no, it asks again every minute |
| Intervals | 1 minute and daily | 1 minute and daily |
| History | 1 minute: 3 months, 6 months or 1 year. Daily: 5, 10 or 25 years | 1 minute: 1 day a request. Daily: up to 3650 days |
| Needs | AmiBroker 6.0 or newer | AmiBroker 6.0 or newer, AmiQuote 4.10 or newer |

Other intervals (5 minutes, 1 hour) are built by AmiBroker from the 1-minute bars.

## Set up the plugin

1. Close AmiBroker. Copy `OpenAlgo.dll` from the folder that fits (32 or 64 bit) into AmiBroker's `Plugins` folder.
   Start it again.
2. New database: data source **OpenAlgo Plugin**, number of bars **75000**, base time interval **1-minute**.
3. **Intraday Settings:** tick **Allow mixed EOD/intraday data**.
4. **Configure:** server `127.0.0.1`, port `5000`, the API key (the user types it here), WebSocket
   `ws://127.0.0.1:8765`. **Test Connection**, then **Test WebSocket**.
5. Symbols: **Symbol**, **New**, always with the exchange: `SBIN-NSE`, `RELIANCE-BSE`, `NIFTY-NSE_INDEX`,
   `CRUDEOIL18JUN26FUT-MCX`. Get the name from `build_symbol` and put `-` and the exchange behind it. **Without the
   ending the plugin takes `NSE`.**
6. Right-click the plugin's field in the status bar: **Backfill 1-Minute Data** or **Backfill Daily Data**, for the
   current symbol or all.

A long list is filled one symbol after the other. Let it finish before the first exploration.

## No data

| Sign | Look at |
|---|---|
| Plugin is not offered as a source | wrong DLL (32 against 64 bit), or AmiBroker was running while it was copied |
| `ERR`, red | is OpenAlgo running? address, port, firewall, API key |
| `WAIT`, yellow | the connection is being made |
| `OFF`, purple | switched off by hand: right-click, **Connect** |
| `OK`, but the chart stands still | the WebSocket: **Test WebSocket**, port 8765. History and live data are two separate ways; there is no replacement when the live one fails |
| One symbol stays empty | its name and ending; does it exist in OpenAlgo's search? is the broker logged in, and does it have history for it? |
| Old futures | an expired contract is no longer delivered |
| Time & Sales is empty | known limit of the plugin |
| Daily bars in an intraday database look odd | **Allow mixed EOD/intraday data** was not ticked |

After the daily broker login has expired nothing arrives until the user logs in to the broker in OpenAlgo again.
