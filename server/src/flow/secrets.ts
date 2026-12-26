/** Finds text that looks like a key, a password or a token, so that an answer never repeats it. */

export interface Secret {
  start: number;
  end: number;
  /** What it looks like, in words for the user. */
  kind: string;
}

/**
 * Shapes that are a secret wherever they stand. Group 1, when there is one, is the secret part. Each one starts where
 * a word starts, so that a long text is read only once.
 */
const SHAPES: [string, RegExp][] = [
  ["a Slack or Discord webhook address", /https:\/\/(?:hooks\.slack\.com|(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks)\/[^\s"'\\<>)]{8,}/gi],
  ["a Telegram bot token", /(?:\b|(?<=\bbot))\d{8,10}:[A-Za-z0-9_-]{30,}/g],
  ["a login token", /(?<![\w-])eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g],
  ["a login token", /\bBearer\s+([\w.~+/=-]{12,})/gi],
  ["a login token", /\bBasic\s+([A-Za-z0-9+/=]{12,})/g],
  ["an API key", /\b(?:(?:sk|pk|rk|ghp|gho|xox[abps]|glpat)[-_][A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16})/g],
  ["an API key", /\b(?=[0-9a-f]{0,60}[a-f])(?=[0-9a-f]{0,60}\d)[0-9a-f]{40,128}\b/gi],
  ["a password in a web address", /\bhttps?:\/\/[^\s/:@"']{1,80}:([^\s/@"']{3,80})@/gi],
];

const SECRET_NAME = "(?:[\\w-]{0,30}(?:api[_-]?key|secret|passw(?:or)?d|passphrase|access[_-]?token|auth[_-]?token|bot[_-]?token|private[_-]?key)|authorization|token|pwd)";

/** `"apikey": "..."`, `api_key = "..."` and `?apikey=...`. */
const NAMED = new RegExp(`\\b${SECRET_NAME}\\\\?["']?\\s{0,3}[:=]\\s{0,3}\\\\?["']?([^\\s"'\\\\&,;{}<>()\\[\\]]{6,400})`, "gi");
const NAME_ONLY = new RegExp(`^${SECRET_NAME}$`, "i");

/** Words that stand for a key in an example, or read it from somewhere safe. */
const PLACEHOLDER = /^(?:your|my|the|enter|insert|replace|change|example|dummy|sample|test|demo|none|null|true|false|undefined|openalgo_api_key|os\.|process\.|env|\$|\{\{|<|\*{3}|x{3}|\.{3})/i;

export function findSecrets(text: string): Secret[] {
  // The shortest hit is like "pwd=abcdef". A workflow has thousands of shorter texts.
  if (text.length < 10) return [];
  const found: Secret[] = [];
  const add = (match: RegExpExecArray | RegExpMatchArray, kind: string) => {
    const part = match[1] ?? match[0];
    const start = match.index! + match[0].lastIndexOf(part);
    found.push({ start, end: start + part.length, kind });
  };
  for (const [kind, shape] of SHAPES) for (const match of text.matchAll(shape)) add(match, kind);
  for (const match of text.matchAll(NAMED)) if (!PLACEHOLDER.test(match[1]!)) add(match, "a key, a password or a token");
  // What two shapes find at one place is one secret, of the kind that was found first.
  const apart: Secret[] = [];
  for (const one of found.sort((a, b) => a.start - b.start)) {
    const last = apart.at(-1);
    if (last && one.start < last.end) last.end = Math.max(last.end, one.end);
    else apart.push(one);
  }
  return apart;
}

/** Does a field with this name hold a secret in its value? */
export function isSecretField(name: string, value: string): boolean {
  return NAME_ONLY.test(name) && value.trim().length >= 6 && !PLACEHOLDER.test(value.trim());
}

/** The same text with every secret taken out. */
export function redact(text: string): string {
  let out = "";
  let at = 0;
  for (const { start, end } of findSecrets(text)) {
    out += `${text.slice(at, start)}[removed]`;
    at = end;
  }
  return out + text.slice(at);
}

/** Said whenever something that looks like a secret was sent here. */
export const SECRET_ADVICE =
  "Treat it as no longer secret and replace it: create a new key or token where the old one came from. " +
  "Never paste a key into a chat. No Flow node and no OpenScript file needs your OpenAlgo API key, and Python code reads it from the environment variable OPENALGO_API_KEY.";
