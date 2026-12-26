"""Checks the plugin package before it is packed.

    python3 -B tools/check_plugin.py

Limits marked OpenAI come from OpenAI's plugin and submission guidance, the others from docs/DESIGN.md.
Python 3.10 or later, standard library only, works on Windows, macOS and Linux. Changes nothing.
"""

from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
PLUGIN = ROOT / "plugin"
TOOLS = ROOT / "server" / "src" / "tools"

MB = 1024 * 1024
MAX_PACKAGE = 100 * MB  # OpenAI
MAX_FILES = 5_000  # OpenAI
MAX_ICON = 5 * MB  # OpenAI
MAX_ICON_SIDE = 4_096  # OpenAI
MAX_SKILL_FILE = MB  # OpenAI
MAX_SKILL_LINES = 300
MAX_SKILL_DESCRIPTION = 500  # OpenAI allows 1,024; all skills are always loaded, so shorter is better
MAX_FULL_SKILL_NAME = 64  # OpenAI, for "plugin:skill"
MAX_DESCRIPTION = 1_000  # OpenAI's pages name 1,024 and 4,000
MAX_PATH_PARTS = 5
MAX_PATH_LENGTH = 150

ENDINGS = {".json", ".md", ".png"}
PLAIN_NAMES = {"LICENSE", "NOTICE"}
IGNORED = {".DS_Store", "Thumbs.db", "desktop.ini"}

CATEGORIES = {
    "Business & Operations", "Communication", "Creativity", "Data & Analytics", "Developer Tools",
    "Education & Research", "Entertainment", "Finance", "Healthcare", "Other", "Productivity",
    "Scientific Research", "Security", "Travel",
}
MANIFEST_KEYS = {
    "$schema", "name", "version", "description", "author", "homepage", "repository", "license", "keywords", "extensions",
}

SECRETS = {
    "a private key": r"-----BEGIN [A-Z ]*PRIVATE KEY",
    "a key of 64 hex digits, the form of an OpenAlgo API key": r"(?<![0-9A-Fa-f])[0-9A-Fa-f]{64}(?![0-9A-Fa-f])",
    "an access token": r"\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|xox[abpr]-[\w-]{10,})",
    "a signed token": r"\beyJ[\w-]{15,}\.eyJ[\w-]{15,}",
    "a Telegram bot token": r"\b\d{8,10}:[A-Za-z0-9_-]{35}\b",
}
KEY_IN_CODE = re.compile(r"(?:api_?key|api_?secret|password|token)[\"']?\s*[:=]\s*[\"']([^\"'\s]{12,})[\"']", re.I)
PLACEHOLDER = re.compile(r"your|here|example|placeholder|openalgo_api_key|<|\{|\*\*\*|xxx", re.I)
EMAIL = re.compile(r"(?<![\w/.+-])(?!git@)[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b")
EMOJI = re.compile("[\u2600-\u27bf\u2b00-\u2bff\ufe0f\u20e3\U0001f000-\U0001faff]")
# A text may quote the banned words to say that they are not used.
BANNED = {"paper trading": re.compile(r"(?<![\"'`])\bpaper[- ]?trad(?:e|es|ing)\b", re.I)}

# Code that sends an order. Only code blocks are searched: a sentence may explain an order endpoint.
ORDER_CODE = {
    "calls an order function": re.compile(
        r"\b(?:oa_)?(?:(?:place|modify|cancel)_?(?:smart_?|gtt_?|all_?|limit_?|market_?)*orders?|(?:basket|split|options|options_?multi)_?order"
        r"|close_?(?:all_?)?positions?)(?:Async)?\s*\(", re.I),
    "starts a live or sandbox session": re.compile(r"\bbt\.live\b|\bimport\s+live\b"),
    "names an order endpoint": re.compile(
        r"/api/v1/(?:place|modify|cancel|basket|split|options)\w*order|/api/v1/closeposition|/api/v1/strategy/start", re.I),
    "is an order command": re.compile(
        r"\bopenalgo(?:\.exe)?\s+(?:order\s+(?!list|status|book)\w|gtt\s+(?:place|modify|cancel)|position\s+close)"),
    "uses a helper that places orders": re.compile(r"\b(?:place|cancel|modify|submit|send|exit|close)_?with_?retry\s*\(", re.I),
    "sends signals to a strategy webhook": re.compile(
        r"(?i)\b(?:strategy|strat)\s*(?:\.|\$|->)\s*(?:start|stop|send|signal)(?:Async)?\s*\(|(?:\.|\$|->)\s*(?:long|short)_?(?:entry|exit)(?:Async)?\s*\("
        r"|[\"']action[\"']\s*:\s*[\"'](?:start|stop|(?:long|short)_(?:entry|exit)|close_(?:all|leg))[\"']"),
    "holds a Flow order node": re.compile(
        r"[\"']type[\"']\s*:\s*[\"'](?:(?:place|smart|options|optionsMulti|basket|split|modify|cancel)Order|cancelAllOrders|closePositions)[\"']"),
    "is the body of an order": re.compile(r"(?s)(?=.*[\"']action[\"']\s*:)(?=.*[\"'](?:pricetype|price_type|product)[\"']\s*:)"),
}
CRYPTO_BACKTEST = re.compile(r"(?s)(?=.*\bbt\.(?:backtest|optimize|walk_forward|robustness)\()(?=.*[\"']CRYPTO[\"'])")

