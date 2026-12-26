import { z } from "zod";
import { answer, nearest, READ_ONLY, simple } from "../result.ts";
import type { Register } from "./index.ts";

interface Overview {
  about: string;
  install: Record<string, unknown>;
  remove: Record<string, unknown>;
  log_in: Record<string, unknown>;
  for_a_person: Record<string, unknown>[];
  person_note: string;
  orders: Record<string, unknown>;
  exit_codes: { code: number; meaning: string }[];
  global_flags: { flag: string; description: string }[];
  help: string[];
  commands: { group: string; command: string; purpose: string; orders: boolean }[];
  docs: string;
  reference: string;
}

interface Command {
  command: string;
  can_send_orders: boolean;
  dry_run: boolean;
  for_a_person: boolean;
  flags: { flag: string; known_values?: string[] }[];
  returns: unknown[];
  [detail: string]: unknown;
}

const MAX_FIELDS = 40;
const CRYPTO = "For crypto use --exchange CRYPTO with OpenAlgo's symbol for the contract. Find it with: openalgo symbol search --query BTC --exchange CRYPTO";

/** What people ask for that is not a command: the part of the overview that answers it. */
const TOPICS: [RegExp, (keyof Overview)[]][] = [
  [/^(uninstall|remove|delete)$/, ["remove"]],
  [/^(install|installation|installer|setup|download|homebrew|brew|windows|macos|mac|linux|upgrade)$/, ["install", "log_in", "help"]],
  [/^(login|key|apikey|authentication|auth|env|environment|environmentvariables)$/, ["log_in", "exit_codes"]],
  [/^(exit|exitcode|exitcodes|error|errors|status)$/, ["exit_codes", "help"]],
  [/^(flags?|globalflags?|options|json|csv|jq|output)$/, ["global_flags", "help"]],
  [/^(terminal|tradingterminal|scalper|keyboardscalper|person)$/, ["for_a_person", "person_note", "orders"]],
  [/^(dryrun|sandbox|sandboxmode|analyzermode|paper|papertrading|live|livemode|safety)$/, ["orders", "global_flags"]],
];

