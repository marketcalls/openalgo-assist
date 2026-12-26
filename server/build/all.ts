/** Runs every `*.build.ts` at the same time. Each writes its own folder under `data/`. */
import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";

const here = new URL(".", import.meta.url);
const scripts = (await readdir(here)).filter((name) => name.endsWith(".build.ts")).sort();
const codes = await Promise.all(
  scripts.map(
    (name) =>
      new Promise<number>((done) => {
        spawn(process.execPath, [new URL(name, here).pathname.replaceAll("%20", " ")], { stdio: "inherit" }).on("close", (code) => done(code ?? 1));
      }),
  ),
);
scripts.forEach((name, i) => codes[i] && console.error(`FAILED ${name}`));
process.exit(codes.some(Boolean) ? 1 : 0);
