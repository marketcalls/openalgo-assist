"""Runs every Python template of server/templates offline.

    .venv-test/bin/python -m pytest tools/test_templates.py -q

The templates run unchanged, with the real openalgo package. Only two things are replaced:
the HTTP connection of the OpenAlgo client, which answers with made-up prices, and the ccxt
exchange. Every other network connection fails, and so does every endpoint that is not listed
in FakeServer, which includes all order endpoints.
"""
import ast
import atexit
import contextlib
import functools
import importlib.util
import io
import json
import os
import re
import runpy
import shutil
import socket
import sys
import tempfile
import types
import zlib
from pathlib import Path

# The engine keeps downloaded bars in the home folder. A test must not touch them.
os.environ["OPENALGO_BT_CACHE"] = tempfile.mkdtemp(prefix="openalgo-templates-")
atexit.register(shutil.rmtree, os.environ["OPENALGO_BT_CACHE"], ignore_errors=True)
os.environ["OPENALGO_API_KEY"] = "offline-test"
os.environ["OPENALGO_USERNAME"] = "offline-user"

import numpy as np
import pandas as pd
import pytest

FOLDER = Path(__file__).resolve().parent.parent / "server" / "templates"
SCRIPTS = sorted(FOLDER.glob("*.py"))
INFO = {t["id"]: t for t in json.loads((FOLDER / "templates.json").read_text())["templates"]}
IST = "Asia/Kolkata"
# Shares of the templates that buy dips get prices with dips; all others get trends.
DIPPERS = {"INFY", "HDFCBANK"}


# ---------------------------------------------------------------- no network, no orders

def _refuse(*args, **kwargs):
    raise AssertionError("a template tried to open a network connection")


@pytest.fixture(autouse=True)
def offline(monkeypatch, tmp_path):
    monkeypatch.setattr(socket.socket, "connect", _refuse)
    monkeypatch.setattr(socket, "create_connection", _refuse)
    monkeypatch.setattr(socket, "getaddrinfo", _refuse)
    # The engine pauses between two requests to spare the broker. Here there is none.
    from openalgo.backtest.data import fetching

    monkeypatch.setattr(fetching.HistoryFetcher, "_wait", lambda self, seconds: None)
    monkeypatch.chdir(tmp_path)


# ---------------------------------------------------------------- made-up prices

def _seed(*parts):
    return zlib.crc32("|".join(map(str, parts)).encode())


def _walk(name, length, drift, noise, leg):
    """Returns with trends of about `leg` bars, up and down in turn, plus noise."""
    rng = np.random.default_rng(_seed(name))
    trend = np.empty(length)
    at, sign = 0, 1
    while at < length:
        size = int(rng.integers(leg // 2, leg * 2))
        trend[at:at + size] = sign * drift
        at, sign = at + size, -sign
    return trend + rng.normal(0, noise, length)


def _dips(name, length):
    """Returns of a price that rises slowly and swings back after every dip."""
    rng = np.random.default_rng(_seed(name))
    away = np.zeros(length)
    for i in range(1, length):
        away[i] = 0.85 * away[i - 1] + rng.normal(0, 0.014)
    return 0.0005 + np.diff(away, prepend=0)


def _ohlc(index, returns, start, name, wick):
    rng = np.random.default_rng(_seed(name, "wick"))
    close = start * np.exp(np.cumsum(returns))
    before = np.concatenate([[start], close[:-1]])
    open_ = before * (1 + rng.normal(0, wick / 4, len(close)))
    high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, wick, len(close))))
    low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, wick, len(close))))
    volume = rng.integers(20_000, 200_000, len(close)).astype(float)
    return pd.DataFrame({"open": open_, "high": high, "low": low, "close": close,
                         "volume": volume, "oi": 0.0}, index=index)


def _sessions(exchange):
    from openalgo.backtest.calendar import default_calendar

    table = default_calendar().sessions(exchange, "2015-01-01", "2026-12-24")
    return table[table["kind"] == table["kind"].mode()[0]]


_CACHE = {}


def india_daily(symbol, exchange="NSE"):
    key = ("D", symbol)
    if key not in _CACHE:
        days = pd.DatetimeIndex(pd.to_datetime(_sessions("NSE")["date"])).tz_localize("UTC")
        # The index stays between 15,000 and 30,000, where the tick of its futures does not change.
        shape = (0.002, 0.004, 25, 17_000) if symbol == "NIFTY" else (0.004, 0.011, 45, 800)
        drift, noise, leg, start = shape
        returns = _dips(symbol, len(days)) if symbol in DIPPERS else _walk(symbol, len(days), drift, noise, leg)
        _CACHE[key] = _ohlc(days, returns, start, symbol, 0.004).round(2)
    return _CACHE[key]


def india_minutes(symbol, first, last, interval):
    """Bars from 09:15 to 15:30 IST: each day drifts one way, with noise."""
    sessions = _sessions("NSE")
    wanted = sessions[(sessions["date"] >= first) & (sessions["date"] <= last)]
    return pd.concat([_session(symbol, row.date, row.open, row.close, interval) for row in wanted.itertuples()])


