# Put the server online

The server is one Cloudflare Worker with static files. It has no database, no login and no secret. All commands run in
the folder `server/`.

## Before you start

- The Cloudflare account that has the domain `openalgo.in`. The server gets the address `https://mcp.openalgo.in/mcp`.
- Node.js 22.18 or later.
- The knowledge has been built and tested:

```bash
npm ci
npm run build:data
npm run check
npm run bundle
```

`npm run bundle` builds the Worker without uploading it and prints its size.

## 1. Sign in

```bash
npx wrangler login
npx wrangler whoami
```

The second line shows the account that will be used. It must be the one with the domain `openalgo.in`.

## 2. Test on your own computer

There is no test address on the internet: the first upload in step 3 is public at once. So try the server here first. This
line starts it in the same kind of runtime that Cloudflare uses:

```bash
npm run dev
```

In a second terminal:

```bash
curl http://127.0.0.1:8788/health
```

The answer is `ok`. Then ask for the list of tools:

```bash
curl -s http://127.0.0.1:8788/mcp -H "content-type: application/json" -H "accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

(In Windows PowerShell, write `curl.exe`, and run this second line in Git Bash because of the quotation marks.)

Codex can use this local server too, see the [README](../README.md#a-server-on-your-own-computer). ChatGPT and claude.ai
cannot, because they do not run on your computer. Ctrl+C stops the server.

## 3. Put it online

```bash
npx wrangler deploy
```

This uploads the server straight to `https://mcp.openalgo.in`. From this moment everybody can use it. These lines in
`server/wrangler.jsonc` are the reason, and nothing has to be added to them:

```jsonc
"routes": [{ "pattern": "mcp.openalgo.in", "custom_domain": true }],
"workers_dev": false,
"preview_urls": false,
```

The first line is the address. The other two switch off the extra addresses that Cloudflare offers, so there is only one.

Cloudflare creates the DNS entry and the certificate. This can take a few minutes. If Wrangler asks whether it may replace
a DNS entry or a domain that exists already, answer no, and look in the dashboard first what uses it.

Then do the two tests of step 2 again, with `https://mcp.openalgo.in/health` and `https://mcp.openalgo.in/mcp`, and connect
ChatGPT or Claude as the [README](../README.md#use-it) describes. If something is wrong, see
[step 7](#7-go-back-to-an-earlier-version).

Keep this address. It is also in `plugin/mcp.json`, and OpenAI's guidance says that a plugin that is already published
cannot simply move to another one.

Two settings of the domain `openalgo.in` can get in the way, because ChatGPT is not a browser:

- Protection against bots or a check page ("Just a moment") must not stand in front of `mcp.openalgo.in`.
- A limit per IP address hits many people at once, because all calls from ChatGPT come from OpenAI's own computers.

The server has a high limit of its own: 1,200 requests a minute from one IP address, counted separately at each Cloudflare
location. Above it the server answers "Too many requests. Please try again in a minute." If people see this in ChatGPT,
raise `limit` below `ratelimits` in `server/wrangler.jsonc` and deploy again.

## 4. The proof for OpenAI that the domain is yours

During the submission, OpenAI shows a token. It is in `server/wrangler.jsonc` since 26 December 2026. If OpenAI shows a new
one, put it there:

```jsonc
"vars": { "OPENAI_APPS_CHALLENGE": "the token" }
```

and deploy again. The server then answers with exactly this text at
`https://mcp.openalgo.in/.well-known/openai-apps-challenge`. With an empty token this address gives "Not found". The token is
public, it is not a password. Leave it in place after the check, in case OpenAI looks again.

## 5. What is logged

For each tool call the program writes one line: the name of the tool, how long it took and whether it worked. Cloudflare
adds the date and time. If an error happens inside the program, it writes a technical message. It never logs a question, a
script, a workflow or an IP address. It uses the IP address only to count requests for the limit in step 3.

Cloudflare could also keep its own record of each request, with the address called, technical headers and the IP address.
`observability` in `server/wrangler.jsonc` switches these records off:

```jsonc
"observability": { "enabled": true, "logs": { "enabled": true, "invocation_logs": false }, "traces": { "enabled": false } }
```

Leave it like this, because the privacy text promises it. Look at the stored lines once after the first upload, in the
Cloudflare dashboard under the Worker's logs, and compare them with the privacy text.

## 6. Cost and limits

The Worker is made so that Cloudflare's free plan is enough. The size limits below are confirmed by the notes of the
openalgo.in website. The other numbers were written from memory. Check them on Cloudflare's pages
[Limits](https://developers.cloudflare.com/workers/platform/limits/) and
[Pricing](https://developers.cloudflare.com/workers/platform/pricing/) before you rely on them.

| | Free plan | Paid plan |
| --- | --- | --- |
| Monthly fee | none | 5 US dollars for the account |
| Requests | 100,000 a day, for all Workers of the account together | 10 million a month included, more for a fee |
| Computing time | 10 ms for each request | 30 million ms a month included |
| Program size, compressed | 3 MiB | 10 MiB |
| Static files | 20,000 files, 25 MiB each | more files |

- The account of openalgo.in is probably on the paid plan already: the website's Worker has about 6.4 MiB, more than the
  free plan takes. The dashboard shows the plan. Then this server causes extra cost only if all Workers together use more
  than what is included.
- One question in ChatGPT often makes several requests: starting the connection, listing the tools, and each tool call.
- On the free plan, when the daily number is used up, Cloudflare answers with an error until midnight UTC. The assistant
  then says that it cannot reach the server.
- Workers of the same account share these numbers, so the website and this server do too.

Look at the Worker's numbers in the Cloudflare dashboard in the first weeks. If requests fail on the free plan because of
computing time or the daily number, move to the paid plan. Nothing in the program has to change.

## 7. Go back to an earlier version

```bash
npx wrangler deployments list
npx wrangler rollback <version-id>
```

`rollback` without an id takes the version before the current one. Program, data files and variables belong to one
version, so all of them go back together. That includes the token of step 4. Test `/health` and one question afterwards,
and correct the source before the next deploy, because the next deploy uploads what is in the folder.

After the very first upload there is no earlier version. `npx wrangler delete` then takes the server off the internet, and
`npx wrangler deploy` puts it back.

## 8. Watch it live

```bash
npx wrangler tail
```

shows the requests as they arrive. Stop it with Ctrl+C. The live view shows technical data of each request, so do not
share its output.
