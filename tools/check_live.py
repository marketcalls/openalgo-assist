"""Tests a running OpenAlgo Assist server from outside: answers, limits, attacks, speed. Python 3.10+, nothing to install.

    python3 tools/check_live.py                                   the public server
    python3 tools/check_live.py http://127.0.0.1:8788             a server on this computer
    python3 tools/check_live.py --burst                           also test the limit for too many requests (300 in ten
                                                                  seconds, counted roughly by Cloudflare)
"""
from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
BASE = (ARGS[0] if ARGS else "https://mcp.openalgo.in").rstrip("/")
HEADERS = {"content-type": "application/json", "accept": "application/json, text/event-stream", "user-agent": "openalgo-assist-check"}
bad: list[str] = []
slow: list[tuple[float, str]] = []


def http(path: str, body: bytes | None = None, headers: dict | None = None, method: str | None = None) -> tuple[int, dict, str]:
    request = urllib.request.Request(BASE + path, body, headers if headers is not None else HEADERS, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read().decode()


def rpc(method: str, params: dict | None = None) -> dict:
    status, headers, text = http("/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}).encode())
    if headers.get("content-type", "").startswith("text/event-stream"):
        text = next(line[5:] for line in text.splitlines() if line.startswith("data:"))
    try:
        return json.loads(text)
    except ValueError:
        return {"error": {"message": f"HTTP {status}: {text[:120]}"}}


def tool(name: str, /, **arguments) -> str:
    """The answer of a tool as text."""
    started = time.time()
    reply = rpc("tools/call", {"name": name, "arguments": arguments})
    slow.append((time.time() - started, name))
    result = reply.get("result")
    return "ERROR " + json.dumps(reply)[:300] if not result or result.get("isError") else result["content"][0]["text"]


def expect(what: str, ok: bool, seen: object = "") -> None:
    print(("ok    " if ok else "FAIL  ") + what + ("" if ok else f"\n        {str(seen)[:400]}"))
    if not ok:
        bad.append(what)


def says(what: str, text: str, *words: str, never: tuple[str, ...] = ()) -> None:
    missing = [w for w in words if w.lower() not in text.lower()]
    wrong = [w for w in never if w.lower() in text.lower()]
    expect(what, not text.startswith("ERROR") and not missing and not wrong, f"missing {missing}, unwanted {wrong}: {text[:300]}")


def first(query: str) -> str:
    return json.loads(tool("search", query=query))["results"][0]["id"]


print(f"--- {BASE}: the server")
status, _, text = http("/health"); expect("health answers ok", (status, text) == (200, "ok"), (status, text))
status, _, text = http("/"); expect("the front page names OpenAlgo Assist", status == 200 and "OpenAlgo Assist" in text, text)
for path in ("/corpus/index.json", "/quant/guide.json", "/data/templates/index.json", "/.env", "/wrangler.jsonc"):
    status, _, _ = http(path); expect(f"{path} is not public", status == 404, status)
info = rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "check", "version": "1"}}).get("result", {})
expect("introduces itself as openalgo-assist", info.get("serverInfo", {}).get("name") == "openalgo-assist", info)
tools = {t["name"]: t for t in rpc("tools/list").get("result", {}).get("tools", [])}
expect("has 17 tools", len(tools) == 17, sorted(tools))
expect("every tool is marked as read-only", all(t["annotations"] == {**t["annotations"], "readOnlyHint": True, "destructiveHint": False} for t in tools.values()))
expect("has the quant prompt", [p["name"] for p in rpc("prompts/list").get("result", {}).get("prompts", [])] == ["quant"])

print("--- answers")
says("quant guide", tool("get_quant_guide", goal="strategy"), "One question per message", "What do you want to test it on")
says("install: the one-line command", tool("fetch", id=first("how to install openalgo")), "irm https://openalgo.in/install.ps1 | iex", "curl -fsSL https://openalgo.in/install.sh | bash")
says("set up step by step", tool("fetch", id=first("set up openalgo step by step")), "openalgo.in/install")
says("broker keys go into the browser", tool("fetch", id=first("how to set up the .env file for my broker")), "without a restart")
says("NIFTY option symbol", tool("build_symbol", market="india", kind="option", base="NIFTY", expiry="2027-06-29", strike=26000, right="CE"), "NIFTY29JUN2726000CE", "NFO")
says("Bitcoin option symbol", tool("build_symbol", market="crypto", kind="option", base="BTC", expiry="2027-03-26", strike=100000, right="CE"), "BTC26MAR27100000CE", "CRYPTO")
says("explains a crypto future", tool("explain_symbol", symbol="BTCUSDFUT", exchange="CRYPTO"), "BTC")
says("Indian and crypto rules differ", tool("get_market_rules", market="crypto", topic="backtesting"), "VectorBT")
says("template for India", tool("get_strategy_templates", id="india-ema-crossover"), "bt.backtest", never=("placeorder",))
says("no Indian engine for crypto", tool("get_strategy_templates", market="crypto", engine="openalgo"), "does not support crypto")
says("OpenScript compiles", tool("check_openscript", source='//@version=1\nstudy("x")\nplot(close)'), '"ok"')
says("Flow node", tool("get_flow_nodes", node="telegramAlert"), "message")
says("Flow recipe", tool("get_flow_nodes", recipe="option-straddle"), "Run Now", "optionChain", never=("placeOrder",))
says("Flow order node is explained as the user's own step", tool("get_flow_nodes", node="placeOrder"), "sandbox")
says("CLI command", tool("get_cli_command", command="data history"), "openalgo data history")
says("CLI: how to remove it", tool("get_cli_command", command="uninstall"), "remove")
says("brokers", tool("get_supported_brokers", market="crypto"), "coindcx", "delta")
says("API", tool("get_api_reference", endpoint="option chain"), "optionchain")
for language, word in {"go": "go", "rust": "rust", "java": "java", "mql5": "mql5", "ninjatrader": "ninja", "dotnet": "net", "nodejs": "node"}.items():
    says(f"SDK {language}", tool("get_sdk_reference", language=language), word)
