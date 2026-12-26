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
    a wild price, to show that a template leaves it out.
    """

    def __init__(self, until=None, future=None, clock=None):
        self.until, self.future, self.clock = until, future, clock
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
        table = bars_for(symbol, exchange, interval, first, last)
        if self.future is not None:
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
    """The template as a module, with its settings changed where a test needs a quicker run."""
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), FOLDER / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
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
                              "size", "pct", "points", "errors", "costs"}
    imported = {(n.module or "").split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
    imported |= {a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    assert imported <= {"os", "time", "warnings", "numpy", "pandas", "vectorbt", "openalgo", "ccxt", "plotly"}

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
    shutil.rmtree(os.environ["OPENALGO_BT_CACHE"], ignore_errors=True)
    with pytest.raises(SystemExit) as stop, contextlib.redirect_stdout(io.StringIO()):
        runpy.run_path(str(FOLDER / f"{name}.py"), run_name="__main__")
    lines = str(stop.value).strip().split("\n")
    assert len(lines) == 2 and lines[0].startswith("Stopped: ")
    assert load(name).EXCHANGE in lines[0], "it names the symbol"
    assert "Historify" in lines[1]


@pytest.mark.parametrize("name", ["india-opening-range-breakout", "india-vwap-intraday"])
def test_intraday_times(name):
    results, module = run(name, PERIODS=SHORT), load(name)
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
