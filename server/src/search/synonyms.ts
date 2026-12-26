/**
 * What traders say, and the words of the docs for it. Left of the arrow are the phrases of a question, right of it
 * the words that are searched as well. A word of the question itself always counts more than one from here.
 */
const LINES = `
sl, stoploss, stop loss, stop -> stop loss
slm, sl m -> stop loss market
tsl, trail -> trailing stop
tp, take profit, tgt -> target
mis, intraday, day trading, same day -> MIS intraday square-off
cnc, delivery, long term -> CNC delivery
nrml, overnight, carry forward, positional, btst -> NRML carry
squareoff, square off, exit all, close all -> square-off closeposition
perp, perps, perpetual, perpetuals -> perpetual futures PERPFUT crypto
funding -> funding perpetual crypto
btc, bitcoin, eth, ethereum, sol, usdt, coin, coins, altcoin -> crypto CRYPTO
lot, lots, lotsize -> lotsize quantity
strike, ce, pe, call, put, calls, puts -> option strike
atm, otm, itm -> offset strike option
straddle, strangle, iron condor, spread -> options multi order legs
pcr, max pain, maxpain, open interest, oi -> options analytics tools
greeks, iv, delta, theta, vega, gamma, implied volatility -> option greeks
fno, derivative, derivatives -> futures options
expiry, weekly expiry, monthly expiry -> expiry
switch on, turn on, activate, activating, enable -> enable
switch off, turn off, deactivate, disable -> disable
paper trading, paper trade, papertrading, papertrade, demo, dummy, virtual money, fake money, test order -> sandbox analyzer mode
analyser, analyzer, sandbox -> analyzer sandbox mode
webhook, webhooks -> webhook
ngrok, tunnel -> webhook tunnel
alert, alerts, notify, notification -> alert
bot, bots, robot, autobot -> bot agent automated
agent, ai agent, llm, gpt -> agent
chatgpt, claude, cursor, codex -> mcp agent assistant
afl, amibroker -> amibroker AFL
pine, pinescript, pine script -> OpenScript import source dialect
convert, converter, migrate, port -> import
tradingview, tv alert -> tradingview webhook
oscript, open script -> OpenScript
mt5, mt4, mql, mql5, metatrader, expert advisor -> metatrader mql5
ninja, ninjatrader, ninjascript -> ninjatrader
sheets, google sheet, google sheets, gsheet -> google spreadsheets
xls, xlsx, excel -> excel
vb, vbnet -> dotnet
rlang, rstudio -> r
npm -> install
api key, apikey, token -> apikey
everyday, every day, each day, roz -> daily
login, log in, signin, sign in, totp, otp -> login authentication
password, forgot password, reset password -> password reset
live data, streaming, stream, tick, ticks, live price, live prices, realtime, real time, ltp -> websocket ltp quotes
option symbol, options symbol, future symbol, futures symbol, symbol name -> symbol format
store, locally, local, save -> historify local
candle, candles, ohlc, ohlcv, historical, history data, old data, past data -> history historical
timeframe, timeframes, time frame, interval, intervals -> interval
holiday, holidays, market timing, market timings, muhurat -> holidays timings
brokerage, stt, charges, charge, fee, fees, commission, tax -> charges costs
slippage -> slippage costs
margin, leverage -> margin leverage
split, slice, slicing, freeze, freeze quantity, iceberg -> split order freeze quantity
basket -> basket order
gtt, good till triggered -> gtt
smart order, placesmartorder -> smart order position size
rate limit, too many requests, 429 -> rate limit
403, forbidden, 401, unauthorized -> status codes invalid apikey
vps, cloud, server, hosting, host, aws, ubuntu, domain -> server install
install, installation, setup, set up -> installation
mac, macos, osx, macbook -> macos
win, windows 11, windows 10, pc -> windows
upgrade, update, updating, new version -> upgrade update
latest version, whats new, what is new, whats new in, changelog, change log, latest release -> change log release notes
first, beginner, newbie, start, starting, begin -> quickstart introduction getting started tutorial
library, package, sdk, client -> sdk library
error, errors, failed, failing, broken, problem, issue, stuck -> troubleshooting
no code, nocode, drag and drop, visual -> flow visual builder
workflow, workflows, node, nodes -> flow
indicator, indicators, study -> indicator
backtest, back test, back testing -> backtest
optimise, optimize, optimization, best parameter, best settings -> optimization
overfit, curve fitting, curve fit, overfitting -> overfitting robustness walk forward
sharpe, sortino, drawdown, cagr, win rate -> metrics explained
report, tearsheet, statement -> tearsheet report
position size, position sizing, how many shares -> position sizing risk
repaint, repainting -> repaint
scanner, screener, scan -> scanner
terminal, command line, cmd, shell -> cli command terminal
tui -> terminal cli
cron, scheduled job, task scheduler -> schedule
csv, export, download data -> csv export
free, price, cost of openalgo, paid, subscription -> free licence
legal, sebi, regulation, compliance -> compliance sebi
license, licence, commercial, resell -> licence agpl
phone, android, iphone, ios, mobile -> mobile app
approve, approval, confirm order, manual approval -> action center semi-auto approval
voice, speak, talk -> voice
sip -> sip backtester
portfolio, rebalance, rebalancing -> portfolio rebalancing
scalp, scalping, scalper -> scalping scalper
ban, blocked, banned -> ban ip
sector rotation, rrg -> sector rotation
`;

const TABLE = new Map<string, string[]>();
for (const line of LINES.trim().split("\n")) {
  const [phrases, more] = line.split(" -> ") as [string, string];
  for (const phrase of phrases.split(", ")) TABLE.set(phrase, [...(TABLE.get(phrase) ?? []), ...more.split(" ")]);
}
const LONGEST = 3;

/** The words of the docs for the phrases found in the words of a question, given in lower case. */
export function alsoSaid(asked: string[]): string[] {
  const out = new Set<string>();
  for (let from = 0; from < asked.length; from++) {
    for (let size = 1; size <= LONGEST && from + size <= asked.length; size++) {
      for (const word of TABLE.get(asked.slice(from, from + size).join(" ")) ?? []) out.add(word);
    }
  }
  return [...out];
}
