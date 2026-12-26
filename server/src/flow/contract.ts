/** The shapes shared by the Flow checks. */

/** `data/flow/contract.json`: what the validator, the executor and the editor of the OpenAlgo server know. */
export interface Contract {
  types: Record<string, NodeContract>;
  triggers: string[];
  branching: string[];
  gates: string[];
  orders: string[];
  decorative: string[];
  /** Price alert conditions, with the fields each one needs. */
  conditions: Record<string, string[]>;
  condition_aliases: Record<string, string>;
  enums: Record<string, string[]>;
  priced: string[];
  positive: string[];
  statuses: string[];
  http_methods: string[];
  http_timeout: [number, number];
  expiry_types: string[];
  leg_fields: string[];
  price_fields: string[];
  operators: string[];
  builtins: string[];
  indicators: Record<string, { lines: number; params: string[] }>;
  intervals: string[];
  limits: { nodes: number; edges: number; depth: number; visits: number; delay: number; wait: number };
}

export interface NodeContract {
  kind: "trigger" | "gate" | "condition" | "order" | "action";
  required: string[];
  fields: string[];
  /** What `outputVariable` receives. Missing when the node stores nothing. See `Shape`. */
  result?: Shape;
  values?: Record<string, string[]>;
  ignored?: Record<string, string>;
}

/** 0 is one value, 1 is "not described", a list has one shape for all its items, and the key "..." means more keys. */
export type Shape = 0 | 1 | [Shape] | { [key: string]: Shape };

export interface Problem {
  /** Where: `/nodes/2/data/symbol`, as the importer writes it. */
  path: string;
  code: string;
  message: string;
  fix: string;
}

export type Fields = Record<string, unknown>;

export const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
export const has = (object: object, key: string): boolean => Object.hasOwn(object, key);
export const isBlank = (value: unknown): boolean => value === undefined || value === null || (typeof value === "string" && !value.trim());
export const hasVariable = (value: unknown): boolean => typeof value === "string" && value.includes("{{");

/** Python's `float()`: null when it would fail. `true` counts as 1, as in Python. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (/^[+-]?(?:\d+(?:_\d+)*(?:\.(?:\d+(?:_\d+)*)?)?|\.\d+(?:_\d+)*)(?:e[+-]?\d+(?:_\d+)*)?$/.test(text)) return Number(text.replaceAll("_", ""));
  if (/^[+-]?(?:inf|infinity)$/.test(text)) return text.startsWith("-") ? -Infinity : Infinity;
  return /^[+-]?nan$/.test(text) ? NaN : null;
}

/** A number above 0, or null. */
export function positive(value: unknown): number | null {
  const number = typeof value === "boolean" ? null : toNumber(value);
  return number !== null && Number.isFinite(number) && number > 0 ? number : null;
}
