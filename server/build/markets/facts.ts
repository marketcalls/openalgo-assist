/** How the market rules are written down. `india.ts` and `crypto.ts` never share a fact: the two are not mixed. */
import type { Proof } from "../lib.ts";

export const TOPICS = ["exchanges", "symbol_format", "order_types", "products", "quantity", "sessions", "backtesting"] as const;
export type Topic = (typeof TOPICS)[number];

export interface Fact {
  text: string;
  /** The docs page where a reader finds the subject. */
  page: string;
  proofs: Proof[];
  /** Words in the code of the server that prove the fact as well. The answer names these files. */
  code?: { file: string; quote: string }[];
  /** Set when the fact is only true for this broker. */
  broker?: string;
}

export interface TopicFacts {
  facts: Fact[];
  /** What people ask about this topic and neither the docs nor the code answers. */
  not_documented?: string[];
}

export type MarketFacts = Record<Topic, TopicFacts>;

export const docs = (file: string, quote: string): Proof => ({ source: "docs", file, quote });
export const server = (file: string, quote: string): Proof => ({ source: "server", file, quote });
