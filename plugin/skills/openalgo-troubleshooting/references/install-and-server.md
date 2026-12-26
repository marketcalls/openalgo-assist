# Start, update, Windows, Mac, Docker, server, Desktop

Ask first: which kind of installation? The one-line installer on a computer, Docker, a server with a domain, or OpenAlgo
Desktop. The commands differ, and a Docker command on a normal installation only confuses.

## Contents

1. It does not start
2. After an update
3. Certificate errors
4. Docker
5. Server with a domain
6. OpenAlgo Desktop

## 1. It does not start

| Message | Cause | Fix |
|---|---|---|
| `Git is not installed.` | Missing program | Install Git, open a **new** window, run the line again. A Mac opens the installer by itself |
| `uv could not be installed.` | Internet or permission | Install uv from its own page, then run the line again |
| `Another program is using port 5000` | On a Mac usually AirPlay Receiver; otherwise a second OpenAlgo | Mac: System Settings, General, AirDrop & Handoff, AirPlay Receiver off |
| `OpenAlgo is running from ...` | It still runs in another window | `Ctrl+C` there, then again |
| `... already exists and is not an OpenAlgo install.` | A folder of the same name | Rename that folder |
| `This install has databases but no .env file` | The `.env` was lost or moved | Bring back the old `.env` from a copy. **Do not create a new one**: saved keys could no longer be read |
| `The database upgrade did not finish` | An update stopped halfway | The databases were copied to `db/backup_<date>_<time>` before. Do not delete anything; ask on Discord with the message |
| Missing variables listed at the start | A new version needs new lines in `.env` | Copy only these lines from `.sample.env` |

`Port 5000 is already in use, so OpenAlgo was not started` after an installation is no failure: it is installed. Free
the port and start it with `uv run app.py` in the `openalgo` folder.

Pages: https://docs.openalgo.in/installation-guidelines/getting-started/windows-installation and
https://docs.openalgo.in/installation-guidelines/getting-started/mac-os-installation

## 2. After an update

1. Which way was it updated? On a computer the right way is the same one-line installer again; it makes a copy of the
   databases, gets the code, the packages and the database changes in the right order.
2. Somebody who only ran `git pull` is missing two steps: `uv sync` and `uv run upgrade/migrate_all.py`. Stop OpenAlgo and
   copy `db` and `.env` first.
3. The page looks old or broken: reload with an empty cache, `Ctrl+Shift+R` or `Cmd+Shift+R`.
4. One broker cannot log in any more: look at `get_release_notes(query)` for this broker. Example: RMoney needs an
   additional secret from 2.0.4.3 on.
5. Not in the middle of a trading day. Say so when somebody wants to "quickly" update with open positions.

Page: https://docs.openalgo.in/installation-guidelines/getting-started/upgrade

## 3. Certificate errors

`SSL: CERTIFICATE_VERIFY_FAILED` means that the computer does not know the certificate of the other side.

- **Windows:** refresh the root certificates with `certutil`, in a Command Prompt opened as administrator:
  https://docs.openalgo.in/installation-guidelines/getting-started/windows-installation/ssl-verification-failed
- **Mac:** https://docs.openalgo.in/installation-guidelines/getting-started/mac-os-installation/install-certifi
- A company network or a virus scanner that opens HTTPS gives the same message.
- Never advise switching the check off. The broker's keys travel over this connection.

## 4. Docker

| Symptom | Cause | Fix |
|---|---|---|
| Restarts again and again, permission error on `.env` | The container runs as user 1000 | `sudo chown 1000:1000 .env`, `sudo chmod 600 .env`, `docker compose up -d` |
| Page does not open from the host | Inside the container it listens on `127.0.0.1` | `FLASK_HOST_IP` and `WEBSOCKET_HOST` are `0.0.0.0`; `ZMQ_HOST` stays `127.0.0.1`; `WEBSOCKET_URL` stays the address the browser uses |
| Changed code has no effect | The code is inside the image | `docker compose up -d --build` |
| `docker-compose: command not found` | The old name | `docker compose`, with a space |
| Update has no effect with `docker pull` | The server scripts build locally | The way for this script on the upgrade page |
| Strategies die, "out of memory" | Small machine | Fewer strategies, more memory, then the memory settings on the page |

Logs: `docker compose logs --tail=100`. A copy of the databases: `docker compose cp openalgo:/app/db ./db-backup`. The
data lives in Docker volumes; `docker compose down` keeps them, `down -v` **deletes** them.

Page: https://docs.openalgo.in/installation-guidelines/getting-started/docker-development

## 5. Server with a domain

Work from outside to inside: domain → web server (nginx) → OpenAlgo → live prices.

| They see | Look at |
|---|---|
| Nothing, timeout | Does the domain point at the server? Are ports 80 and 443 open at the hosting company? |
| 502 | nginx runs, OpenAlgo does not: `sudo systemctl status openalgo`, `sudo journalctl -n 100 -u openalgo` |
| Certificate has expired | `sudo certbot renew --dry-run` names the reason |
| Too many redirects behind Cloudflare | Encryption mode "Full (strict)" there, not "Flexible" |
| Everything works but prices stand still | `/ws` is not passed on as a WebSocket; `WEBSOCKET_URL` must be `wss://<domain>/ws` |
| Scheduled jobs run at the wrong hour | Clock of the server in UTC |

One worker process only: more Gunicorn workers break live prices and schedules. The installer sets it correctly.

Page: https://docs.openalgo.in/installation-guidelines/getting-started/ubuntu-server-installation

## 6. OpenAlgo Desktop

| They see | Do |
|---|---|
| "Windows protected your PC" | **More info**, **Run anyway**, if the file came from the official release page. The installer is not signed yet |
| Mac: "is damaged and can't be opened" | It is not damaged; the page has the one command that fixes it |
| Port 5000 is used | AirPlay Receiver, or OpenAlgo web on the same computer; or choose another port |
| "Live market data is not running" | Port 8765 is taken; choose another **Market data port** |
| "OpenAlgo could not open your data" | An older version was installed over a newer one. Install the newer one again |
| "Sign in to OpenAlgo to use the API" | It was started again. Sign in |
| No trades while the computer sleeps | By design: it works only while it is open, signed in and awake |

Another device reaches it only with **Allow access from other devices** in Server Settings and a restart. Its data lies in
its own folder, not in an `openalgo` folder; there is no `.env`.

Page: https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/troubleshooting-and-faq
