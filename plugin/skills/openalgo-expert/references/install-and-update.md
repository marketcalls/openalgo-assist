# Installing and updating

Read this when someone wants to install, move or update OpenAlgo. Give the one path that fits, not all of them. Before
you add a detail that is not here, `fetch` the page named in the row.

## Choose the path

| Situation | Path | Page |
|---|---|---|
| Own PC or Mac, simplest | OpenAlgo Desktop installer | https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/download-and-system-requirements |
| Windows, web app | One command in PowerShell | https://docs.openalgo.in/installation-guidelines/getting-started/windows-installation |
| macOS, web app | One command in Terminal | https://docs.openalgo.in/installation-guidelines/getting-started/mac-os-installation |
| Linux desktop, web app | One command | https://docs.openalgo.in/installation-guidelines/getting-started/ubuntu-no-custom-domain |
| Linux server with a domain | Server installer | https://docs.openalgo.in/installation-guidelines/getting-started/ubuntu-server-installation |
| Docker with a domain | Docker installer | https://docs.openalgo.in/installation-guidelines/getting-started/docker-+-custom-domain |
| Docker on their own machine | Compose | https://docs.openalgo.in/installation-guidelines/getting-started/docker-development |
| Desktop's server build | Package or Docker on Ubuntu or Debian | https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/install-on-your-own-server |
| Raspberry Pi | Web app | https://docs.openalgo.in/installation-guidelines/getting-started/raspberry-pi |

Needs of the web app: Python 3.12 or newer (the installer sets it up), 2 GB of memory, about 2 GB of disk; more disk for
a large price history. Node.js is not needed to run it.

## Web app: one command

Open a terminal in the folder where OpenAlgo should live. The command makes an `openalgo` folder inside it.

Windows (PowerShell):

```powershell
irm https://openalgo.in/install.ps1 | iex
```

macOS or Linux:

```bash
curl -fsSL https://openalgo.in/install.sh | bash
```

Linux server that has a domain name pointing at it:

```bash
curl -fsSL https://openalgo.in/server.sh | sudo bash
```

Then open `http://127.0.0.1:5000`, create the account, and connect the broker. The settings file `.env` is made on the
first start with fresh security keys; nobody has to write it by hand.

Keep the terminal open; `Ctrl+C` stops OpenAlgo. To start it again, in the `openalgo` folder:

```bash
uv run app.py
```

## Desktop

Download from https://www.openalgo.in/download and install like any program. No Python and no settings file. The first
screens create the account and connect the broker:
https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/first-run-and-broker-login

Tell Windows users before they start: a blue screen **"Windows protected your PC"** may appear, because the installer is
not signed yet. If the file came from the official download page, choose **More info**, then **Run anyway**. The page
shows how to compare the checksum if they want to be sure:
https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/install-on-windows

Say before they rely on it:

- It works only while it is open, awake and signed in, and it asks for the sign-in after every start.
- The password cannot be recovered. A reset means entering the broker keys again and a new API key.
- Nothing is copied over from a web install; Flow workflows can be exported and imported.

## Updating

**Web app on a PC.** Stop OpenAlgo, then run the install command again from the folder that contains `openalgo`. It
backs up the databases, fetches the code, updates the packages and upgrades the databases.

**Server.** Use the update script that belongs to the install (`sudo bash install/update.sh` for the native one). Docker
and several-instance servers have their own steps. Always read
https://docs.openalgo.in/installation-guidelines/getting-started/upgrade first.

**Desktop.** It offers updates itself; a `.deb` package is updated by hand:
https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/updating-and-uninstalling

Update outside market hours, never with open automated trades, and check afterwards: version in the footer, broker
login, one quote, sandbox mode badge.

## What must never happen

- **Never copy `.sample.env` over an existing `.env`.** It replaces the security keys; stored passwords and broker
  tokens can then not be read any more. Copy only missing lines.
- **Never change `API_KEY_PEPPER` or `FERNET_SALT` by hand** for the same reason.
- **Never delete the databases to "clean up"** an install that still matters. Copy the `db` folder first.
- `docker compose down -v` deletes the data volumes. `docker compose down` does not.

If the update stops with an error, hand over to `openalgo-troubleshooting` with the exact message.
