# How OpenAlgo is built, for design questions

Read this for questions such as "how does a request travel", "where should my code run", "can several people use it".
Then open the matching page with `fetch`; the design pages are long, so ask for one section (`id#section`).

## The picture

```text
Your tool (chart, Python, Flow, TradingView, command line, AI client)
        |  REST /api/v1  or  WebSocket
OpenAlgo on your machine
        |  checks the key and the fields, then the shared service layer
        +--> sandbox engine   (sandbox mode: live prices, simulated money, its own database)
        +--> broker plugin    (live mode) --> your broker or crypto exchange
Live prices: broker feed --> OpenAlgo --> WebSocket --> your tool
```

- Every interface uses the same service layer. Flow, the Agent, the command line and your own code see the same symbols
  and the same rules.
- The switch between sandbox and live belongs to the whole installation, not to one script. A few parts have their own
  extra switch (a bot in the Agent, a run of the Strategy RMS Engine).
- A broker plugin translates OpenAlgo's names into the broker's and back. That is why a symbol format exists.

## Facts that settle most design questions

| Question | Answer |
|---|---|
| How many users? | One user and one active broker session per installation. A second person needs their own installation |
| Which ports? | 5000 for pages and REST, 8765 for the WebSocket. 5555 is an internal message bus and must stay on the machine itself |
| On a server? | HTTPS in front; the WebSocket is then served at `wss://<domain>/ws` |
| Which databases? | SQLite files for the app, logs, latency, health and the sandbox; DuckDB for downloaded price history (Historify) |
| How many web workers? | One. Schedules, running strategies and live state belong to that one process, so more workers break it |
| Where do hosted Python strategies run? | Each as its own process on the same machine, with the rights of the OpenAlgo user. Host only code you trust |
| Who holds the broker keys? | OpenAlgo, encrypted. Clients see only the OpenAlgo API key |
| Does data leave my machine? | OpenAlgo calls the broker, plus services you switch on yourself (Telegram, an AI model, connectors) |

Page: https://docs.openalgo.in/openalgo-architecture

## Where should my logic run?

| Need | Put it in | Limit to mention |
|---|---|---|
| A line or signal I look at | OpenScript on the chart | |
| A rule on a schedule, a price or a webhook, without code | Flow | No memory between runs, no loops over a symbol list, no backtest |
| Many symbols, pandas, a model, state | Python with the SDK | You look after restarts and errors |
| Python that starts and stops by the exchange calendar | Python Strategy Hosting (web app only) | Shares the machine with OpenAlgo |
| An existing program in another language | REST and WebSocket or that language's SDK | |
| Something outside my network must trigger it | Webhook to Flow or to a strategy | Needs a public address with HTTPS |

## Pages for depth

| Topic | Page |
|---|---|
| Overview of all parts | https://docs.openalgo.in/openalgo-architecture |
| Backend | https://docs.openalgo.in/developers/design-documentation/02-backend-architecture |
| Service layer | https://docs.openalgo.in/developers/design-documentation/27-service-layer |
| Flow | https://docs.openalgo.in/developers/design-documentation/10-flow-architecture |
| Symbols and master contract | https://docs.openalgo.in/developers/design-documentation/32-master-contract-download |
| Databases | https://docs.openalgo.in/developers/design-documentation/18-database-structure |
| Logging | https://docs.openalgo.in/developers/design-documentation/16-centralized-logging |
| Logout and session expiry | https://docs.openalgo.in/developers/design-documentation/40-logout-and-session-expiry |
| MCP | https://docs.openalgo.in/developers/design-documentation/41-mcp-architecture |
| Settings in `.env` | https://docs.openalgo.in/developers/design-documentation/28-environment-configuration |
| Security practice | https://docs.openalgo.in/security/practices |
| Building OpenAlgo itself with a coding agent | https://docs.openalgo.in/developers/building-with-claude-code |

Broker plugins, code contributions and releases are described in the design pages and in the GitHub repository. This
assistant explains them; it does not maintain the project.