# Names that look like a tool of this server but are not: functions of the Python SDK, and the tools of the MCP server
# that is part of OpenAlgo itself. Only one skill talks about that other server.
SDK_FUNCTIONS = {"get_depth", "get_ltp", "get_orders", "get_quotes"}
# Not "openalgo": the documentation gives that name to the MCP server that is part of OpenAlgo and can trade.
SERVER_NAME = "openalgo-assist"
OTHER_SERVER_SKILL = "openalgo-agent-setup"
OTHER_SERVER_TOOLS = {
    "check_holiday", "get_available_intervals", "get_expiry_dates", "get_funds", "get_historical_data", "get_holdings",
    "get_holidays", "get_index_symbols", "get_instruments", "get_market_depth", "get_momentum_snapshot",
    "get_multi_quotes", "get_open_position", "get_openalgo_version", "get_option_chain", "get_option_greeks",
    "get_option_symbol", "get_order_book", "get_order_status", "get_position_book", "get_quote",
    "get_support_resistance", "get_symbol_info", "get_synthetic_future", "get_timings", "get_trade_book",
    "get_trend_snapshot", "get_volatility_snapshot",
}

BLOCK = re.compile(r"^[ \t]*(`{3,}|~{3,})[^\n]*\n(.*?)^[ \t]*\1", re.S | re.M)

errors: list[str] = []
open_points: list[str] = []


def error(place: object, text: str) -> None:
    errors.append(f"{place}: {text}")


def without_blocks(text: str) -> str:
    return BLOCK.sub("", text)


def package_files() -> list[Path]:
    """Every file that belongs into the package, sorted by its name in the package."""
    files = [p for p in PLUGIN.rglob("*") if (p.is_file() or p.is_symlink()) and p.name not in IGNORED]
    return sorted(files, key=name_in_package)


def name_in_package(path: Path) -> str:
    return path.relative_to(PLUGIN).as_posix()


def read_text(path: Path, place: str) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as problem:
        error(place, f"cannot be read as UTF-8 text ({problem})")
        return ""


def read_json(path: Path) -> dict:
    place = name_in_package(path)
    try:
        value = json.loads(read_text(path, place) or "{}")
    except json.JSONDecodeError as problem:
        error(place, f"is not valid JSON ({problem})")
        return {}
    if isinstance(value, dict):
        return value
    error(place, "must hold a JSON object")
    return {}


def check_files(files: list[Path]) -> None:
    if len(files) > MAX_FILES:
        error("plugin", f"{len(files)} files, at most {MAX_FILES}")
    size = sum(p.stat().st_size for p in files if not p.is_symlink())
    if size > MAX_PACKAGE:
        error("plugin", f"{size} bytes, at most {MAX_PACKAGE}")
    seen: dict[str, str] = {}
    for path in files:
        name = name_in_package(path)
        if path.is_symlink():
            error(name, "is a link; the package needs the file itself")
        if any(part.startswith(".") for part in name.split("/")):
            error(name, "is a hidden file")
        elif not re.fullmatch(r"[A-Za-z0-9._/-]+", name):
            error(name, "the name may only have letters, digits, dot, hyphen and underscore")
        if path.suffix not in ENDINGS and name not in PLAIN_NAMES:
            error(name, f"file type not expected; known are {', '.join(sorted(ENDINGS))}")
        if name.count("/") + 1 > MAX_PATH_PARTS or len(name) > MAX_PATH_LENGTH:
            error(name, "the path is too deep or too long")
        if name.lower() in seen:
            error(name, f"is the same name as {seen[name.lower()]} on Windows")
        seen[name.lower()] = name


