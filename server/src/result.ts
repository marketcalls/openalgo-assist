import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/** The most characters a tool returns. Long answers cost the user context and hide what matters. */
export const MAX_CHARS = 20_000;

/** Every tool only reads public OpenAlgo knowledge: a closed set, no login, no change anywhere. */
export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/**
 * An object in an output schema whose fields are not listed one by one. Every schema stands in the client's context
 * all the time, and the names of the fields explain themselves in the answer.
 */
export const object = (what: string) => z.record(z.string(), z.unknown()).describe(what);

/** A tool's answer: the object itself, and the same as text for clients that read only text. */
export function answer(value: Record<string, unknown>): CallToolResult {
  return { structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] };
}

/** Cuts at a line end and says so, so that nobody takes a part for the whole. */
export function clip(text: string, max: number, more: string): string {
  if (text.length <= max) return text;
  const note = `\n\n[Cut here: ${more}]`;
  const room = Math.max(0, max - note.length);
  const end = text.lastIndexOf("\n", room);
  return text.slice(0, end > room * 0.6 ? end : room).trimEnd() + note;
}

/** The nearest known names, for "did you mean". */
export function nearest(name: string, known: Iterable<string>, count = 5): string[] {
  const want = simple(name);
  const scored: [number, string][] = [];
  for (const candidate of known) {
    const have = simple(candidate);
    if (!have) continue;
    let score = distance(want, have) / Math.max(want.length, have.length);
    if (want && (have.includes(want) || want.includes(have))) score = Math.min(score, 0.25);
    if (score <= 0.5) scored.push([score, candidate]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).slice(0, count).map(([, n]) => n);
}

/** Lower case letters and digits only: "Place Order", "place_order" and "placeorder" are the same name. */
export function simple(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function distance(a: string, b: string): number {
  if (a.length > 60 || b.length > 60) return Math.max(a.length, b.length);
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}