/** Everyday words, and the commands that do it. The first line that fits counts. */
export const MEANS: [RegExp, string[]][] = [
  [/\b(?:auto ?)?complet(?:e|ion)\b/, ["completion"]],
  [/\b(?:remove|delete|uninstall)\b.*\bskill\b/, ["skill uninstall"]],
  [/\b(?:remove|delete|log ?out)\b.*\b(?:profile|server|key|login)\b|^log ?out$/, ["profile logout", "profile list"]],
  [/\b(?:change|switch|another|second|other)\b.*\b(?:profile|server|host)\b/, ["profile switch", "profile list", "profile login"]],
  [/\b(?:agent skill|codex|claude|chatgpt|gemini|ai agents?|coding agents?)\b/, ["skill install", "skill status", "skill show"]],
  [/\b(?:connection|connected|not working|does ?n.?t work|broken|problem|troubleshoot)\b/, ["doctor", "ping"]],
  [/\bcancel\b.*\ball\b/, ["order cancel-all", "order cancel"]],
  [/\bsquare ?off\b|\b(?:close|exit)\b.*\b(?:all|everything|positions?)\b/, ["position close-all", "strategy close-all", "position list"]],
  [/\bcancel\b/, ["order cancel", "order cancel-all", "gtt cancel"]],
  [/\b(?:modify|change|edit)\b.*\borders?\b/, ["order modify", "gtt modify"]],
  [/\b(?:buy|sell)\b|\b(?:place|send)\b.*\borders?\b/, ["order place", "option order", "order basket"]],
  [/\btrade ?book\b|^(?:my )?trades$/, ["order trades"]],
  [/\border ?book\b|\b(?:open|my|list) orders\b/, ["order list", "order status", "stream orders"]],
  [/\bstop ?loss\b/, ["order place", "gtt place", "order modify"]],
  [/\bgreeks?\b|\biv\b|\bimplied volatility\b/, ["option greeks", "option chain", "option multi-greeks"]],
  [/\bexpir(?:y|ies)\b/, ["symbol expiry"]],
  [/\b(?:lot|tick) ?sizes?\b/, ["symbol get", "symbol search"]],
  [/\ball symbols\b|\b(?:instruments?|master contracts?)\b/, ["symbol instruments", "symbol search"]],
  [/\b(?:find|search|look ?up)\b.*\bsymbols?\b/, ["symbol search", "symbol get"]],
  [/\b(?:time ?frames?|intervals?)\b/, ["data intervals", "data history"]],
  [/\b(?:candles?|ohlcv?)\b|\bhistorical\b|\b(?:past|old)\b.*\b(?:prices?|data)\b|\bdownload\b.*\b(?:data|history)\b|\bhistory of\b/, ["data history", "data ticker", "data intervals"]],
  [/\bback ?test(?:s|ing)?\b/, ["portfolio backtest", "portfolio tearsheet", "sip backtest"]],
  [/\b(?:live|stream(?:ing)?|real ?time|watch|follow)\b.*\b(?:prices?|quotes?|ticks?|ltp|data)\b|^ticks?$|\bweb ?sockets?\b/, ["stream ltp", "stream quote", "stream depth", "data quote"]],
  [/\bdepth\b/, ["data depth", "stream depth"]],
  [/\bholidays?\b/, ["market holidays", "market timings"]],
  [/\bmarkets? (?:is |are )?(?:open|closed|hours?|timings?)\b|\b(?:trading|opening) hours\b/, ["market timings", "market holidays"]],
  [/\b(?:brokerage|charges|fees|tax(?:es)?)\b/, ["account charges"]],
  [/\bmargins?\b/, ["account margin", "account funds"]],
  [/\b(?:funds?|balance|cash)\b/, ["account funds"]],
  [/\bholdings?\b/, ["account holdings", "portfolio holdings"]],
  [/\b(?:pnl|p l|profits?|loss(?:es)?)\b/, ["position list", "analyzer pnl"]],
  [/\b(?:send|get)\b.*\b(?:message|alert|notification)s?\b/, ["telegram notify", "whatsapp notify", "slack notify", "discord notify"]],
  [/\b(?:prices?|ltp|quotes?)\b/, ["data quote", "data quotes", "stream ltp"]],
];