def text_field(place: str, owner: dict, key: str, most: int, required: bool = True) -> str:
    value = owner.get(key)
    if value is None and not required:
        return ""
    if not isinstance(value, str) or not value.strip():
        error(place, f"{key} is missing or empty")
        return ""
    if len(value) > most:
        error(place, f"{key} has {len(value)} characters, at most {most}")
    return value


def check_url(place: str, key: str, url: object) -> None:
    parts = urlsplit(url) if isinstance(url, str) else None
    if not parts or parts.scheme != "https" or not parts.hostname or parts.username or len(str(url)) > 1024:
        error(place, f"{key} must be an https address of at most 1,024 characters without a login: {url!r}")


def contrast_on_white(colour: str) -> float:
    parts = [int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    red, green, blue = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts)
    return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05)


def check_icon(place: str, key: str, value: object, least: int) -> None:
    path = inside(value)
    if path is None or not path.is_file():
        error(place, f"{key} names a file that is not in the package: {value!r}")
        return
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        error(place, f"{key} is not a PNG file: {value}")
        return
    width, height = struct.unpack(">II", data[16:24])
    if width != height or not least <= width <= MAX_ICON_SIDE:
        error(place, f"{key} is {width} x {height}; it must be square, {least} to {MAX_ICON_SIDE} pixels")
    if len(data) > MAX_ICON:
        error(place, f"{key} has {len(data)} bytes, at most {MAX_ICON}")


def inside(value: object) -> Path | None:
    """The file that a manifest names with "./...", when it stays inside the package."""
    if not isinstance(value, str) or not value.startswith("./"):
        return None
    path = (PLUGIN / value[2:]).resolve()
    return path if path.is_relative_to(PLUGIN.resolve()) else None


def check_manifest() -> str:
    place = "plugin.json"
    manifest = read_json(PLUGIN / place)
    if manifest.get("$schema") != "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json":
        error(place, "$schema is missing or wrong")
    for key in sorted(set(manifest) - MANIFEST_KEYS):
        error(place, f"{key} is not allowed at the top level")
    name = text_field(place, manifest, "name", 64)
    if not re.fullmatch(r"(?!.*(--|\.\.))[a-z0-9]([a-z0-9.-]*[a-z0-9])?", name):
        error(place, f"name {name!r} is not allowed")
    version = text_field(place, manifest, "version", 40)
    if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?", version):
        error(place, f"version {version!r} is not of the form 1.2.3")
    text_field(place, manifest, "description", MAX_DESCRIPTION)
    author = manifest.get("author")
    if not isinstance(author, dict) or not author.get("name") or set(author) - {"name", "url"}:
        error(place, "author needs a name and may have a url, nothing else")
    if not isinstance(manifest.get("keywords", []), list) or not all(isinstance(k, str) for k in manifest.get("keywords", [])):
        error(place, "keywords must be a list of texts")
    for key in ("homepage", "repository"):
        if key in manifest:
            check_url(place, key, manifest[key])
    for file, pattern in {
        "server/package.json": r'"version": "([^"]+)"',
        "server/src/mcp.ts": r'VERSION = "([^"]+)"',
    }.items():
        found = re.search(pattern, read_text(ROOT / file, file))
        if not found or found[1] != version:
            error(place, f"version {version} differs from {file} ({found[1] if found else 'none found'})")

    openai = manifest.get("extensions", {}).get("com.openai", {})
    if openai.get("apps") is not None or (PLUGIN / ".app.json").exists():
        error(place, "a package for the public directory must not declare apps")
    first = inside(openai.get("onboardingSkill"))
    if first is None or not first.is_file():
        error(place, f"onboardingSkill names a file that is not in the package: {openai.get('onboardingSkill')!r}")
    check_interface(place, openai.get("interface", {}))
    check_review(place, openai.get("review", {}))
    text_field(place, openai.get("publication", {}), "release_notes", 4_000)
    return name