@functools.cache
def _session(symbol, day, opened, closed, interval):
    index = pd.date_range(pd.Timestamp(opened, tz="UTC"), pd.Timestamp(closed, tz="UTC"),
                          freq="1min", inclusive="left")
    rng = np.random.default_rng(_seed(symbol, day))
    drift = rng.choice([-1, 1]) * rng.uniform(0.2, 1.2) / 100 / len(index)
    returns = drift + rng.normal(0, 0.0005, len(index))
    bars = _ohlc(index, returns, 800 + _seed(symbol, day, "open") % 40, (symbol, day), 0.0002).round(2)
    return bars.resample(interval.replace("m", "min"), origin=index[0]).agg(
        {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum", "oi": "last"})


def futures_daily(contract):
    """A contract trades for its last 90 days, a little above the index."""
    expiry = pd.to_datetime(re.search(r"\d{2}[A-Z]{3}\d{2}", contract)[0], format="%d%b%y").tz_localize("UTC")
    index = india_daily(re.match(r"[A-Z]+", contract)[0])
    part = index[(index.index <= expiry) & (index.index > expiry - pd.Timedelta(days=90))].copy()
    carry = 1 + 0.06 * (expiry - part.index).days.to_numpy() / 365
    for column in ("open", "high", "low", "close"):
        part[column] = (part[column] * carry).round(1)
    return part


@functools.cache
def nfo_future():
    """1-minute bars of a NIFTY future from the day it was listed: legs of one to three hours around 25,500."""
    sessions = _sessions("NFO")
    minutes = [pd.date_range(pd.Timestamp(row.open, tz="UTC"), pd.Timestamp(row.close, tz="UTC"), freq="1min", inclusive="left")
               for row in sessions[pd.to_datetime(sessions["date"]) >= "2026-10-28"].itertuples()]
    index = pd.DatetimeIndex(np.concatenate(minutes), tz="UTC")
    rng = np.random.default_rng(_seed("NIFTY future"))
    away, left = np.zeros(len(index)), 0
    for i in range(1, len(index)):
        if left == 0:  # most legs lead back to the middle, so the price stays between the strikes
            left, leg = int(rng.integers(40, 200)), -np.sign(away[i - 1] or 1) * rng.uniform(-0.3, 1) * 5e-5
        away[i], left = away[i - 1] + leg + rng.normal(0, 2.5e-4), left - 1
    return _ohlc(index, np.diff(away, prepend=0), 25_500, "NIFTY future", 0.00015).round(1)


def black76(future, strike, years, right):
    """The worth of an option on a future at 13 percent volatility. Its time value is gone at expiry."""
    from scipy.special import ndtr

    spread, sign = 0.13 * np.sqrt(years), 1 if right == "CE" else -1
    d1 = np.log(future / strike) / spread + spread / 2
    return np.exp(-0.06 * years) * sign * (future * ndtr(sign * d1) - strike * ndtr(sign * (d1 - spread)))


@functools.lru_cache(maxsize=200)
def nfo_bars(symbol, interval, turn=None):
    """The future or one of its options, with a small noise of its own. From `turn` on the future goes
    the opposite way, and the options with it."""
    bars = nfo_future()
    if turn is not None:
        bars = other_future(bars, turn, bars["close"][bars.index < turn].iloc[-1]).round(1)
    option = re.fullmatch(r"[A-Z]+(\d{2}[A-Z]{3}\d{2})(\d+)(CE|PE)", symbol)
    if option:
        day, strike, right = option.groups()
        expiry = pd.to_datetime(day, format="%d%b%y").tz_localize(IST) + pd.Timedelta("15:30:00")
        years = ((expiry - bars.index) / pd.Timedelta("365D")).to_numpy()
        noise = 1 + np.random.default_rng(_seed(symbol)).normal(0, 0.002, len(bars))
        # A put is dearest where the future is lowest.
        source = {"open": "open", "high": "high", "low": "low", "close": "close"}
        if right == "PE":
            source |= {"high": "low", "low": "high"}
        worth = {to: black76(bars[of].to_numpy(), float(strike), years, right) * noise for to, of in source.items()}
        ticks = {name: np.maximum((value / 0.05).round(), 1) * 0.05 for name, value in worth.items()}
        bars = bars.assign(**{name: value.round(2) for name, value in ticks.items()})
    if interval == "1m":
        return bars
    # A session lies on one day of UTC, and 09:15 IST is a whole number of steps after midnight.
    step = "1D" if interval == "D" else interval.replace("m", "min")
    return bars.resample(step).agg({"open": "first", "high": "max", "low": "min", "close": "last",
                                    "volume": "sum", "oi": "last"}).dropna()


def crypto_bars(symbol, interval):
    """Bars around the clock, in UTC, at crypto prices with fractions."""
    key = (interval, symbol)
    if key not in _CACHE:
        step = {"D": "1D", "1d": "1D"}.get(interval, interval.replace("m", "min"))
        index = pd.date_range("2022-01-01", "2026-12-24", freq=step, tz="UTC", inclusive="left")
        size = np.sqrt(pd.Timedelta(step) / pd.Timedelta("1D"))
        _CACHE[key] = _ohlc(index, _walk(symbol, len(index), 0.012 * size, 0.03 * size, 60), 30_000, symbol, 0.01 * size).round(2)
    return _CACHE[key]


def bars_for(symbol, exchange, interval, first, last):
    if exchange == "CRYPTO":
        table = crypto_bars(symbol, interval)
        # OpenAlgo reads the dates of a request as days in India.
        return table.loc[str(pd.Timestamp(first, tz=IST)):str(pd.Timestamp(last, tz=IST) + pd.Timedelta("1D"))]
    if interval == "D":
        table = futures_daily(symbol) if exchange == "NFO" else india_daily(symbol, exchange)
        return table.loc[str(first):str(last)]
    return india_minutes(symbol, first, last, interval)


def other_future(table, moment, pivot):
    """The same bars up to `moment`, and from there on the opposite moves."""
    late, out = table.index >= moment, table.copy()
    for new, old in (("open", "open"), ("high", "low"), ("low", "high"), ("close", "close")):
        out.loc[late, new] = (pivot ** 2 / table.loc[late, old]).round(2)
    return out


# ---------------------------------------------------------------- the stand-in for the server

class Reply:
    status_code, headers = 200, {}

    def __init__(self, body):
        self.body, self.text = body, json.dumps(body)

    def json(self):
        return self.body


class FakeServer:
    """Answers the few read-only endpoints that the templates use, and refuses all others.

    until: no bar opens at or after this time. future: from this time on the prices take the
    opposite way. clock: a function with the present time; the bar that is still open then gets
    a wild price, to show that a template leaves it out. gaps: a function (symbol, times) that says
    which bars of a contract are missing.
    """

    def __init__(self, until=None, future=None, clock=None, gaps=None):
        self.until, self.future, self.clock, self.gaps = until, future, clock, gaps
        self.messages, self.refused = [], []

    def post(self, url, json=None, **options):
        endpoint = url.split("/api/v1/")[1]
        if endpoint == "ping":
            return Reply({"status": "success", "data": {"broker": "upstox", "message": "pong"}})
        if endpoint == "history":
            rows = self.bars(**json).reset_index(names="timestamp")
            rows["timestamp"] = (rows["timestamp"] - pd.Timestamp(0, tz="UTC")) // pd.Timedelta("1s")
            return Reply({"status": "success", "data": rows.to_dict("records")})
        if endpoint == "symbol":  # the futures template: the expiry in the contract's name
            day, month, year = re.search(r"(\d{2})([A-Z]{3})(\d{2})", json["symbol"]).groups()
            return Reply({"status": "success", "data": {"expiry": f"{day}-{month}-{year}"}})
        if endpoint == "telegram/notify":
            self.messages.append(json["message"])
            return Reply({"status": "success", "message": "Notification queued"})
        # The SDK turns an exception into an error reply, so the call is noted as well.
        self.refused.append(endpoint)
        raise AssertionError(f"a template called the endpoint '{endpoint}'")

    def bars(self, symbol, exchange, interval, start_date, end_date, **_):
        first, last = pd.Timestamp(start_date).date(), pd.Timestamp(end_date).date()
        derivative = exchange == "NFO" and (interval != "D" or symbol.endswith(("CE", "PE")))
        if derivative:
            table = nfo_bars(symbol, interval, self.future).loc[str(first):str(last)]
        else:
            table = bars_for(symbol, exchange, interval, first, last)
        if self.gaps is not None:
            table = table[~self.gaps(symbol, table.index)]
        if self.future is not None and not derivative:
            pivot = 820
            if interval == "D":
                name = re.match(r"[A-Z]+", symbol)[0] if exchange == "NFO" else symbol
                whole = crypto_bars(symbol, "D") if exchange == "CRYPTO" else india_daily(name)
                pivot = whole["close"][whole.index < self.future].iloc[-1]
            table = other_future(table, self.future, pivot)
        if self.until is not None:
            table = table[table.index < self.until]
        if self.clock is not None:
            table = table[table.index <= self.clock()].copy()
            length = pd.Timedelta("1D" if interval == "D" else interval)
            open_now = table.index + length > self.clock()
            table.loc[open_now, ["low", "close"]] *= 0.8
        return table


SERVERS = []


def fake_client(**settings):
    from openalgo import api

    client = api(api_key="offline-test", host="http://offline.invalid")
    client.client = FakeServer(**settings)
    SERVERS.append(client.client)
    return client


# ---------------------------------------------------------------- running a template

def load(name, **settings):
    """The template as a module, with its settings changed where a test needs a quicker run.

    A setting changes at its own line, as when the user edits the file, so everything the file works
    out from it (a contract name, a list of strikes) follows.
    """
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), FOLDER / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    tree = ast.parse((FOLDER / f"{name}.py").read_text())
    body = []
    for line in tree.body:
        body.append(line)
        if isinstance(line, ast.Assign):
            names = {n.id for n in ast.walk(line) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
            body += [ast.parse(f"{s} = _changed[{s!r}]").body[0] for s in settings if s in names]
    tree.body, module._changed = body, settings
    exec(compile(tree, spec.origin, "exec"), module.__dict__)
    for setting, value in settings.items():
        assert hasattr(module, setting), f"{name} has no setting {setting}"
        setattr(module, setting, value)
    return module


def run(name, server=None, **settings):
    """Runs main() against the stand-in server and returns what it returns."""
    module = load(name, **settings)
    client = fake_client(**(server or {}))
    module.connect = lambda: client
    module.api = lambda **_: client
    # The engine keeps bars on disk. Another future needs an empty shelf.
    shutil.rmtree(os.environ["OPENALGO_BT_CACHE"], ignore_errors=True)
    result = module.main()
    assert client.client.refused == []
    return result


SHORT = {"In-sample": ("2026-08-03", "2026-09-15"), "Out-of-sample": ("2026-09-16", "2026-10-30")}
ENGINE = {
    "india-ema-crossover": {},
    "india-supertrend": {},
    "india-rsi-mean-reversion": {},
    "india-opening-range-breakout": {"PERIODS": SHORT},
    "india-vwap-intraday": {"PERIODS": SHORT},
    "india-index-futures-roll": {},
    "india-momentum-rotation": {},
    "india-supertrend-vwap-options": {},
}
pytestmark = pytest.mark.filterwarnings("ignore")


# ---------------------------------------------------------------- what a template may contain

def test_every_file_has_an_entry_and_the_versions_are_the_tested_ones():
    from importlib.metadata import version

    names = {p.stem for p in FOLDER.iterdir() if p.suffix in (".py", ".oscript")}
    assert names == set(INFO)
    tested = json.loads((FOLDER / "templates.json").read_text())["tested_with"]
    for package, number in tested.items():
        if package != "openalgo-script":  # a Node package, checked by server/test
            assert version(package) == number, f"{package}: test again, then change tested_with"


@pytest.mark.parametrize("path", SCRIPTS, ids=lambda p: p.stem)
def test_no_order_and_no_key(path):
    from openalgo.gtt import GTTAPI
    from openalgo.options import OptionsAPI
    from openalgo.orders import OrderAPI
    from openalgo.strategy_api import StrategyAPI

    text = path.read_text()
    tree = ast.parse(text)
    used = {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)}
    orders = {m for c in (OrderAPI, GTTAPI, StrategyAPI) for m in vars(c) if not m.startswith("_")}
    orders |= {m for m in vars(OptionsAPI) if "order" in m}
    assert {"placeorder", "placegttorder", "optionsorder"} <= orders
    assert not used & orders

    # Positive lists: a new name must be looked at before it is allowed.
    def names_on(owner):
        return {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)
                and isinstance(n.value, ast.Name) and n.value.id == owner}

    assert names_on("client") <= {"history", "telegram"}
    assert names_on("bt") <= {"Strategy", "backtest", "optimize", "walk_forward", "robustness",
                              "size", "pct", "points", "errors", "costs", "data", "reference"}
    # Of bt.data only the function that reads bars.
    assert {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)
            and isinstance(n.value, ast.Attribute) and n.value.attr == "data"
            and isinstance(n.value.value, ast.Name) and n.value.value.id == "bt"} <= {"load_bars"}
    imported = {(n.module or "").split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
    imported |= {a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    assert imported <= {"os", "time", "math", "warnings", "importlib", "numpy", "pandas", "vectorbt", "openalgo", "ccxt",
                        "plotly"}
    # importlib is for one thing: a second template, by the name in a constant, which passes this test itself.
    if "importlib" in imported:
        assert names_on("importlib") == {"import_module"}
        calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call) and getattr(n.func, "attr", "") == "import_module"]
        assert [ast.unparse(c) for c in calls] == ["importlib.import_module(STRATEGY)"]
        assert re.findall(r'^STRATEGY = "(.+?)"', text, re.M) == [OPTIONS]
        assert names_on("rules") <= {"connect", "contracts", "SupertrendVwapOptions", "PERIODS", "CAPITAL", "FUTURE",
                                     "EXCHANGE", "INTERVAL", "SLIPPAGE_PCT", "SQUARE_OFF", "MAX_TRADES", "report"}

    # The key comes from the environment, and the only address is the user's own computer.
    assert not re.search(r"[0-9a-fA-F]{24,}", text)
    assert set(re.findall(r"https?://[^\s\"')]+", text)) <= {"http://127.0.0.1:5000"}
    if INFO[path.stem]["engine"] == "openalgo":
        assert "CRYPTO" not in text


