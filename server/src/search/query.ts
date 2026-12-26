/** Answers a question from the index in `data/corpus/`. Reads only the files that hold the question's words. */
import type { Data } from "../data.ts";
import { PER_PAGE, namesFile, type Name } from "./pages.ts";
import { pinsFor } from "./pins.ts";
import { alsoSaid } from "./synonyms.ts";
import { isStopWord, shardOf, terms, termsOf, words } from "./terms.ts";

type Shard = Record<string, number[]>;

/** Longer questions repeat themselves, and each word costs a file. */
const MOST_CHARS = 400;
const MOST_FILES = 20;

/** How much a term counts: as written, a part of a longer name, neighbours as one word, a corrected misspelling, a synonym. */
const WRITTEN = 1;
const PART = 0.4;
const JOINED = 0.5;
const CORRECTED = 0.8;
const SYNONYM = 0.3;

/** A page's points: from its best section, and from all words that it has anywhere. */
const BEST_SECTION = 0.7;
const WHOLE_PAGE = 0.3;

/** Eight SDK pages have the same example. A few of them are enough. */
const MOST_ALIKE = 3;
const SPARE = 5;

/** The best sections for a question, at most one of each page, best first. */
export async function findSections(data: Data, question: string, count: number): Promise<Name[]> {
  const pages = rank(await weigh(data, question));
  const best = [...pages].sort((a, b) => b[1].points - a[1].points || a[0] - b[0]).slice(0, count + SPARE);
  const names = await Promise.all(best.map(async ([page, { section }]) => (await data.need<Name[]>(`corpus/${namesFile(page)}`))[section]!));
  const alike = new Map<string, number>();
  const pins = pinsFor(question.slice(0, MOST_CHARS));
  const first = pins.length ? Object.values(await data.need<Record<string, Name>>("corpus/pins.json")).filter(([id]) => pins.includes(id)).sort((a, b) => pins.indexOf(a[0]) - pins.indexOf(b[0])) : [];
  // A page whose whole title was asked for comes before pages that only speak of it.
  const asked = terms(question).sort().join(" ");
  const whole = names.filter(([id, title]) => !id.includes("#") && asked && terms(title.replace(/\s*\([^)]*\)$/, "")).sort().join(" ") === asked);
  const onTop = new Set(first.map(([id]) => id.split("#")[0]));
  const rest = [...whole, ...names.filter((name) => !whole.includes(name))].filter(([id]) => !onTop.has(id.split("#")[0]!));
  return [...first, ...rest]
    .filter(([id]) => {
      const part = id.split("#")[1];
      if (!part) return true;
      alike.set(part, (alike.get(part) ?? 0) + 1);
      return alike.get(part)! <= MOST_ALIKE;
    })
    .slice(0, count);
}

/** The posting lists for the question's words, each with its weight. */
async function weigh(data: Data, question: string): Promise<[list: number[], weight: number][]> {
  const said = words(question.slice(0, MOST_CHARS));
  const kept = said.filter((word) => !isStopWord(word));
  const weights = new Map<string, number>();
  const add = (term: string, weight: number) => weights.set(term, Math.max(weight, weights.get(term) ?? 0));

  const whole: string[] = [];
  for (const word of kept) {
    const [first, ...rest] = termsOf(word);
    if (!first) continue;
    whole.push(first);
    add(first, WRITTEN);
    for (const part of rest) add(part, PART);
  }
  // "place smart order" and "option chain" are also written as one word. The same file holds both forms.
  const joined = new Map<string, string>();
  for (let from = 0; from < kept.length; from++) {
    if (kept[from]!.length < 3) continue;
    for (const size of [2, 3]) {
      if (from + size > kept.length) break;
      const term = termsOf(kept.slice(from, from + size).join("").toLowerCase())[0];
      if (term) joined.set(term, shardOf(term));
    }
  }
  for (const word of alsoSaid(said.map((w) => w.toLowerCase().replace(/[-_]/g, "")))) for (const term of termsOf(word).slice(0, 1)) add(term, SYNONYM);

  const files = [...new Set([...weights.keys()].map(shardOf))].slice(0, MOST_FILES);
  const shards = new Map(await Promise.all(files.map(async (file): Promise<[string, Shard]> => [file, (await data.json<Shard>(`corpus/${file}`)) ?? {}])));

  const lists: [number[], number][] = [];
  for (const [term, weight] of weights) {
    const shard = shards.get(shardOf(term));
    if (!shard) continue;
    if (shard[term]) lists.push([shard[term], weight]);
    else if (whole.includes(term)) {
      const near = corrected(term, shard);
      if (near) lists.push([near, weight * CORRECTED]);
    }
  }
  for (const [term, file] of joined) {
    const list = shards.get(file)?.[term];
    if (list && !weights.has(term)) lists.push([list, JOINED]);
  }
  return lists;
}

function rank(lists: [number[], number][]): Map<number, { points: number; section: number }> {
  const sections = new Map<number, number>();
  const pages = new Map<number, { points: number; section: number }>();
  for (const [list, weight] of lists) {
    // The list is in the order of the section numbers, so a page's sections stand together.
    for (let i = 0; i < list.length; ) {
      const page = Math.floor(list[i]! / PER_PAGE);
      let most = 0;
      for (; i < list.length && Math.floor(list[i]! / PER_PAGE) === page; i += 2) {
        const points = list[i + 1]! * weight;
        sections.set(list[i]!, (sections.get(list[i]!) ?? 0) + points);
        if (points > most) most = points;
      }
      const sum = pages.get(page);
      if (sum) sum.points += most * WHOLE_PAGE;
      else pages.set(page, { points: most * WHOLE_PAGE, section: 0 });
    }
  }
  const best = new Map<number, number>();
  for (const [number, points] of sections) {
    const page = Math.floor(number / PER_PAGE);
    if (points > (best.get(page) ?? 0)) {
      best.set(page, points);
      pages.get(page)!.section = number % PER_PAGE;
    }
  }
  for (const [page, points] of best) pages.get(page)!.points += points * BEST_SECTION;
  return pages;
}

/** The posting list of the most common term that is one or two letters away from a word that no page has. */
function corrected(word: string, shard: Shard): number[] | null {
  if (word.length < 4 || /\d/.test(word)) return null;
  const allowed = word.length >= 7 ? 2 : 1;
  let best: number[] | null = null;
  let bestSteps = allowed + 1;
  for (const term in shard) {
    if (term.slice(0, 2) !== word.slice(0, 2) || Math.abs(term.length - word.length) > allowed) continue;
    const steps = distance(word, term, allowed);
    if (steps < bestSteps || (steps === bestSteps && best && shard[term]!.length > best.length)) {
      bestSteps = steps;
      best = shard[term]!;
    }
  }
  return best;
}

/** Letters to change, add, take away or swap with their neighbour. Gives up above `most`. */
function distance(a: string, b: string, most: number): number {
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let steps = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) steps = Math.min(steps, before[j - 2]! + 1);
      next[j] = steps;
    }
    if (Math.min(...next) > most) return most + 1;
    before = row;
    row = next;
  }
  return row[b.length]!;
}
