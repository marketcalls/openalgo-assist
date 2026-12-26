/** Turns text into search terms. The build and the server use the same rules, or nothing would match. */

/** Words that say nothing about the subject, in English and in the Hinglish that traders write. */
const STOP = new Set(
  ("a an and any are as at be been but by can cannot cant could did do does doesnt dont for from get gets getting had has have how i if im in into is isnt it its " +
    "me my of on or our please should so some than that the their them then there these they this those to too up us use used using want was we were " +
    "what when where which while who why will with without would you your need needs help tell give show explain about work works working make mean means difference between vs versus possible way ways " +
    "kya kaise kaisa hai hain ka ki ke ko se mein mera mere meri karna kare karu karun kar ho hota raha rahi kyu kyun nahi nahin aur ya yeh wo bhai sir chahiye batao liye pe par toh bhi likhe likhna lagaye lagana banaye banao chalaye chalana dikhao sikhao milega hoga kitna kitne kitni kab kahan kaun kaunsa konsa").split(" "),
);

/** Names whose signs matter and would be lost. */
const SPELLED: [RegExp, string][] = [
  [/\bc#/gi, " csharp "],
  [/(?<![\w/])\.net\b/gi, " dotnet "],
  [/\bnode\.js\b/gi, " nodejs "],
  [/\bp ?& ?l\b/gi, " pnl "],
  [/\bf ?& ?o\b/gi, " fno "],
];

/** Takes the usual endings off an English word, so that "orders", "ordering" and "order" are one term. */
export function stem(word: string): string {
  if (word.length < 4 || /\d/.test(word)) return word;
  let w = word;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.endsWith("isation") || w.endsWith("ise")) w = w.replace(/is(ation|e)$/, "iz$1");
  if (w === "setting") return w;
  const ending = /(ation|ing|ed)$/.exec(w)?.[1];
  if (ending && !w.endsWith("eed")) {
    const rest = w.slice(0, -ending.length);
    if (rest.length >= (ending === "ation" ? 5 : 3) && /[aeiouy]/.test(rest)) w = rest.replace(/([bdgkmnprt])\1$/, "$1");
  }
  return w.length > 3 && w.endsWith("e") ? w.slice(0, -1) : w;
}

const RAW = /[a-z0-9_]+(?:[.'-][a-z0-9_]+)*/gi;

/** The words of a text as they stand, for the synonyms and for joining neighbours. */
export function words(text: string): string[] {
  let plain = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’]/g, "'");
  for (const [sign, name] of SPELLED) plain = plain.replace(sign, name);
  return plain.match(RAW) ?? [];
}

/**
 * The terms of one word. A name such as `PlaceSmartOrder`, `NSE_INDEX`, `SL-M` or `bt.walk_forward` gives itself
 * without signs and its parts, so that it is found however it is written.
 */
export function termsOf(raw: string): string[] {
  const word = raw.replace(/'s$/i, "").replaceAll("'", "");
  const dotted = word.split(".").filter(Boolean);
  const out: string[] = [];
  if (dotted.length > 1) out.push(dotted.map((part) => part.replace(/[_-]/g, "")).join(".").toLowerCase());
  for (const part of dotted) {
    const pieces = part.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2").toLowerCase().split(/[_-]+/).filter(Boolean);
    const whole = pieces.join("");
    if (whole.length > 1 || whole === "r") out.push(stem(whole));
    if (pieces.length > 1) for (const piece of pieces) if (piece.length > 1) out.push(stem(piece));
  }
  return out;
}

/** All terms of a text, without the words that say nothing. */
export function terms(text: string): string[] {
  const out: string[] = [];
  for (const word of words(text)) if (!STOP.has(word.toLowerCase())) out.push(...termsOf(word));
  return out;
}

export const isStopWord = (word: string): boolean => STOP.has(word.toLowerCase().replaceAll("'", ""));

export const SHARDS = 512;

/** Terms with the same first three letters share a file, so that misspelled and joined words need no other file. */
export function shardOf(term: string): string {
  let hash = 7;
  for (let i = 0; i < 3 && i < term.length; i++) hash = (hash * 31 + term.charCodeAt(i)) >>> 0;
  return `terms/${hash % SHARDS}.json`;
}