def test_the_engine_still_refuses_crypto():
    """The reason why the crypto templates use VectorBT. When this fails, tell the user the news."""
    import openalgo.backtest as bt

    class Coin(bt.Strategy):
        symbol, exchange, interval = "BTCUSDFUT", "CRYPTO", "D"

    with pytest.raises(Exception, match="crypto symbols .* are not supported yet"):
        bt.backtest(Coin, data=crypto_bars("BTCUSDFUT", "D"), start="2025-01-01", end="2025-06-30", capital=1000)


# ---------------------------------------------------------------- Indian templates

def decided(result, before=None):
    """The orders of a run as (time of the decision, symbol, side, quantity)."""
    table = result.orders
    if before is not None:
        table = table[table["decided_at"] < before]
    return list(table[["decided_at", "symbol", "side", "quantity_units"]].itertuples(index=False, name=None))


@pytest.mark.parametrize("name", ENGINE)
def test_engine_template(name, capsys):
    settings = ENGINE[name]
    results = run(name, **settings)
    shown = capsys.readouterr().out
    for period, result in results.items():
        assert len(result.trade_list()) > 0, f"{name} made no trade {period}"
        assert result.metrics["total_costs"] > 0
        assert period in shown
    assert "Trades  " in shown and "Charges" in shown
    # What the engine warns about is on the screen, short, and once for each run.
    for result in results.values():
        for text in result.warnings:
            assert text.split(". ")[0] in shown or "generic cash-equity instrument" in text
    assert "Finance Act" not in shown and "generic cash-equity" not in shown

    # A cut and another future in the middle of the second period change no earlier decision.
    first, last = map(pd.Timestamp, results["Out-of-sample"].orders["decided_at"].iloc[[0, -1]])
    cut = (first + (last - first) / 2).tz_convert("UTC").normalize()
    known = decided(results["Out-of-sample"], before=cut)
    assert known, "no order before the cut: the check would prove nothing"
    start = load(name, **settings).PERIODS["Out-of-sample"][0]
    period = {"Out-of-sample": (start, f"{cut - pd.Timedelta(days=1):%Y-%m-%d}")}
    assert decided(run(name, {"until": cut}, PERIODS=period)["Out-of-sample"]) == known
    period = {"Out-of-sample": (start, f"{last:%Y-%m-%d}")}
    other = run(name, {"future": cut}, PERIODS=period)["Out-of-sample"]
    assert decided(other, before=cut) == known
    assert decided(other) != decided(results["Out-of-sample"])
    capsys.readouterr()


def test_the_rejected_orders_and_the_unverified_charges_are_named(capsys):
    run("india-momentum-rotation")
    shown = capsys.readouterr().out
    assert re.search(r"Note: \d+ of \d+ orders were rejected .*more than the free cash", shown)
    assert re.search(r"Note: charges: .* used for 2026-11-30 are verified only up to an earlier date", shown)


@pytest.mark.parametrize("name", sorted(p.stem for p in SCRIPTS if p.stem.startswith("india-")))
def test_missing_prices_end_with_two_plain_lines(name, monkeypatch):
    """Without the prices of a contract or a share the reader gets a sentence, no traceback."""
    import openalgo

    client = fake_client(until=pd.Timestamp("2015-06-01", tz="UTC"))
    monkeypatch.setattr(openalgo, "api", lambda **_: client)
    # Python looks for a second template in the folder of the first.
    monkeypatch.syspath_prepend(str(FOLDER))
    monkeypatch.delitem(sys.modules, OPTIONS, raising=False)
    shutil.rmtree(os.environ["OPENALGO_BT_CACHE"], ignore_errors=True)
    with pytest.raises(SystemExit) as stop, contextlib.redirect_stdout(io.StringIO()):
        runpy.run_path(str(FOLDER / f"{name}.py"), run_name="__main__")
    lines = str(stop.value).strip().split("\n")
    assert len(lines) == 2 and lines[0].startswith("Stopped: ")
    module = load(name)
    assert getattr(module, "rules", module).EXCHANGE in lines[0], "it names the symbol"
    assert "Historify" in lines[1]


@pytest.mark.parametrize("name", ["india-opening-range-breakout", "india-vwap-intraday",
                                  "india-supertrend-vwap-options"])
def test_intraday_times(name):
    results, module = run(name, **ENGINE[name]), load(name)
    for result in results.values():
        trades = result.trade_list()
        entry, exit_ = trades["entry_time"], trades["exit_time"]
        assert (entry.dt.date == exit_.dt.date).all()
        assert entry.dt.strftime("%H:%M").max() <= module.LAST_ENTRY
        assert exit_.dt.strftime("%H:%M").max() <= module.SQUARE_OFF
        assert entry.dt.date.value_counts().max() <= getattr(module, "MAX_TRADES", 1)


def test_vwap_entries_against_a_vwap_worked_out_here():
    result = run("india-vwap-intraday", PERIODS=SHORT)["In-sample"]
    first, last = (pd.Timestamp(d).date() for d in SHORT["In-sample"])
    bars = india_minutes("RELIANCE", first, last, "5m").tz_convert(IST)
    day = bars.index.date
    typical = (bars["high"] + bars["low"] + bars["close"]) / 3
    vwap = (typical * bars["volume"]).groupby(day).cumsum() / bars["volume"].groupby(day).cumsum()
    above = bars["close"] > vwap
    # An entry fills at the open of the bar after the one that closed above the VWAP.
    signal = pd.DatetimeIndex(result.trade_list()["entry_time"]) - pd.Timedelta("5min")
    assert len(signal) > 0 and above.loc[signal].all()
    assert not above.loc[signal - pd.Timedelta("5min")].any()


# ---------------------------------------------------------------- bought options

OPTIONS = "india-supertrend-vwap-options"
EIGHT_DAYS = {"In-sample": ("2026-11-11", "2026-11-20")}
FIVE = pd.Timedelta("5min")


def options_run(server=None, **settings):
    """One short period of the options template, with its entry orders."""
    result = run(OPTIONS, server, **{"PERIODS": EIGHT_DAYS, **settings})["In-sample"]
    orders = result.orders
    return result, orders[orders["side"] == "BUY"] if len(orders) else orders


def agreement_by_hand(period=10, multiplier=3.0):
    """CE, PE or None for every 5-minute bar of the future, by the time the bar closed. Supertrend and
    VWAP are worked out here, without the package."""
    bars = nfo_bars("NIFTY25JAN27FUT", "5m").tz_convert(IST)
    high, low, close = (bars[name].to_numpy() for name in ("high", "low", "close"))
    before = np.r_[close[0], close[:-1]]
    true_range = np.maximum(high, before) - np.minimum(low, before)
    average = pd.Series(true_range).ewm(alpha=1 / period, adjust=False).mean().to_numpy()
    upper, lower = (high + low) / 2 + multiplier * average, (high + low) / 2 - multiplier * average
    up = np.ones(len(bars), dtype=bool)
    for i in range(1, len(bars)):
        if close[i - 1] <= upper[i - 1]:
            upper[i] = min(upper[i], upper[i - 1])
        if close[i - 1] >= lower[i - 1]:
            lower[i] = max(lower[i], lower[i - 1])
        up[i] = close[i] >= lower[i] if up[i - 1] else close[i] > upper[i]
    typical, day = (bars["high"] + bars["low"] + bars["close"]) / 3, bars.index.date
    vwap = (typical * bars["volume"]).groupby(day).cumsum() / bars["volume"].groupby(day).cumsum()
    sides = np.where(up & (close > vwap), "CE", np.where(~up & (close < vwap), "PE", ""))
    return pd.Series(sides, index=bars.index + FIVE)