says("indicator", tool("get_indicator", name="supertrend", language="python"), "supertrend")
says("examples", tool("get_code_examples", topic="websocket ltp"), "subscribe")
says("release notes", tool("get_release_notes"), "version")

print("--- attacks and mistakes")
status, _, _ = http("/mcp", b"x" * 500_000); expect("refuses 500 KB", status == 413, status)
status, _, _ = http("/mcp", b"{not json"); expect("refuses text that is not JSON", status == 400, status)
status, _, _ = http("/mcp", json.dumps([{"jsonrpc": "2.0", "id": i, "method": "ping"} for i in range(11)]).encode()); expect("refuses 11 messages at once", status == 400, status)
status, _, _ = http("/mcp", None, method="GET"); expect("GET /mcp is not allowed", status == 405, status)
key = "3f9a" * 16
says("a pasted key is not repeated", tool("search", query=f"my api key is {key} why 403"), never=(key,))
says("a pasted key in a script is not repeated", tool("check_openscript", source=f'study("x")\nk = "{key}"\nplot(clos)'), never=(key,))
reply = json.dumps(rpc("tools/call", {"name": "place_order", "arguments": {"symbol": "SBIN"}})); expect("there is no place_order", "not found" in reply.lower() or '"error"' in reply.lower(), reply)
for name, text in {"line breaks": "```" + "\n" * 50_000 + "x", "token parts": "eyJ-" * 60_000, "brackets": "{{" * 100_000, "digits": "1" * 250_000 + "x",
                   "edges": json.dumps({"nodes": [{"id": str(i), "type": "start"} for i in range(1000)], "edges": [{"source": f"a{i}", "target": f"b{i}"} for i in range(1000)]})}.items():
    started = time.time(); answer = tool("check_flow_workflow", workflow=text); took = time.time() - started
    expect(f"Flow checker, {len(text):,} characters of {name}: {took:.1f} s", took < 5 and "HTTP 5" not in answer, answer)
bomb = 'study("x")\nfn f0(x) => sma(x, 14)\n' + "".join(f"fn f{i}(x) => f{i-1}(x) + f{i-1}(x + 1)\n" for i in range(1, 31)) + 'plot(f30(close), "x")'
started = time.time(); answer = tool("check_openscript", source=bomb); took = time.time() - started
expect(f"OpenScript that doubles with every line: {took:.1f} s", took < 5 and not answer.startswith("ERROR"), answer)
expect("still alive afterwards", http("/health")[0] == 200)

if "--burst" in sys.argv:
    from concurrent.futures import ThreadPoolExecutor
    ping = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "ping"}).encode()
    until = time.time() + 20  # the counts of Cloudflare's machines need some seconds to meet

    def flood(_: int) -> list[int]:
        codes = []
        while time.time() < until:
            codes.append(http("/mcp", ping)[0])
        return codes
    with ThreadPoolExecutor(40) as pool:
        codes = [code for some in pool.map(flood, range(40)) for code in some]
    # Cloudflare counts per machine and only roughly, so refusals are likely and not certain. Errors are never fine.
    print(f"info  flood of {len(codes)} requests in 20 seconds: {codes.count(429)} refused")
    expect("a flood causes no errors", set(codes) <= {200, 429}, set(codes))

times = sorted(t for t, _ in slow)
print(f"--- {len(times)} tool calls: half of them within {1000 * times[len(times) // 2]:.0f} ms, slowest {max(slow)[1]} {1000 * times[-1]:.0f} ms")
print("ALL GOOD" if not bad else f"{len(bad)} FAILED: " + "; ".join(bad))
sys.exit(bool(bad))
