# OpenAlgo's own MCP server

Read this before you give setup steps or explain an MCP error. MCP is the common way in which an AI program calls tools
of another program. Do not mix it up with this plugin: this plugin has its own public server with documentation only.

## Contents

1. Local or remote
2. Local setup
3. Remote setup
4. Order permission
5. Off switches and the audit list
6. Faults
7. OpenAlgo Desktop

## 1. Local or remote

| | Local | Remote |
|---|---|---|
| For | Claude Desktop, Cursor, Windsurf and similar on the computer that runs OpenAlgo | ChatGPT, claude.ai, phone apps |
| Needs | The Python of OpenAlgo and two paths | A domain with HTTPS |
| Sign-in | The OpenAlgo key in the settings file of the AI program | OAuth in the browser; the AI never sees the key |
| Order tools | Included, unless limited | Off by default |
| On by default | Available | Off |

## 2. Local setup

1. OpenAlgo runs, the broker is logged in, sandbox mode is on.
2. The person makes the key at `/apikey`.
3. They open the MCP settings of their AI program and add this. They replace the paths and the key themselves:

```json
{
  "mcpServers": {
    "openalgo": {
      "command": "/absolute/path/to/openalgo/.venv/bin/python3",
      "args": ["/absolute/path/to/openalgo/mcp/mcpserver.py", "YOUR_OPENALGO_API_KEY", "http://127.0.0.1:5000"],
      "env": { "OPENALGO_MCP_READ_ONLY": "1" }
    }
  }
}
```

On Windows the first path ends in `.venv\\Scripts\\python.exe`, with doubled backslashes.

4. Restart the AI program and ask for one price.

The line with `OPENALGO_MCP_READ_ONLY` leaves out every tool that places, changes or cancels orders, switches the mode or
sends a message. Suggest it to everyone who only wants to read. `OPENALGO_MCP_TOOLSETS` limits further, to a list out of
`orders`, `account`, `marketdata`, `research`, `utility`.

The settings file now contains the key. It must not go into a repository, a cloud folder or a screenshot.

Page: https://docs.openalgo.in/mcp

## 3. Remote setup

1. OpenAlgo is reachable at `https://<domain>`, the login works there, and it is recent enough: the page names the
   oldest version.
2. The owner of the server switches it on. The server installer asks for it and may have done it already: open
   `/admin/remote-mcp` and look. Later it is `MCP_HTTP_ENABLED` and `MCP_PUBLIC_URL` in `.env` and a restart; Docker
   installs have a helper script. Take the steps from the page.
3. In the AI program a new connection is added with the address `https://<domain>/mcp` and OAuth.
4. The first try stops: "waiting for approval" in OpenAlgo, `unauthorized_client` in ChatGPT. Expected.
5. In OpenAlgo at `/admin/remote-mcp`, **Pending approvals**: check that the sign-in goes back to the right address,
   such as `chatgpt.com` or `claude.ai`. A name can be chosen freely by anybody, the address cannot. Then approve.
6. Connect again, sign in, read the permissions on the page, agree.
7. Ask for one price, then for the funds.

Leave the approval step on. Without it a stranger could register a connection with a familiar name.

Page with the pictures for ChatGPT and claude.ai: https://docs.openalgo.in/mcp/remote-mcp

## 4. Order permission

Say what it means, not how nice it is. Remote: the owner switches on order placement for the whole server, and the
connection must then be made again with the permission `write:orders`. Turning it off reaches every connection at once.
Local: the order tools are there unless `OPENALGO_MCP_READ_ONLY` is set.

What to tell somebody who considers it:

- Sandbox mode first, for days.
- Let the AI program ask before every order tool; never "always allow" for them.
- "Cancel all" and "close all" work on the whole account. A strategy name in the request is a label, not a filter.
- Success of the call is not a fill. After a lost answer look at the order book before anything is sent again.

## 5. Off switches and the audit list

- `/admin/remote-mcp`: the list of tool calls with time, tool and result; **Revoke** for one connection; the **Kill
  switch** for all. A pass that was already given still works for up to about 15 minutes. To stop at once, switch Remote
  MCP off (`MCP_HTTP_ENABLED='False'`) and restart OpenAlgo.
- The same list is in `log/mcp.jsonl` on the server. Arguments are stored only as a fingerprint.
- Local: remove the entry from the settings file, or make a new key; the old one stops working everywhere.

## 6. Faults

| They see | Cause | Do |
|---|---|---|
| The local server ends at once | Wrong path, missing key or address | Absolute paths, three arguments in this order: script, key, address |
| Authentication error | Wrong key or OpenAlgo stopped | Open OpenAlgo, check `/apikey` |
| Prices work, account does not | Broker logged out, or the connection has no account permission | Broker login; connect again with the permission |
| `unauthorized_client` | Not approved yet | Approve at `/admin/remote-mcp` |
| Tool is missing | Limited toolset, read-only, or the AI program hides it | Compare with the settings; the AI program can have its own rules |
| `check_holiday` fails | This tool calls an address that OpenAlgo does not have | Ask for the timings of a date or the holidays of a year |
| Works in the browser, not in ChatGPT | HTTPS certificate, or `/mcp` is not passed on by the web server | Check the domain from outside the network |

## 7. OpenAlgo Desktop

Desktop has MCP built in and gives a separate token on its API Key page, with reading only or with orders. Use the token
for reading only first. From other devices it works only when access from the network and Remote MCP are switched on:
https://docs.openalgo.in/openalgo-desktop/openalgo-desktop/flow-and-agent