def test_the_made_up_options_behave_like_options():
    future = nfo_bars("NIFTY25JAN27FUT", "5m")["close"]
    call, put = (nfo_bars(f"NIFTY25JAN2725500{right}", "5m")["close"] for right in ("CE", "PE"))
    assert call.pct_change().corr(future.pct_change()) > 0.8
    assert put.pct_change().corr(future.pct_change()) < -0.8
    # Call less put is the future less the strike, but for interest and the noise.
    assert ((call - put) - (future - 25_500)).abs().max() < 20
    # Time value goes: at the same price of the future an option is worth less a month later.
    assert black76(25_500, 25_500, 30 / 365, "CE") < 0.8 * black76(25_500, 25_500, 60 / 365, "CE")
    assert black76(25_500, 25_400, 1e-9, "CE") == pytest.approx(100, abs=0.01)


def test_options_are_bought_when_the_two_start_to_agree():
    """A call after both turned up and a put after both turned down, on that bar and on no other."""
    results, module = run(OPTIONS), load(OPTIONS)
    side = agreement_by_hand(module.ATR_PERIOD, module.MULTIPLIER)
    starts = side[(side != "") & (side != side.shift())]
    clock = starts.index.strftime("%H:%M")
    starts = starts[(clock >= module.FIRST_ENTRY) & (clock < module.LAST_ENTRY)]
    for name, result in results.items():
        assert not result.orders["symbol"].str.endswith("FUT").any(), "the future only gives signals"
        bought = result.orders[result.orders["side"] == "BUY"].set_index("decided_at")["symbol"].str[-2:]
        assert set(bought) == {"CE", "PE"} and bought.index.is_unique
        assert (starts.reindex(bought.index) == bought).all()
        # A start that brought no order fell into a trade that was still open.
        first, last = module.PERIODS[name]
        trades = result.trade_list()
        for moment in starts.loc[first:last].index.difference(bought.index):
            assert ((trades["entry_time"] <= moment) & (moment <= trades["exit_time"])).any(), moment
        # One position at a time.
        assert (trades["entry_time"].to_numpy()[1:] >= trades["exit_time"].to_numpy()[:-1]).all()


@pytest.mark.parametrize("step", [100, 50])
def test_the_strike_is_the_nearest_to_the_future(step, capsys):
    result, bought = options_run(STEP=step)
    closes = nfo_bars("NIFTY25JAN27FUT", "5m")["close"]
    assert len(bought) > 10 and bought["symbol"].nunique() > 3
    for moment, symbol in zip(bought["decided_at"], bought["symbol"]):
        close, strike = closes[moment.tz_convert("UTC") - FIVE], int(symbol[-7:-2])
        assert strike % step == 0 and abs(strike - close) <= step / 2
    # A call and a put for every strike between the lowest and the highest price are loaded.
    first, last = EIGHT_DAYS["In-sample"]
    lowest, highest = (round(price / step) for price in closes.loc[first:last].agg(["min", "max"]))
    assert f"Options      : {2 * (highest - lowest + 1)} loaded, 0 without prices" in capsys.readouterr().out


@pytest.mark.parametrize("settings", [{}, {"RISK_PCT": 4, "CAPITAL": 3_000_000}, {"STOP_PCT": 3}])
def test_an_option_trade_risks_no_more_than_allowed(settings):
    result, _ = options_run(**settings)
    module, trades = load(OPTIONS, **settings), result.trade_list()
    assert len(trades) > 5 and (trades["quantity"] % 65 == 0).all()
    # Nothing is open at a decision, so the account is the capital and all that was won or lost.
    account = module.CAPITAL + trades["net_pnl"].cumsum().shift(fill_value=0)
    for trade, money in zip(trades.itertuples(), account):
        premium = nfo_bars(trade.symbol, "5m")["close"][trade.entry_time.tz_convert("UTC") - FIVE]
        risk = trade.quantity * premium * module.STOP_PCT / 100
        assert 0 < risk <= money * module.RISK_PCT / 100
    stopped = trades[trades["exit_reason"] == "leg_sl"]
    assert len(stopped) or settings.get("STOP_PCT") != 3
    assert (stopped["exit_price"] / stopped["entry_price"]).between(0.96, 0.971).all()


def test_no_lot_no_trade_and_the_output_counts_it(capsys):
    result, bought = options_run(RISK_PCT=0.1)
    shown = capsys.readouterr().out
    assert len(result.trade_list()) == 0 and len(bought) == 0
    assert len(result.skipped) > 5
    assert f"Not traded   : {len(result.skipped)} signals where one lot risked more than 0.1 percent" in shown


def test_options_run_without_any_signal(capsys):
    result, _ = options_run(FIRST_ENTRY="14:00", LAST_ENTRY="14:00")
    shown = capsys.readouterr().out
    assert len(result.trade_list()) == 0
    assert "Not traded   : 0 signals" in shown and re.search(r"double slippage +0 +0\n", shown)


def test_options_leave_in_time():
    results, module = run(OPTIONS), load(OPTIONS)
    trades = pd.concat([r.trade_list() for r in results.values()])
    orders = pd.concat([r.orders for r in results.values()])
    clock = orders[orders["side"] == "BUY"]["decided_at"].dt.strftime("%H:%M")
    assert module.FIRST_ENTRY <= clock.min() and clock.max() < module.LAST_ENTRY
    held = trades["exit_time"] - trades["entry_time"]
    assert held.max() == module.MAX_BARS * FIVE
    assert (held[trades["exit_reason"] == "time_exit"] == held.max()).all()
    # Lost agreement: the trade ends at the first bar on which the two no longer say the same.
    side = agreement_by_hand(module.ATR_PERIOD, module.MULTIPLIER)
    lost = trades[trades["exit_reason"] == "signal"]
    assert len(lost) > 10
    for trade in lost.itertuples():
        during = side.loc[trade.entry_time:trade.exit_time]
        assert (during.iloc[:-1] == trade.symbol[-2:]).all() and during.iloc[-1] != trade.symbol[-2:]


def test_no_option_is_bought_on_the_expiry_day():
    """The contracts of November: they end on Monday the 23rd, because the 24th is a holiday."""
    period = {"In-sample": ("2026-11-11", "2026-11-23")}
    result, bought = options_run(EXPIRY="23NOV26", PERIODS=period)
    assert len(result.trade_list()) > 5
    last_day = pd.Timestamp("2026-11-23").date()
    assert bought["decided_at"].dt.date.max() < last_day
    # The same future had signals on that day: with the January contracts they are traded.
    _, january = options_run(PERIODS=period)
    assert (january["decided_at"].dt.date == last_day).any()


def test_an_option_without_any_price_is_left_out_and_named(capsys):
    """Far strikes may not trade for weeks. The engine alone would stop the whole run at the first one."""
    _, bought = options_run()
    capsys.readouterr()
    lost = bought.iloc[4]["symbol"]
    _, other = options_run({"gaps": lambda symbol, times: np.full(len(times), symbol == lost)})
    shown = capsys.readouterr().out
    assert re.search(rf"^Options      : \d+ loaded, 1 without prices in these dates {lost}$", shown, re.M)
    assert len(other) > 5 and lost not in set(other["symbol"])
    assert re.search(r"[1-9]\d* where the option did not trade in time", shown)
    # Up to the first signal that needed it nothing is different.
    until = bought[bought["symbol"] == lost]["decided_at"].iloc[0]
    same = ["decided_at", "symbol", "quantity_units"]
    before = bought[bought["decided_at"] < until][same]
    assert before.to_numpy().tolist() == other[other["decided_at"] < until][same].to_numpy().tolist()
    # No option at all: the run ends in peace and says why nothing was traded.
    result, _ = options_run({"gaps": lambda symbol, times: np.full(len(times), not symbol.endswith("FUT"))})
    shown = capsys.readouterr().out
    assert len(result.orders) == 0 and "Options      : 0 loaded, " in shown
    assert re.search(r"[1-9]\d* where the option did not trade in time", shown)