def check_interface(place: str, interface: dict) -> None:
    for key, most in {"displayName": 30, "shortDescription": 30, "longDescription": 4_000, "developerName": 80}.items():
        text_field(place, interface, key, most)
    if interface.get("category") not in CATEGORIES:
        error(place, f"category {interface.get('category')!r} is not one of OpenAI's titles")
    capabilities = interface.get("capabilities", [])
    if not isinstance(capabilities, list) or not all(isinstance(c, str) and c.strip() for c in capabilities):
        error(place, "capabilities must be a list of texts")

    prompts = interface.get("defaultPrompt")
    if not isinstance(prompts, list) or not 1 <= len(prompts) <= 3:
        error(place, "defaultPrompt must be a list of one to three prompts")
        prompts = []
    if len({" ".join(str(p).split()) for p in prompts}) != len(prompts):
        error(place, "defaultPrompt has the same prompt twice")
    for prompt in prompts:
        if not isinstance(prompt, str) or not prompt.strip() or "\n" in prompt or len(prompt) > 128 or "@" in prompt:
            error(place, f"a starter prompt is one line of at most 128 characters without @: {prompt!r}")

    for key in ("websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"):
        if key in interface:
            check_url(place, key, interface[key])
        else:
            open_points.append(f"{key} is missing in plugin.json; OpenAI asks for it")

    for key, least in {"logo": 256, "logoDark": 256, "composerIcon": 48, "composerIconDark": 48}.items():
        if key in interface or not key.endswith("Dark"):
            check_icon(place, key, interface.get(key), least)
    for key in ("brandColor", "brandColorDark"):
        if key in interface and not re.fullmatch(r"#[0-9A-Fa-f]{6}", str(interface[key])):
            error(place, f"{key} must have the form #RRGGBB")
        elif key == "brandColor" and key in interface and contrast_on_white(interface[key]) < 2:
            error(place, f"brandColor {interface[key]} is too light on white")


def check_review(place: str, review: dict) -> None:
    prompts = review.get("prompts", [])
    if len(prompts) > 20 or not all(isinstance(p, str) and p.strip() and len(p) <= 4_000 for p in prompts):
        error(place, "review.prompts may have 20 texts of at most 4,000 characters")
    cases = review.get("test_cases", {})
    for kind, count, keys in (
        ("positive", 5, ("description", "prompt", "tools_triggered", "expected_behavior")),
        ("negative", 3, ("description", "prompt")),
    ):
        found = cases.get(kind, [])
        if len(found) != count:
            error(place, f"review.test_cases.{kind} has {len(found)} cases, it needs {count}")
        for number, case in enumerate(found, 1):
            for key in keys:
                text_field(f"{place}, {kind} case {number}", case, key, 4_000)
            named = set(re.findall(r"\b(?:get|check|build|explain)_[a-z_]+\b", json.dumps(case)))
            for tool in sorted(named - tool_names()):
                error(f"{place}, {kind} case {number}", f"names the tool {tool}, which the server does not have")
    if "demo_recording_url" in review:
        check_url(place, "review.demo_recording_url", review["demo_recording_url"])
    else:
        open_points.append("review.demo_recording_url is missing in plugin.json; OpenAI asks for a recorded demo")


def tool_names() -> set[str]:
    """The names under which the server registers its tools."""
    text = "\n".join(p.read_text(encoding="utf-8") for p in sorted(TOOLS.glob("*.ts")))
    return set(re.findall(r"registerTool\(\s*[\"'`]([\w-]+)[\"'`]", text))


def check_mcp() -> str:
    place = "mcp.json"
    config = read_json(PLUGIN / place)
    if config.get("$schema") != "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json" or set(config) != {"$schema", "mcpServers"}:
        error(place, "needs exactly $schema and mcpServers")
    servers = config.get("mcpServers", {})
    if list(servers) != [SERVER_NAME]:
        error(place, f"must name one server, {SERVER_NAME}")
        return ""
    server = servers[SERVER_NAME]
    # The published schema does not know "extensions" here, but OpenAI's guidance and its published plugins use it.
    if set(server) != {"type", "url", "extensions"} or server["type"] != "streamable-http":
        error(place, "the server needs type streamable-http, url and extensions, nothing else")
    if server.get("extensions") != {"com.openai": {"auth": {"type": "none"}}}:
        error(place, "the server needs no login, so auth must be none")
    check_url(place, "url", server.get("url"))
    if not str(server.get("url")).endswith("/mcp"):
        error(place, "the address must end in /mcp")
    return str(server.get("url"))