export const register: Register = (server, data) => {
  server.registerTool(
    "get_cli_command",
    {
      title: "OpenAlgo command line",
      description:
        "Use this when the user asks about the openalgo command line program: how to install it on macOS, Linux or Windows, which command does something, its flags, examples, output fields and exit codes, or the trading terminal (openalgo tui) and the keyboard scalper (openalgo scalp). Without a command it returns the install steps and the list of all commands. It only explains: it runs nothing and sends no order.",
      inputSchema: {
        command: z
          .string()
          .optional()
          .describe('A command such as "order place", "data history" or "scalp", a group such as "option", or "install". Leave it out for the overview.'),
      },
      outputSchema: {
        found: z.boolean(),
        message: z.string().optional(),
        suggestions: z.array(z.string()).optional(),
        command: z.record(z.string(), z.unknown()).optional().describe("One command with its flags, examples and output fields"),
        commands: z.array(z.string()).optional().describe("Commands with what they do"),
        note: z.string().optional(),
        overview: z.record(z.string(), z.unknown()).optional().describe("Install steps, login, orders, exit codes and global flags"),
        docs: z.string().optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ command }) => {
      const overview = await data.need<Overview>("cli/index.json");
      const line = (one: Overview["commands"][number]) => `openalgo ${one.command}: ${one.purpose}${one.orders ? " [can send or change orders]" : ""}`;
      const part = (names: (keyof Overview)[]) => Object.fromEntries(names.map((name) => [name, overview[name]]));
      const said = (command ?? "").slice(0, 300).toLowerCase().replace(/^\s*(?:\$\s*)?/, "").replace(/^openalgo(?:-cli)?\b\s*/, "").trim();
      if (!said) {
        return answer({
          found: true,
          commands: overview.commands.map(line),
          note: "Ask again with one command for its flags and examples.",
          overview: part(["about", "install", "log_in", "for_a_person", "person_note", "orders", "exit_codes", "help"]),
          docs: overview.docs,
        });
      }

      // "order place --symbol SBIN" is a question about "order place".
      const words = said.split(/\s+-|\s*[<[|>]/)[0]!.split(/[\s/._-]+/).filter(Boolean);
      if (/^api keys?$/.test(words.join(" "))) return answer({ found: true, overview: part(["log_in"]), docs: overview.docs });
      const byName = new Map(overview.commands.map((one) => [simple(one.command), one.command]));
      for (let length = words.length; length > 0; length--) {
        const path = byName.get(words.slice(0, length).join(""));
        if (path && (length === words.length || !overview.commands.some((one) => one.command.startsWith(`${path} `)))) return answer(await one(path, overview));
      }

      const topic = TOPICS.find(([names]) => [words.join(""), ...words].some((word) => names.test(word)));
      const single = (words[0] ?? "").replace(/ies$/, "y").replace(/s$/, "");
      const group = overview.commands.filter((one) => [words[0], single].includes(one.command.split(" ")[0]!));
      if (words.length === 1 && group.length) {
        return answer({
          found: true,
          commands: group.map(line),
          note: `Ask again with one of them, such as "${group[0]!.command}", for its flags and examples.`,
          ...(group.some((one) => one.orders) ? { overview: part(["orders"]) } : {}),
          docs: overview.reference,
        });
      }
      // "place order" is "order place", and "live prices" is what the stream commands show.
      const swapped = words.length === 2 ? byName.get(simple(`${words[1]}${words[0]}`)) : undefined;
      if (swapped) return answer(await one(swapped, overview));
      const meant = MEANS.find(([phrase]) => phrase.test(words.join(" ")))?.[1];
      if (meant?.length === 1) return answer(await one(meant[0]!, overview));
      if (meant) {
        const commands = meant.map((name) => overview.commands.find((one) => one.command === name)!);
        return answer({
          found: true,
          commands: commands.map(line),
          note: `Ask again with one of them, such as "${meant[0]}", for its flags and examples.`,
          ...(commands.some((one) => one.orders) ? { overview: part(["orders"]) } : {}),
          docs: overview.reference,
        });
      }
      if (topic) return answer({ found: true, overview: part(topic[1]), docs: overview.docs });

      const names = overview.commands.map((one) => one.command);
      const inWords = overview.commands.filter((one) => words.every((word) => simple(`${one.command} ${one.purpose}`).includes(word.replace(/s$/, "")))).map((one) => one.command);
      const suggestions = [...new Set([...inWords, ...nearest(words.join(" "), names)])].slice(0, 6);
      return answer({
        found: false,
        message: "The openalgo program has no command with this name. Do not guess one: use a suggestion, or call this without a command for the whole list. For a topic use search, for example \"cli shell completion\".",
        suggestions,
        docs: overview.reference,
      });
    },
  );

  async function one(path: string, overview: Overview): Promise<Record<string, unknown>> {
    const command = await data.need<Command>(`cli/commands/${path.replaceAll(" ", "-")}.json`);
    const { returns, ...rest } = command;
    const notes = [];
    if (command.can_send_orders) {
      notes.push(
        command.dry_run
          ? "The examples end in --dry-run, so they only show the request. Sending it is the user's own step: first in sandbox mode, also called Analyzer mode (openalgo analyzer toggle --mode=true)."
          : "Try it in sandbox mode first, also called Analyzer mode (openalgo analyzer toggle --mode=true).",
      );
    }
    if (command.for_a_person) notes.push(overview.person_note);
    if (command.flags.some((flag) => flag.known_values?.includes("CRYPTO"))) notes.push(CRYPTO);
    if (returns.length > MAX_FIELDS) notes.push(`The answer has ${returns.length} fields; ${MAX_FIELDS} are listed. openalgo ${path} --schema prints all.`);
    return {
      found: true,
      command: { ...rest, returns: returns.slice(0, MAX_FIELDS), exit_codes: overview.exit_codes },
      ...(notes.length ? { note: notes.join(" ") } : {}),
      docs: rest.docs,
    };
  }
};
