# Keep the knowledge up to date

The assistant knows only what was built into the server's data files. When the documentation changes, build them again
and upload the server. The plugin itself changes much less often.

## When

- after a new OpenAlgo version, a new SDK version or a new OpenScript version
- after larger changes in the documentation or on openalgo.in
- otherwise about once a month

## Refresh the knowledge

1. Bring the source folders next to this one up to date: `openalgo-docs`, `openalgo-webpage`, `openalgo-charts`,
   `openalgo-cli` and `openalgo`. In each of them:

   ```bash
   git pull --ff-only
   ```

   For `openalgo`, `git fetch` is enough. The next step reads the main branch as it is on GitHub, and leaves your
   working files alone.

2. In this folder, fetch the skill repositories and the needed part of the OpenAlgo server:

   ```bash
   sh tools/update-sources.sh
   ```

3. If pages were added, moved or renamed on docs.openalgo.in, bring `server/build/docs-addresses.txt` up to date. It has
   one page address per line, without `https://docs.openalgo.in/`, taken from the site's `llms.txt`. The build stops and
   names the page when an address is missing.

4. Build and test:

   ```bash
   cd server
   npm run build:data
   npm run check
   ```

5. Look at the counts that `build:data` prints. A number that is much smaller than last time means that a source has
   changed its form.

6. Upload, and ask the server two or three questions about what is new. The upload is public at once:

   ```bash
   npx wrangler deploy
   ```

   Going back to the version before: see [DEPLOY.md](DEPLOY.md#7-go-back-to-an-earlier-version).

## When the build stops

That is intended. Facts that were written by hand carry a short quote from their source. When the quote is gone, the
build stops and names the file and the quote. Open the source, read what it says now, correct the fact, and only then
the quote. Never remove a quote only to make the build pass.

## When the plugin changes too

Only new knowledge: upload the server, nothing else. People do not have to install anything.

A changed skill, starter prompt, icon or description: the plugin needs a new version.

1. Raise the version in `plugin/plugin.json`, `server/package.json` and `server/src/mcp.ts`. The check compares them.
2. Write what is new in `publication.release_notes` in `plugin/plugin.json`.
3. Run `python3 -B tools/check_plugin.py` and `python3 -B tools/pack.py`.
4. Try it privately, then upload the ZIP in OpenAI's portal as a new version. An upload replaces the whole package and
   resets the confirmations you gave there.

A tool that is added, renamed or removed: upload the server first in a form that still answers to the old name, because
people keep the old plugin until the new version is approved. Then do the steps above.

## Later: let a computer do it

A weekly job, for example with GitHub Actions, can do most of this:

1. Check out this repository and the source repositories.
2. Run `tools/update-sources.sh`, `npm ci`, `npm run build:data` and `npm run check`, and check the plugin.
3. If a step fails, open an issue with the message. The quotes then work as an alarm for changed documentation.
4. If everything passes, upload a version without making it live (`npx wrangler versions upload`), and let a person switch
   it on. Such a version has no test address, because `preview_urls` is off in `server/wrangler.jsonc`. To try it before,
   build it on your own computer, see step 2 in [DEPLOY.md](DEPLOY.md#2-test-on-your-own-computer).

Such a job needs a Cloudflare API token that may only edit this one Worker, kept as a secret of the repository. For the
first months, uploading by hand is the safer way.