def front_matter(place: str, text: str) -> dict[str, str]:
    """The two fields a skill may have. Stricter than YAML, so that every reader understands the same."""
    found = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not found:
        error(place, "must start with a block between two lines of ---")
        return {}
    fields: dict[str, str] = {}
    for line in found[1].split("\n"):
        key, colon, value = line.partition(":")
        value = value.strip()
        if not colon or not re.fullmatch(r"[a-z-]+", key) or not value or value[0] in "|>[{&*!%@`":
            error(place, f"each line of the front matter must be key: text, not {line[:60]!r}")
        elif value[0] in "\"'":
            if len(value) < 2 or value[-1] != value[0]:
                error(place, f"{key} has an open quotation mark")
            elif value[0] == '"':
                try:
                    value = json.loads(value)
                except json.JSONDecodeError:
                    error(place, f"{key} has a quotation mark or a backslash inside that needs a backslash")
            else:
                value = value[1:-1].replace("''", "'")
        elif ": " in value or " #" in value or value.endswith(":"):
            error(place, f'{key} holds ": " or " #"; put the text in quotation marks')
        if key in fields:
            error(place, f"{key} is there twice")
        fields[key] = value
    if set(fields) != {"name", "description"}:
        error(place, f"the front matter may have name and description only, not {', '.join(fields)}")
    return fields


def check_skills(plugin_name: str) -> list[str]:
    tools = tool_names()
    if not tools:
        error("server/src/tools", "no registered tool found")
    folder = PLUGIN / "skills"
    skills = sorted(p.name for p in folder.iterdir() if p.is_dir()) if folder.is_dir() else []
    if not skills:
        error("skills", "there is no skill")
    for path in folder.glob("*") if folder.is_dir() else []:
        if path.is_file() and path.name not in IGNORED:
            error(name_in_package(path), "only folders belong here")
    for skill in skills:
        main = folder / skill / "SKILL.md"
        place = name_in_package(main)
        if not main.is_file():
            error(place, "is missing")
            continue
        text = read_text(main, place)
        fields = front_matter(place, text)
        if fields.get("name") != skill:
            error(place, f"name {fields.get('name')!r} is not the name of the folder")
        if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", skill) or len(f"{plugin_name}:{skill}") > MAX_FULL_SKILL_NAME:
            error(place, f"{plugin_name}:{skill} must be lower case with hyphens, at most {MAX_FULL_SKILL_NAME} characters")
        if len(fields.get("description", "")) > MAX_SKILL_DESCRIPTION:
            error(place, f"description has {len(fields['description'])} characters, at most {MAX_SKILL_DESCRIPTION}")
        if text.count("\n") >= MAX_SKILL_LINES or main.stat().st_size > MAX_SKILL_FILE:
            error(place, f"has {text.count(chr(10))} lines; keep it under {MAX_SKILL_LINES} and use references")
        if tools and not re.search(rf"`(?:{'|'.join(tools)})\b", text):
            error(place, "names no tool of the server")
        for extra in sorted((folder / skill).rglob("*")):
            if extra.is_file() and extra != main and extra.name not in IGNORED and extra.suffix == ".md":
                if extra.relative_to(folder / skill).as_posix() not in text:
                    error(name_in_package(extra), "is not mentioned in SKILL.md, so nobody reads it")
        for file in sorted((folder / skill).rglob("*.md")):
            check_skill_text(file, tools)
    return skills


def check_skill_text(path: Path, tools: set[str]) -> None:
    place = name_in_package(path)
    text = read_text(path, place)
    if tools:
        known = tools | SDK_FUNCTIONS | (OTHER_SERVER_TOOLS if place.split("/")[1] == OTHER_SERVER_SKILL else set())
        for name in sorted(set(re.findall(r"`((?:get|check|build|explain)_[a-z_]+)\b", without_blocks(text))) - known):
            error(place, f"names the tool {name}, which the server does not have")
    blocks = BLOCK.findall(text)
    for _, code in blocks:
        first = code.strip().split("\n")[0][:60]
        for what, pattern in ORDER_CODE.items():
            if pattern.search(code):
                error(place, f"a code block {what} (it starts with {first!r})")
        if CRYPTO_BACKTEST.search(code):
            error(place, f"openalgo.backtest refuses the exchange CRYPTO (block starts with {first!r})")


