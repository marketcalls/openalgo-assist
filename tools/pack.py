"""Checks the plugin and packs it into dist/openalgo-assist.zip.

    python3 -B tools/pack.py
    python3 -B tools/pack.py --url https://another.address/mcp

--url puts another server address into the ZIP, for a private test. The lasting address is in plugin/mcp.json.
The same files always give the same ZIP, byte for byte, on every system.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile

import check_plugin

TARGET = check_plugin.ROOT / "dist" / "openalgo-assist.zip"
TEXT = {".json", ".md"}
# OpenAI refuses a ZIP that does not name the kind of login of the server. This is only added here and is not in
# plugin/mcp.json, because Codex 0.175 drops a server with this entry when it installs the plugin from this repository.
LOGIN = {"com.openai": {"auth": {"type": "none"}}}


def content(path, url: str | None) -> bytes:
    data = path.read_bytes()
    if path.suffix in TEXT or path.name in check_plugin.PLAIN_NAMES:
        data = data.replace(b"\r\n", b"\n")  # git on Windows may have changed the line ends
    if check_plugin.name_in_package(path) == "mcp.json":
        config = json.loads(data)
        server = config["mcpServers"][check_plugin.SERVER_NAME]
        server["extensions"] = LOGIN
        if url:
            server["url"] = url
        data = (json.dumps(config, indent=2) + "\n").encode()
    return data


def main() -> int:
    sys.stdout.reconfigure(errors="backslashreplace")
    parser = argparse.ArgumentParser(description="Checks the plugin and packs it into dist/openalgo-assist.zip.")
    parser.add_argument("--url", help="server address for a private test, https and ending in /mcp")
    url = parser.parse_args().url

    errors, open_points = check_plugin.run()
    if url:
        check_plugin.check_url("--url", "the address", url)
        if not url.endswith("/mcp"):
            check_plugin.error("--url", "the address must end in /mcp")
    if errors:
        print("\n".join(f"ERROR {line}" for line in errors))
        print("Nothing was packed.")
        return 1

    TARGET.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(TARGET, "w") as archive:
        for path in check_plugin.package_files():
            # Fixed date, system and rights, and no compression: zlib differs between systems, and the package is small.
            entry = zipfile.ZipInfo(check_plugin.name_in_package(path), (2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, content(path, url))

    with zipfile.ZipFile(TARGET) as archive:
        for entry in archive.infolist():
            print(f"{entry.file_size:>9}  {entry.filename}")
        address = json.loads(archive.read("mcp.json"))["mcpServers"][check_plugin.SERVER_NAME]["url"]
    data = TARGET.read_bytes()
    print(f"{TARGET}\n{len(data)} bytes, SHA-256 {hashlib.sha256(data).hexdigest()}")
    print(f"Server address in the ZIP: {address}" + (" (from --url, only for a test)" if url else ""))
    for line in open_points:
        print(f"Open before submission: {line}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