def test_an_option_that_does_not_trade_is_not_bought_late(capsys):
    result, _ = options_run()
    first = result.trade_list().iloc[0]
    capsys.readouterr()

    def missing(begin):
        return lambda symbol, times: ((symbol == first["symbol"]) & (times >= begin)
                                      & (times < first["entry_time"] + pd.Timedelta("40min")))

    # No bar after the decision: the order waits two bars and is withdrawn.
    _, bought = options_run({"gaps": missing(first["entry_time"])})
    assert bought.iloc[0][["decided_at", "symbol", "status"]].tolist() == [first["entry_time"], first["symbol"], "Canceled"]
    assert re.search(r"[1-9]\d* where the option did not trade in time", capsys.readouterr().out)
    # No bar at the decision either: no order at all.
    _, bought = options_run({"gaps": missing(first["entry_time"] - FIVE)})
    assert first["entry_time"] not in set(bought["decided_at"])
    assert re.search(r"[1-9]\d* where the option did not trade in time", capsys.readouterr().out)


def test_option_orders_do_not_look_ahead():
    """The future turns round at the very moment of a decision: nothing up to it changes."""
    result, bought = options_run()
    moments = bought["decided_at"].iloc[[3, len(bought) // 2, -3]]
    for moment in moments:
        until = moment + pd.Timedelta("1s")  # this decision counts too
        other, _ = options_run({"future": moment.tz_convert("UTC")})
        assert decided(other, before=until) == decided(result, before=until)
        assert decided(other) != decided(result)


def test_what_the_costs_took_and_the_stress_table(capsys):
    result, _ = options_run()
    shown = capsys.readouterr().out
    trades, m = result.trade_list(), result.metrics
    charges, slippage = m["total_costs"], m["total_slippage"]
    before = trades["net_pnl"].sum() + charges + slippage
    assert slippage > 0 and f"Before both  : Rs {before:,.2f}" in shown
    assert before > 0 and f"they took {(charges + slippage) / before:.0%} of it" in shown
    table = {label: (int(count), int(net.replace(",", ""))) for label, count, net in
             re.findall(r"^(as above|double slippage|entries one bar later) +(\d+) +(-?[\d,]+)$", shown, re.M)}
    assert table["as above"] == (len(trades), round(m["net_profit"]))
    # Twice the slippage costs about the same amount once more.
    lost = table["as above"][1] - table["double slippage"][1]
    assert table["double slippage"][0] == len(trades) and 0.8 * slippage < lost < 1.2 * slippage
    late = result.rerun(delay_entries=1)
    assert table["entries one bar later"] == (len(late.trade_list()), round(late.metrics["net_profit"]))
    fills = late.trade_list()["entry_time"]
    decisions = set(late.orders[late.orders["side"] == "BUY"]["decided_at"] + FIVE)
    assert set(fills) <= decisions


def test_a_stress_run_that_got_other_prices_says_so(monkeypatch, capsys):
    """The server gives the bars before the start once and fails to repeat them for the stress runs."""
    post = FakeServer.post

    def failing(self, url, json=None, **options):
        if json.get("symbol", "").endswith("FUT") and json.get("end_date", "9") < "2026-11-01":
            raise ConnectionError("made-up failure")
        return post(self, url, json=json, **options)

    options_run()
    assert "do not compare" not in capsys.readouterr().out
    monkeypatch.setattr(FakeServer, "post", failing)
    options_run()
    marked = re.findall(r"^(.+?) +\d+ +-?[\d,]+  \(got other prices, do not compare\)$", capsys.readouterr().out, re.M)
    assert marked == ["double slippage", "entries one bar later"]


# ---------------------------------------------------------------- the options strategy, tested further

RESEARCH = "india-options-walk-forward"
WHOLE = ("2026-11-11", "2026-12-24")
SMALL = {"atr_period": (10,), "multiplier": (3.0, 4.0)}


def research(monkeypatch, server=None, strategy=None, **settings):
    """Runs the research template beside the strategy template, each with its own changed settings.
    Returns the results, the template, the strategy file and what was asked of the server."""
    rules, client, asked = load(OPTIONS, **(strategy or {})), fake_client(**(server or {})), []
    post = client.client.post

    def noted(url, json=None, **options):
        asked.append((url.split("/api/v1/")[1], json))
        return post(url, json=json, **options)

    client.client.post = noted
    rules.connect = lambda: client
    monkeypatch.setitem(sys.modules, OPTIONS, rules)
    shutil.rmtree(os.environ["OPENALGO_BT_CACHE"], ignore_errors=True)
    module = load(RESEARCH, **settings)
    results = module.main()
    assert client.client.refused == []
    return results, module, rules, asked


def test_research_prints_its_three_parts(monkeypatch, capsys):
    results, module, rules, asked = research(monkeypatch)
    shown = capsys.readouterr().out
    first, second, third = (shown.index(title) for title in ("1. Optimization, 2026-11-11 to 2026-12-04 only",
                            "2. Walk-forward, 2026-11-11 to 2026-12-24", "3. Monte Carlo of the plain setting"))
    assert first < second < third
    # 1. The table, the best one with its neighbours, and the luck figures of the engine.
    sweep = results["sweep"]
    table = sweep.table.set_index(["atr_period", "multiplier"])
    best = tuple(sweep.best.values())
    assert len(table) == 9 and table["net_profit"].idxmax() == best
    assert re.search(rf"^ +{best[0]} +{best[1]} +{table.loc[best, 'net_profit']:.2f} .* best$", shown, re.M)
    steps = [abs(np.array([module.GRID[k].index(v) for k, v in zip(module.GRID, row)])
                 - [module.GRID[k].index(v) for k, v in zip(module.GRID, best)]).max() for row in table.index]
    assert shown.count("next to it") == steps.count(1) >= 3
    assert f"Deflated Sharpe ratio   : {sweep.deflated_sharpe:.2f}" in shown
    assert f"Overfitting probability : {sweep.overfitting_probability:.2f}" in shown
    assert f"The best: Rs {table['net_profit'].max():,.0f}" in shown
    assert "Both rest on 17 trading days" in shown
    # The plain setting earns in the search what it earns in the strategy's own run.
    alone = run(OPTIONS)["In-sample"].metrics
    assert table.loc[(10, 3.0), "net_profit"] == alone["net_profit"] and table.loc[(10, 3.0), "trades"] == alone["trades"]
    # 2. The folds, the profit of the tested days only, the efficiency and the warning.
    walk = results["walk"]
    assert len(walk.folds) == 3 and (walk.folds["trades"] > 5).all()
    assert f"Net profit, tested days : Rs {walk.net_profit:,.2f}" in shown
    assert f"Efficiency              : {walk.efficiency:.2f}" in shown
    assert f", {(walk.folds['net_profit'] > 0).sum()} of 3 tested folds made money" in shown
    assert "Too few trades to judge: a tested part with under 30 trades" in shown and "was not tested" not in shown
    # 3. The three cases of both kinds, in percent.
    count = len(results["plain"].trade_list())
    assert f"31 days and {count} trades, drawn again 1,000 times" in shown
    assert count >= 30 and "too little to be trusted" not in shown
    for study in results["studies"].values():
        for level, case in ((0.05, "bad"), (0.5, "middle"), (0.95, "good")):
            back, fall = study.percentiles.loc[level, ["final_return", "max_drawdown"]] * 100
            assert re.search(rf"{case} +{back:.2f} +{fall:.2f}$", shown, re.M)
        assert study.actual["final_return"] == pytest.approx(results["plain"].metrics["net_profit"] / rules.CAPITAL)
        # Read at the end of a day or trade, so never deeper than the drawdown in the report above it.
        assert results["plain"].metrics["max_drawdown"] <= study.actual["max_drawdown"] < 0
    # The strategy file keeps the engine's warnings quiet, so its report has to show them.
    report = shown[shown.index("The plain setting (as in the strategy file), 2026-11-11 to 2026-12-24"):third]
    assert "Not traded   : 0 signals" in report and "Fills, stops : on 1m bars" in report
    assert re.search(r"^Note: charges: .* are verified only up to an earlier date", report, re.M)
    # The number of requests that templates.json names.
    named = int(re.search(r"20 options asked the server about (\d+) times", " ".join(INFO[RESEARCH]["limits"]))[1])
    assert "Options      : 20 loaded" in shown and abs(len(asked) - named) < 15


def test_the_search_never_sees_the_second_period(monkeypatch):
    import openalgo.backtest as bt

    optimize, periods = bt.optimize, []
    monkeypatch.setattr(bt, "optimize", lambda *a, **k: (periods.append((k["start"], k["end"])), optimize(*a, **k),
                                                         asked_by_then.append(len(asked)))[1])
    asked, asked_by_then = [], []
    post = FakeServer.post
    monkeypatch.setattr(FakeServer, "post", lambda self, url, json=None, **o: (asked.append(json), post(self, url, json=json, **o))[1])
    settings = {"GRID": SMALL, "FOLDS": 2}
    results, _, rules, _ = research(monkeypatch, **settings)
    split = rules.PERIODS["In-sample"][1]
    assert periods == [rules.PERIODS["In-sample"]]
    before = [request["end_date"] for request in asked[:asked_by_then[0]] if "end_date" in request]
    assert len(before) > 50 and max(before) <= split
    assert max(request["end_date"] for request in asked if "end_date" in request) > split
    # Another future from the second period on changes the walk and nothing in the search.
    other, *_ = research(monkeypatch, {"future": pd.Timestamp("2026-12-07", tz="UTC")}, **settings)
    pd.testing.assert_frame_equal(other["sweep"].table, results["sweep"].table)
    assert not other["walk"].folds.equals(results["walk"].folds)


def test_the_walk_equals_separate_runs(monkeypatch):
    """Each fold by hand, on the server's own bars and with the options of its own dates only: the same
    pick, the same trades. So the longer list of options and the bars kept in memory change nothing."""
    import openalgo.backtest as bt

    results, module, rules, _ = research(monkeypatch, GRID={"atr_period": (10, 14), "multiplier": (2.0, 3.0)})
    walk, client, total = results["walk"], rules.connect(), 0
    whole = module.Strategy.symbols
    for fold in walk.folds.itertuples():
        inside, tested = [(f"{a:%Y-%m-%d}", f"{b:%Y-%m-%d}") for a, b in (
            (fold.in_sample_start, fold.in_sample_end), (fold.out_of_sample_start, fold.out_of_sample_end))]
        assert inside[1] < tested[0]
        module.Strategy.symbols = quiet(rules.contracts, client, *inside)
        sweep = bt.optimize(module.Strategy, client, start=inside[0], end=inside[1], workers=1, **module.GRID, **module.ACCOUNT)
        assert sweep.best == {"atr_period": fold.atr_period, "multiplier": fold.multiplier}
        module.Strategy.symbols = quiet(rules.contracts, client, *tested)
        assert len(module.Strategy.symbols) < len(whole)
        alone = bt.backtest(module.Strategy, client, start=tested[0], end=tested[1], params=sweep.best, **module.ACCOUNT)
        assert (len(alone.trade_list()), alone.metrics["net_profit"]) == (fold.trades, pytest.approx(fold.net_profit, abs=0.005))
        total += alone.metrics["net_profit"]
    assert walk.net_profit == pytest.approx(total, abs=0.01)


def test_worker_processes_lose_the_options(monkeypatch):
    """The reason for workers=1. When this fails, the engine has changed: more processes may work now."""
    import importlib

    import openalgo.backtest as bt

    # The real file, because a worker process looks for it by its name.
    monkeypatch.syspath_prepend(str(FOLDER))
    monkeypatch.delitem(sys.modules, OPTIONS, raising=False)
    rules, client = importlib.import_module(OPTIONS), fake_client()
    module = load(RESEARCH)
    rules.SupertrendVwapOptions.symbols = quiet(rules.contracts, client, *WHOLE)

    def folds(workers):
        return bt.walk_forward(module.Strategy, client, start=WHOLE[0], end=WHOLE[1], folds=2, workers=workers,
                               **SMALL, **module.ACCOUNT).folds

    assert (folds(1)["trades"] > 10).all()
    assert (folds(2)["trades"] == 0).all() and (folds(2)["net_profit"] == 0).all()


def test_monte_carlo_is_repeatable_and_agrees_with_draws_made_here(monkeypatch, capsys):
    settings = {"GRID": SMALL, "FOLDS": 2}
    results, module, _, _ = research(monkeypatch, **settings)
    capsys.readouterr()
    again = module.monte_carlo(results["plain"])
    shown = capsys.readouterr().out
    for what, study in results["studies"].items():
        pd.testing.assert_frame_equal(again[what].runs, study.runs)
    module.SEED = 8
    assert not module.monte_carlo(results["plain"])["trades"].runs.equals(again["trades"].runs)
    assert "too little to be trusted" not in shown
    # Lists of as many trades, drawn with repeats, booked one after another on the capital.
    pnl = results["plain"].trade_list()["net_pnl"].to_numpy()
    drawn = np.random.default_rng(1).choice(pnl, size=(20_000, len(pnl)))
    account = module.ACCOUNT["capital"] + np.cumsum(drawn, axis=1)
    peak = np.maximum(np.maximum.accumulate(account, axis=1), module.ACCOUNT["capital"])
    mine = {"final_return": account[:, -1] / module.ACCOUNT["capital"] - 1, "max_drawdown": (account / peak - 1).min(axis=1)}
    for name, values in mine.items():
        theirs = again["trades"].percentiles.loc[[0.05, 0.5, 0.95], name]
        np.testing.assert_allclose(theirs, np.percentile(values, [5, 50, 95]), atol=0.006)


def test_research_without_any_signal(monkeypatch, capsys):
    results, *_ = research(monkeypatch, strategy={"FIRST_ENTRY": "14:00", "LAST_ENTRY": "14:00"}, GRID=SMALL, FOLDS=2)
    shown = capsys.readouterr().out
    assert "No combination made money in these days: there is nothing to pick." in shown
    assert "Deflated" not in shown and "nan" not in shown and "next to it" not in shown
    for fold in (1, 2):
        assert f"Fold {fold}: no combination made money on the picking days, so its pick says nothing." in shown
    assert "Efficiency              : cannot be judged" in shown and "Too few trades to judge" in shown
    assert "Without a trade there is nothing to draw." in shown and results["studies"] == {}


def test_research_says_why_little_was_traded(monkeypatch, capsys):
    """An account too small for one lot, and options that trade only now and then: without a word on it
    the reader would blame the rules."""
    settings = {"GRID": SMALL, "FOLDS": 2}
    research(monkeypatch, strategy={"CAPITAL": 100_000}, **settings)
    assert re.search(r"Not traded   : [1-9]\d+ signals where one lot risked more than 1 percent", capsys.readouterr().out)

    def thin(symbol, times):
        """Three of five 5-minute bars of an option are missing, the same ones for every question."""
        blocks = np.asarray(times.as_unit("s").asi8 // 300 + _seed(symbol)).astype("uint64")
        return (pd.util.hash_array(blocks) % 5 >= 2) & (not symbol.endswith("FUT"))

    results, *_ = research(monkeypatch, {"gaps": thin}, **settings)
    missed = int(re.search(r"(\d+) where the option did not trade in time", capsys.readouterr().out)[1])
    assert 0 < len(results["plain"].trade_list()) < missed


def test_research_with_few_trades_and_the_stop_loss_in_the_grid(monkeypatch, capsys):
    """The start in the middle of a month matters too: bt.walk_forward alone would stop, because the bars
    before it hold no close of the month before."""
    periods = {"In-sample": ("2026-11-16", "2026-11-20"), "Out-of-sample": ("2026-11-23", "2026-11-27")}
    results, *_ = research(monkeypatch, strategy={"PERIODS": periods}, GRID={"stop_pct": (3, 15)}, FOLDS=2)
    shown = capsys.readouterr().out
    assert 0 < len(results["plain"].trade_list()) < 30 and "Under 30 trades these ranges rest on too little" in shown
    profit = results["sweep"].table.set_index("stop_pct")["net_profit"]
    assert profit[3] != profit[15]
    assert f"Next to the best        : 0% made money, the middle one Rs {profit[3]:,.0f}. The best: Rs {profit[15]:,.0f}" in shown
    assert re.search(r"^Note: The best combination .* looks like a lone spike, not a plateau$", shown, re.M)
    # Five days are too few to split into halves and compare them.
    assert "Overfitting probability : cannot be judged" in shown


def test_an_option_without_prices_in_a_part_costs_a_fold_and_the_output_says_so(monkeypatch, capsys):
    """The engine leaves such a fold out without a word. The search has a list of its own and goes on."""
    settings = {"GRID": SMALL, "FOLDS": 2}
    whole, module, *_ = research(monkeypatch, **settings)
    lost, folds = "NIFTY25JAN2725800CE", whole["walk"].folds
    assert lost in module.Strategy.symbols and (folds["trades"] > 0).all()
    capsys.readouterr()
    start, end = (pd.Timestamp(folds.loc[2, name], tz="UTC") for name in ("out_of_sample_start", "out_of_sample_end"))
    gap = {"gaps": lambda symbol, times: np.asarray((symbol == lost) & (times >= start) & (times < end + pd.Timedelta("1D")))}
    other, *_ = research(monkeypatch, gap, **settings)
    shown = capsys.readouterr().out
    assert re.findall(r"Fold (\d) was not tested", shown) == ["2"]
    assert other["walk"].net_profit == pytest.approx(folds.loc[1, "net_profit"], abs=0.01)
    # The engine's own share counts the lost fold as one that lost, and its efficiency the days in between.
    assert f", {int(folds.loc[1, 'net_profit'] > 0)} of 1 tested folds made money" in shown
    assert "Efficiency              : cannot be judged" in shown
    # Without prices in the whole first period: the engine alone would stop the search at this option.
    split = pd.Timestamp("2026-12-07", tz="UTC")
    late = {"gaps": lambda symbol, times: np.asarray((symbol == lost) & (times < split))}
    other, *_ = research(monkeypatch, late, **settings)
    pd.testing.assert_frame_equal(other["sweep"].table, whole["sweep"].table)
    assert "Fold 1 was not tested" in capsys.readouterr().out
    # Prices on the last day only: no fold is left, and no figure pretends to be one.
    never = {"gaps": lambda symbol, times: np.asarray((symbol == lost) & (times < pd.Timestamp(WHOLE[1], tz="UTC")))}
    research(monkeypatch, never, **settings)
    shown = capsys.readouterr().out
    assert shown.count("was not tested") == 2 and "Net profit, tested days" not in shown and "3. Monte Carlo" in shown


def test_research_without_the_strategy_file(monkeypatch, tmp_path):
    shutil.copy(FOLDER / f"{RESEARCH}.py", tmp_path)
    monkeypatch.setattr(sys, "path", [str(tmp_path), *(p for p in sys.path if Path(p) != FOLDER)])
    monkeypatch.delitem(sys.modules, OPTIONS, raising=False)
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(str(tmp_path / f"{RESEARCH}.py"), run_name="__main__")
    lines = str(stop.value).strip().split("\n")
    assert len(lines) == 2 and lines[0] == f"Stopped: {OPTIONS}.py is not in this folder."
    assert lines[1].startswith("Save that template next to this file")
    # A package that the strategy file misses is another problem and keeps its own message.
    (tmp_path / f"{OPTIONS}.py").write_text("import a_package_that_is_missing\n")
    with pytest.raises(ModuleNotFoundError, match="a_package_that_is_missing"):
        runpy.run_path(str(tmp_path / f"{RESEARCH}.py"), run_name="__main__")


def test_engine_parameter_sweep(capsys):
    settings = {"WORKERS": 1}
    results = run("india-parameter-sweep", **settings)
    shown = capsys.readouterr().out
    assert len(results["Sweep"].table) == 25 and "Probability of overfitting" in shown
    assert len(results["Plain"].trade_list()) > 0
    # The sweep must not know the held-out period: another future there changes nothing in it.
    cut = pd.Timestamp("2024-07-01", tz="UTC")
    other = run("india-parameter-sweep", {"future": cut}, **settings)
    pd.testing.assert_frame_equal(other["Sweep"].table, results["Sweep"].table)
    assert decided(other["Plain"]) != decided(results["Plain"])


def test_engine_walk_forward(capsys):
    settings = {"WORKERS": 1, "RUNS": 20}
    results = run("india-walk-forward-robustness", **settings)
    folds, verdicts = results["walk"].folds, results["checks"].verdicts
    assert len(folds) == 4 and folds["trades"].sum() > 0
    assert len(verdicts) == 7 and (verdicts["verdict"] != "not judged").sum() >= 5
    assert "Efficiency" in capsys.readouterr().out
    # Another future after the second fold leaves the first two folds as they were.
    cut = pd.Timestamp(folds["out_of_sample_end"].iloc[1], tz="UTC") + pd.Timedelta(days=1)
    other = run("india-walk-forward-robustness", {"future": cut}, CHECKS=("reshuffle", "parameters"), **settings)
    pd.testing.assert_frame_equal(other["walk"].folds.iloc[:2], folds.iloc[:2])
    assert not other["walk"].folds.equals(folds)


# ---------------------------------------------------------------- crypto templates

CRYPTO = [name for name, info in INFO.items() if info["engine"] == "vectorbt"]


def quiet(function, *arguments):
    with contextlib.redirect_stdout(None):
        return function(*arguments)


def crypto_module(name, **settings):
    module = load(name, **settings)
    module.api = lambda **_: fake_client()
    return module


def same_past(signals, bars):
    """Cutting the future off at several places must leave every earlier signal as it was."""
    whole = signals(bars)
    for part in (0.55, 0.7, 0.83, 0.97):
        cut = int(len(bars) * part)
        if not signals(bars.iloc[:cut]).equals(whole.iloc[:cut]):
            return False
    return True


def test_the_lookahead_check_finds_lookahead():
    bars = crypto_bars("BTCUSDFUT", "D")
    assert same_past(lambda b: b["close"] > b["close"].shift(1), bars)
    assert not same_past(lambda b: b["close"].shift(-1) > b["close"], bars)
    assert not same_past(lambda b: b["close"] > b["close"].mean(), bars)


@pytest.mark.parametrize("name", CRYPTO)
def test_crypto_signals_do_not_look_ahead(name):
    module = crypto_module(name)
    bars = quiet(module.load_bars)
    assert str(bars.index.tz) == "UTC"
    signals = module.signals(bars)
    assert signals.to_numpy().any()
    assert same_past(module.signals, bars)


def test_crypto_perpetual(capsys):
    module = crypto_module("crypto-trend-perpetual")
    results = module.main()
    shown = capsys.readouterr().out
    assert "Funding paid" in shown and "Replace these example values" in shown
    bars = quiet(module.load_bars)
    side = module.signals(bars)
    for portfolio in results.values():
        trades = portfolio.trades.closed.records_readable
        assert len(trades) > 0 and set(trades["Direction"]) == {"Long", "Short"}
        orders = portfolio.orders.records_readable
        opens, before = bars["open"].loc[orders["Timestamp"]].to_numpy(), side.shift(1).loc[orders["Timestamp"]]
        # Every order fills at the open of the bar after its signal, worsened by the slippage.
        worse = np.where(orders["Side"] == "Buy", 1, -1) * module.SLIPPAGE_PCT / 100
        np.testing.assert_allclose(orders["Price"], opens * (1 + worse))
        assert (np.where(orders["Side"] == "Buy", 1, -1) == before.to_numpy()).all()
        # Sizes are whole steps, and each order pays the fee.
        steps = orders["Size"] / module.QTY_STEP
        np.testing.assert_allclose(steps, steps.round(), atol=1e-6)
        np.testing.assert_allclose(orders["Fees"], orders["Size"] * orders["Price"] * module.FEE_PCT / 100)


@pytest.mark.parametrize("interval, hours", [("1h", 8), ("4h", 8), ("D", 8), ("1h", 1)])
def test_crypto_funding_is_due_at_the_right_hours(interval, hours):
    """Counts the funding one hour at a time and compares it with the template's sum."""
    module = crypto_module("crypto-trend-perpetual", INTERVAL=interval, FUNDING_HOURS=hours, START="2026-01-01",
                           BAR=pd.Timedelta("1D" if interval == "D" else interval))
    bars = quiet(module.load_bars)
    portfolio, funding = module.backtest(bars, module.signals(bars))
    held, expected = portfolio.assets(), 0.0
    for opened in bars.index:
        for hour in range(1, int(module.BAR / pd.Timedelta("1h")) + 1):
            if (opened + pd.Timedelta(hours=hour)).hour % hours == 0:
                expected += held[opened] * bars["close"][opened] * module.FUNDING_PCT / 100
    assert expected != 0
    assert funding.sum() == pytest.approx(expected)


def test_crypto_donchian(capsys):
    module = crypto_module("crypto-donchian-breakout")
    results = module.main()
    assert "Entry in India" in capsys.readouterr().out
    bars = quiet(module.load_bars)
    entry = module.signals(bars)["entry"]
    for portfolio in results.values():
        trades = portfolio.trades.closed.records_readable
        assert len(trades) > 0
        assert (trades["Size"] % 1 != 0).any()  # fractions of a coin
        starts = pd.DatetimeIndex(trades["Entry Timestamp"])
        assert entry.loc[starts - module.BAR].all()
        np.testing.assert_allclose(trades["Avg Entry Price"], bars["open"].loc[starts] * (1 + module.SLIPPAGE_PCT / 100))


def test_crypto_sweep(capsys):
    results = crypto_module("crypto-parameter-sweep").main()
    assert "Rank correlation" in capsys.readouterr().out
    assert len(results["first"]) == 25 and (results["second"]["trades"] > 0).all()
    # The score of the older period must not change when the newer bars are gone.
    module = crypto_module("crypto-parameter-sweep")
    bars = quiet(module.load_bars)
    old = bars[bars.index < module.SPLIT]
    pd.testing.assert_frame_equal(module.score(old, module.signals(old)), results["first"])


def test_crypto_walk_forward(capsys):
    results = crypto_module("crypto-walk-forward").main()
    assert "Out-of-sample" in capsys.readouterr().out
    rounds = results["rounds"]
    assert len(rounds) >= 8 and rounds["trades"].sum() >= 30
    # With the last year of bars gone, the earlier rounds pick and earn the same.
    earlier = quiet(crypto_module("crypto-walk-forward", END="2025-11-30").main)["rounds"]
    assert 0 < len(earlier) < len(rounds)
    pd.testing.assert_frame_equal(earlier, rounds.iloc[:len(earlier)])


@pytest.mark.parametrize("name", CRYPTO)
def test_crypto_with_ccxt(name, monkeypatch):
    """The other data source: pages of 1000 bars, in milliseconds, with the newest bar still open."""
    asked = []

    class Exchange:
        def __init__(self, settings):
            assert settings == {"enableRateLimit": True}

        def parse8601(self, text):
            return pd.Timestamp(text).value // 10**6

        def fetch_ohlcv(self, symbol, timeframe, since, limit):
            asked.append((symbol, timeframe))
            table = crypto_bars("BTCUSDFUT", timeframe)
            times = (table.index - pd.Timestamp(0, tz="UTC")) // pd.Timedelta("1ms")
            part = table[["open", "high", "low", "close", "volume"]][times >= since].iloc[:limit]
            return [[int(t), *row] for t, row in zip(times[times >= since][:limit], part.to_numpy().tolist())]

    monkeypatch.setitem(sys.modules, "ccxt", types.SimpleNamespace(binance=Exchange))
    module = load(name, SOURCE="ccxt")
    module.api = _refuse
    bars = quiet(module.load_bars)
    assert len(asked) > 1 and asked[0] == (module.CCXT_SYMBOL, "1d" if module.INTERVAL == "D" else module.INTERVAL)
    assert f"{bars.index[0]:%Y-%m-%d}" == module.START and f"{bars.index[-1]:%Y-%m-%d}" == module.END
    assert bars.index.is_unique and module.signals(bars).to_numpy().any()


def test_ccxt_knows_the_names_of_the_templates():
    import ccxt

    for name in CRYPTO:
        module = load(name)
        exchange = getattr(ccxt, module.CCXT_EXCHANGE)()
        assert exchange.has["fetchOHLCV"] and ("1d" if module.INTERVAL == "D" else module.INTERVAL) in exchange.timeframes


# ---------------------------------------------------------------- scripts for both markets

@pytest.mark.parametrize("market, moment, newest", [
    ("india", "2026-10-15 11:00", "2026-10-14"),   # the session is still running
    ("india", "2026-10-15 15:30", "2026-10-15"),   # it has just ended
    ("crypto", "2026-10-15 05:00", "2026-10-13"),  # 23:30 UTC: the day of the 14th is still open
    ("crypto", "2026-10-15 06:00", "2026-10-14"),
])
def test_scanner(market, moment, newest, capsys):
    clock = lambda: pd.Timestamp(moment, tz=IST)
    module = load("signal-scanner", MARKET=market, now=lambda: clock().tz_convert("UTC"))
    client = fake_client(clock=clock)
    module.connect = lambda: client
    table = module.main()
    assert len(table) == len(module.WATCHLIST[market])
    assert set(table["bar"].str[:10]) == {newest}
    assert table["signals before"].sum() > 0
    assert f"{table['signal'].sum()} of {len(table)} symbols" in capsys.readouterr().out
    symbol, exchange = module.WATCHLIST[market][0]
    assert same_past(module.signals, module.closed_bars(client, symbol, exchange))


@pytest.mark.parametrize("exchange, closes", [("NSE", "15:30"), ("NFO", "15:45"), ("CDS", "17:00"), ("MCX", "23:55")])
def test_scanner_waits_for_the_close_of_each_exchange(exchange, closes):
    """A bar of MCX is still moving at 16:00, when NSE has closed."""
    for minutes, newest in ((-1, "2026-10-14"), (0, "2026-10-15")):
        moment = pd.Timestamp(f"2026-10-15 {closes}", tz=IST) + pd.Timedelta(minutes=minutes)
        module = load("signal-scanner", now=lambda: moment.tz_convert("UTC"))
        client = fake_client()
        client.history = lambda **k: india_daily("NIFTY").loc["2026-09-01":"2026-10-15"].tz_localize(None)
        assert f"{module.closed_bars(client, 'X', exchange).index[-1]:%Y-%m-%d}" == newest


def test_scanner_survives_a_symbol_without_data(capsys):
    module = load("signal-scanner", now=lambda: pd.Timestamp("2026-10-15 12:00", tz="UTC"))
    client = fake_client()
    history = client.history
    client.history = lambda **k: {"status": "error", "message": "unknown symbol"} if k["symbol"] == "ITC" else history(**k)
    module.connect = lambda: client
    assert len(module.main()) == len(module.WATCHLIST["india"]) - 1
    assert "ITC: skipped, unknown symbol" in capsys.readouterr().out


@pytest.mark.parametrize("settings", [
    {}, {"INTERVAL": "D", "DAYS": 200}, {"SYMBOL": "BTCUSDFUT", "EXCHANGE": "CRYPTO", "INTERVAL": "1h"},
], ids=["india", "india-daily", "crypto"])
def test_dashboard(settings, capsys):
    clock = lambda: pd.Timestamp("2026-10-15 11:07", tz=IST)
    module = load("indicator-dashboard", now=clock, **settings)
    client = fake_client(clock=clock)
    module.connect = lambda: client
    page = module.main()
    assert "Supertrend" in capsys.readouterr().out
    html = Path(module.FILE).read_text()
    assert "Plotly.newPlot" in html and len(page.data) == 6
    bars = module.load_bars(client)
    length = pd.Timedelta("1D" if module.INTERVAL == "D" else module.INTERVAL)
    end = bars.index[-1] + length
    assert (end if end.tz else end.tz_localize("UTC")) <= clock()
    assert module.indicators(bars).iloc[-1].notna().all()
    assert same_past(module.indicators, bars)


@pytest.mark.parametrize("settings, first, hours", [
    ({}, "2026-10-12 09:15", 102.5), ({"SYMBOL": "BTCUSDFUT", "EXCHANGE": "CRYPTO"}, "2026-10-10 00:00", 24),
], ids=["india", "crypto"])
def test_alert_sends_one_message_for_each_new_signal(settings, first, hours, capsys):
    moment = [pd.Timestamp(first, tz=IST)]
    module = load("telegram-alert", LEVEL=50, now=lambda: moment[0], **settings)
    client = fake_client(clock=lambda: moment[0])
    last_seen = module.check(client, None)
    client.client.messages.clear()
    start = moment[0]
    while moment[0] < start + pd.Timedelta(hours=hours):  # a look every five minutes: three for each bar
        moment[0] += pd.Timedelta(minutes=5)
        last_seen = module.check(client, last_seen)
    bars = module.closed_bars(client)
    found = module.signals(bars)[bars.index + pd.Timedelta("15m") > start]
    assert found.sum() >= 2
    expected = [f"{t:%d %b %H:%M} IST" for t in found[found].index]
    assert [re.search(r"bar of (.*?),", m)[1] for m in client.client.messages] == expected
    assert client.client.refused == []
    assert same_past(module.signals, bars)


def test_alert_loop_stops_cleanly(monkeypatch, capsys):
    module = load("telegram-alert", now=lambda: pd.Timestamp("2026-10-13 12:00", tz=IST))
    module.connect = fake_client
    pauses = []

    def pause(seconds):
        pauses.append(seconds)
        if len(pauses) == 3:
            raise KeyboardInterrupt

    monkeypatch.setattr(module.time, "sleep", pause)
    module.main()
    assert pauses == [module.CHECK_SECONDS] * 3 and "Stopped." in capsys.readouterr().out


@pytest.mark.parametrize("source", ["openalgo", "vectorbt"])
def test_monte_carlo(source, capsys):
    if source == "openalgo":
        table = run("india-ema-crossover")["In-sample"].trade_list()
        total = table["net_pnl"].sum()
    else:
        portfolio = crypto_module("crypto-trend-perpetual").main()["In-sample"]
        table = portfolio.trades.closed.records_readable
        total = table["PnL"].sum()
    table.to_csv("trades.csv")
    module = load("monte-carlo-cost-stress")
    result = module.main()
    shown = capsys.readouterr().out
    assert f"{len(table)} closed trades, net result {total:,.2f}" in shown
    assert result["stress"]["net result"].iloc[0] == pytest.approx(total)
    assert result["stress"]["net result"].is_monotonic_decreasing
    assert (result["falls"] <= 0).all() and len(result["totals"]) == module.RUNS
    assert ("funding of a perpetual is not" in shown) == (source == "vectorbt")
    # The same seed gives the same answer.
    np.testing.assert_array_equal(module.main()["totals"], result["totals"])


def test_monte_carlo_with_known_numbers(capsys):
    pd.DataFrame({"net_pnl": [100, -50, -30, 200], "quantity": [10, 10, -10, 10],
                  "entry_price": [100, 110, 105, 100], "exit_price": [110, 105, 108, 120]}).to_csv("trades.csv")
    module = load("monte-carlo-cost-stress", CAPITAL=1000)
    # 1000, 1100, 1050, 1020, 1220: the deepest fall is 80 of 1100.
    assert module.deepest_fall(np.array([[100, -50, -30, 200]]))[0] == pytest.approx(-80 / 1100 * 100)
    stress = module.main()["stress"].set_index("extra cost %")["net result"]
    assert stress[0.1] == pytest.approx(220 - 8580 * 0.1 / 100)
    assert "Fewer than 30 trades" in capsys.readouterr().out