def check_text(path: Path, place: str) -> None:
    """Rules for every text that a person or ChatGPT reads."""
    text = read_text(path, place)
    for what, pattern in SECRETS.items():
        if re.search(pattern, text):
            error(place, f"holds {what}")
    for value in KEY_IN_CODE.findall(text):
        if not PLACEHOLDER.search(value):
            error(place, "holds a key or a password written into code")
    if EMAIL.search(text):
        error(place, f"holds an e-mail address: {EMAIL.search(text)[0]}")
    if EMOJI.search(text):
        error(place, f"holds an emoji or a picture sign: U+{ord(EMOJI.search(text)[0]):04X}")
    for words, pattern in BANNED.items():
        if pattern.search(text):
            error(place, f'says "{words}"; the word is sandbox mode or Analyzer mode')
    if path.suffix == ".md":
        prose = re.sub(r"`[^`\n]*`", "", without_blocks(text))
        for target in sorted(set(re.findall(r"\]\(<?([^)\s>]+)>?[^)]*\)", prose))):
            check_link(path, place, target)


def check_link(path: Path, place: str, target: str) -> None:
    if target.startswith("#"):
        return
    if re.match(r"[a-z]+:", target):
        if not target.startswith("https://") and not target.startswith("http://127.0.0.1"):
            error(place, f"link is not https: {target}")
        return
    file = (path.parent / unquote(target.split("#")[0])).resolve()
    home = PLUGIN if path.is_relative_to(PLUGIN) else ROOT
    if not file.exists() or not file.is_relative_to(home.resolve()):
        error(place, f"link to a file that is not there: {target}")


def check_copies() -> None:
    """The owner's notes for the submission, which are not in the public repository, repeat plugin.json correctly."""
    if not (ROOT / "submission").is_dir():
        return
    openai = read_json(PLUGIN / "plugin.json").get("extensions", {}).get("com.openai", {})
    interface = openai.get("interface", {})
    cases = openai.get("review", {}).get("test_cases", {})
    copies = {
        "submission/LISTING.md": [
            interface.get("displayName"), interface.get("shortDescription"), interface.get("longDescription"),
            interface.get("category"), *interface.get("defaultPrompt", []),
        ],
        "submission/TEST-CASES.md": [case.get("prompt") for kind in cases.values() for case in kind],
        "submission/RELEASE-NOTES.md": [f"## {read_json(PLUGIN / 'plugin.json').get('version')}\n"],
    }
    for file, texts in copies.items():
        copy = read_text(ROOT / file, file)
        for text in texts:
            if str(text) not in copy:
                error(file, f"lacks this text of plugin.json: {str(text)[:70]!r}")


def run() -> tuple[list[str], list[str]]:
    """Checks everything. Returns the errors and what is still open before a submission."""
    errors.clear()
    open_points.clear()
    files = package_files()
    check_files(files)
    name = check_manifest()
    address = check_mcp()
    skills = check_skills(name)
    for path in files:
        if path.suffix in {".md", ".json"} or path.name in PLAIN_NAMES:
            check_text(path, name_in_package(path))
    # The texts around the package follow the same rules. DESIGN.md states the banned words, so it is left out.
    around = [ROOT / "README.md", ROOT / "docs" / "DEPLOY.md", ROOT / "docs" / "UPDATE.md", *sorted((ROOT / "submission").glob("*.md"))]
    for path in around:
        check_text(path, path.relative_to(ROOT).as_posix())
    check_copies()
    size = sum(p.stat().st_size for p in files if p.is_file())
    print(f"plugin: {len(files)} files, {size / 1024:.0f} KB, {len(skills)} skills, server {address}")
    print(f"server: {len(tool_names())} tools")
    return errors, open_points


def main() -> int:
    sys.stdout.reconfigure(errors="backslashreplace")  # a Windows console may not know every character
    found, still_open = run()
    for line in found:
        print(f"ERROR {line}")
    for line in still_open:
        print(f"Open before submission: {line}")
    print("The package is not ready." if found else "The package is in order.")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
