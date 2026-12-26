/** {{variables}}: does something set them before they are read, and does the path exist in the result? */
import { type Contract, type Fields, has, hasVariable, isBlank, isObject, type Shape } from "./contract.ts";
import { type FlowNode, label, type Paths } from "./graph.ts";
import { meant, show } from "./say.ts";
import { FLAG_AS_NUMBER, NOT_REPLACED, NUMBERS, OPEN_GUARD, type Report } from "./settings.ts";

const TOKEN = /\{\{([^{}]+)\}\}/g;
/** For this many variables the nearest name is looked up. There can be 500 long names, and comparing them takes time. */
const MOST_HINTS = 10;
/** Fields for people. The run never fills in variables there. */
const NOT_READ = ["label", "notes", "description", "strategyTag", "basketName", "outputVariable"];
/** A stream node without outputVariable stores the plain value under this name. */
const STREAMS: Record<string, string> = { subscribeLtp: "ltp", subscribeQuote: "quote", subscribeDepth: "depth" };

/** Results that are true or false. No node can compare or calculate with them. */
const FLAG = /^(?:is_\w+|condition_met)$/;

/** What {{webhook...}} holds after each trigger. A webhook has whatever the sender put into it. */
const PAYLOADS: Record<string, Shape> = {
  webhookTrigger: 1,
  priceAlert: { trigger_type: 0, trigger_price: 0, triggered_at: 0 },
  orderUpdateTrigger: { trigger_type: 0, orderid: 0, symbol: 0, exchange: 0, order_status: 0, filled_quantity: 0, average_price: 0, rejection_reason: 0, triggered_at: 0 },
};

interface Source {
  node: FlowNode;
  shape: Shape;
}

export function checkVariables(nodes: FlowNode[], paths: Map<FlowNode, Paths>, contract: Contract, report: Report): void {
  const sources = new Map<string, Source[]>();
  for (const node of nodes) {
    const made = produced(node, contract);
    if (!made) continue;
    const { name, field, shape } = made;
    if (/[.[\]{}]/.test(name)) report("warning", node, field, `${show(name)} cannot be read later: a name has no dots, brackets or braces.`, "Use letters, digits and _ only.");
    else if (contract.builtins.includes(name)) report("warning", node, field, `{{${name}}} is a built-in value, so later nodes read that and not the result of this node.`, "Choose another name.");
    sources.set(name, [...(sources.get(name) ?? []), { node, shape }]);
  }

  const trigger = nodes.find((node) => node.kind === "trigger");
  const payload = trigger && has(PAYLOADS, trigger.type) ? PAYLOADS[trigger.type]! : null;
  const names = [...sources.keys(), ...contract.builtins, ...(payload === null ? [] : ["webhook"])];
  let hints = 0;
  const nearest = (name: string, known: string[]) => (hints++ < MOST_HINTS ? meant(name, known) : "");

  for (const node of nodes) {
    if (node.kind === "trigger") continue;
    const before = paths.get(node)?.before;
    const seen = new Set<string>();
    if (node.type === "variable" && typeof node.data.sourceVariable === "string" && !hasVariable(node.data.sourceVariable)) {
      const name = node.data.sourceVariable.trim();
      const known = [...sources.keys(), ...(payload === null ? [] : ["webhook"])];
      if (name && !known.includes(name) && ["get", "stringify"].includes(node.data.operation as string)) {
        const root = name.split(/[.[]/)[0]!;
        report("warning", node, "sourceVariable", `No node sets ${show(name)}, so this node fails.`, root !== name && known.includes(root) ? `Write only the name ${show(root)} here, and the rest in jsonPath.` : `${nearest(name, known)}Write the outputVariable of an earlier node.`);
      }
    }

    for (const [field, value] of texts(node.data)) {
      const top = field.split("/")[0]!;
      if (NOT_READ.includes(top) || NOT_REPLACED[node.type]?.includes(top) || !node.contract.fields.includes(top)) continue;
      for (const [token, inside] of value.matchAll(TOKEN)) {
        const path = inside!.trim();
        if (seen.has(`${field} ${path}`)) continue;
        seen.add(`${field} ${path}`);
        if (contract.builtins.includes(path)) continue;
        const [root, ...rest] = segments(path);
        const read = show(token.replace(/\s+/g, " "));
        if (root === undefined) continue;
        if (/\[\s*-\s*\d+\s*\]/.test(path)) {
          report("warning", node, field, `${read} counts from the end of a list. Flow only counts from the start, so ${effect(node, field)}`, "Use a number of 0 or more. An indicator node gives the last value as latest and the one before as previous.");
          continue;
        }
        // A hyphen may be part of a name, such as {{webhook.order-id}}.
        if ((/[-+*/()<>=]/.test(root) && !sources.has(root)) || rest.some((step) => /[+*/()<>=]|\s-|-\s/.test(step))) {
          report("warning", node, field, `Nothing can be calculated or compared inside {{ }}, so ${effect(node, field)}`, "Use a mathExpression node to calculate and a varCondition node to compare.");
          continue;
        }
        const found = sources.get(root) ?? [];
        if (root === "webhook" && payload !== null) {
          if (payload !== 1) checkPath(node, field, read, root, rest, [payload], `the trigger ${trigger!.type}`, report);
          continue;
        }
        if (!found.length) {
          const why =
            root === "webhook" ? `${read} is empty here: only a webhookTrigger, a priceAlert or an orderUpdateTrigger fills webhook, so ${effect(node, field)}`
            : contract.builtins.includes(root) && rest.length ? `${show(root)} is a built-in value without parts, so ${effect(node, field)}`
            : `No node sets ${read}, so ${effect(node, field)}`;
          const fix =
            root === "webhook" ? "Read the value from a node of this workflow, or use a webhookTrigger."
            : `${nearest(root, names)}Set outputVariable on the node that gets the value, and use the same name here.`;
          report("warning", node, field, why, fix);
          continue;
        }
        const early = before ? found.filter((one) => before.has(one.node)) : found;
        if (!early.length) {
          const self = found.some((one) => one.node === node);
          report("warning", node, field, self ? `${read} is the result of this same node, so it is not there yet, and ${effect(node, field)}` : `${read} is set by ${label(found[0]!.node)}, which does not come before this node on the wires, so it may be empty here.`, "Connect the node that sets it before this one.");
          continue;
        }
        const from = early.at(-1)!;
        checkPath(node, field, read, root, rest, early.map((one) => one.shape), label(from.node), report);
        // The expiry node answers 04-AUG-26, as the API does, and no option node takes the dashes out.
        if (/(?:^|\/)expiry(?:Date|Type)?$/.test(field) && node.type !== "expiry" && isDashed(from.node, sources)) {
          report("warning", node, field, `${read} is a date with dashes, such as 04-AUG-26. This node reads only 04AUG26, so it fails.`, node.kind === "order" ? "Use expiryType, such as current_week, or write the date yourself." : "Write the date yourself, such as 04AUG26, or keep a list of dates: get_flow_nodes with node expiry shows how.");
          continue;
        }
        const last = early.map((one) => walk(one.shape, rest)).find((shape) => shape !== undefined);
        const whole = value.trim() === token;
        if (last !== undefined && last !== 0 && last !== 1 && needsOneValue(node, field, whole)) {
          const example = findPath(from.shape, ["value", "ltp", "close", "orderid", "out0"]);
          report("warning", node, field, `${read} is a whole ${Array.isArray(last) ? "list" : "object"}, not one value, so ${effect(node, field)}`, example ? `Name one value, such as {{${root}${example}}}.` : "Name one value inside it.");
        } else if (last === 0 && node.type !== "fundCheck" && FLAG.test(rest.at(-1) ?? "") && needsOneValue(node, field, whole) && node.kind !== "order") {
          report("warning", node, field, `${read} is true or false, not a number, so ${effect(node, field)}`, FLAG_AS_NUMBER);
        } else if (node.type === "indicator" && field === "sourceSeries" && last !== undefined && last !== 1 && !Array.isArray(last)) {
          report("warning", node, field, `sourceSeries needs a list, and ${read} is not one, so the node fails.`, from.node.type === "indicator" ? `Use {{${root}.series}}.` : `Use the list of a history node, such as {{h.data}}.`);
        }
      }
    }
  }
}

/** Whether a node passes on a date of the expiry node as it is, also through variable nodes. JSON is not followed: a list of dates in it can take the dashes out. */
function isDashed(node: FlowNode, sources: Map<string, Source[]>, seen = new Set<FlowNode>()): boolean {
  if (node.type === "expiry") return true;
  if (node.type !== "variable" || seen.has(node)) return false;
  seen.add(node);
  const { operation = "set", value, sourceVariable } = node.data;
  const text = typeof value === "string" ? value.trim() : "";
  const names =
    operation === "get" ? [typeof sourceVariable === "string" ? sourceVariable.trim() : ""]
    : (operation === "set" || operation === "append") && !/^(?:\[|\{(?!\{))/.test(text) ? [...text.matchAll(TOKEN)].map((match) => segments(match[1]!.trim())[0] ?? "")
    : [];
  return names.some((name) => sources.get(name)?.some((one) => isDashed(one.node, sources, seen)));
}

/** The name a node sets, and what it holds. */
function produced(node: FlowNode, contract: Contract): { name: string; field: string; shape: Shape } | null {
  const { type, data } = node;
  if (type === "variable") {
    const name = isBlank(data.variableName) ? data.name : data.variableName;
    return typeof name === "string" && name.trim() ? { name, field: "variableName", shape: 1 } : null;
  }
  if (node.contract.result === undefined) return null;
  const given = data.outputVariable;
  if (typeof given === "string" && given.trim()) return { name: given.trim(), field: "outputVariable", shape: type === "indicator" ? indicatorShape(data, contract) : node.contract.result };
  if (has(data, "outputVariable")) return null;
  if (type === "mathExpression") return { name: "result", field: "outputVariable", shape: 0 };
  return has(STREAMS, type) ? { name: STREAMS[type]!, field: "outputVariable", shape: type === "subscribeLtp" ? 0 : 1 } : null;
}

/** One line is `value`, several lines are `out0`, `out1` and so on. */
function indicatorShape(data: Fields, contract: Contract): Shape {
  const name = typeof data.indicatorName === "string" ? data.indicatorName.trim().toLowerCase() : "";
  if (!has(contract.indicators, name)) return 1;
  const { lines } = contract.indicators[name]!;
  const row: Shape = lines === 1 ? { value: 0 } : Object.fromEntries(Array.from({ length: lines }, (_, i) => [`out${i}`, 0 as Shape]));
  return { status: 0, indicator: 0, nested: 0, inputs: 1, params: 1, outputs: [0], latest: row, previous: row, at_offset: row, series: [row], offset_bars: 0, bars_used: 0 };
}

/** All texts below `data`, with their place: `legs/0/quantity`. */
function* texts(value: unknown, at = ""): Generator<[string, string]> {
  if (typeof value === "string") {
    if (value.includes("{{")) yield [at, value];
  } else if (Array.isArray(value)) for (const [i, one] of value.entries()) yield* texts(one, `${at}/${i}`);
  else if (isObject(value)) for (const [key, one] of Object.entries(value)) yield* texts(one, at ? `${at}/${key}` : key);
}

/** `a.b[0].c` as the executor reads it: names, and numbers for places in a list. */
function segments(path: string): string[] {
  return [...path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map((match) => (match[1] !== undefined ? match[1] : `[${match[2]}]`));
}

/** The shape at the end of a path: undefined when the path does not exist. */
function walk(shape: Shape, path: string[]): Shape | undefined {
  for (const step of path) {
    if (shape === 1) return 1;
    if (shape === 0) return undefined;
    if (Array.isArray(shape)) {
      if (!step.startsWith("[")) return undefined;
      shape = shape[0];
    } else if (has(shape, step)) shape = shape[step]!;
    else return has(shape, "...") ? 1 : undefined;
  }
  return shape;
}

function checkPath(node: FlowNode, field: string, read: string, root: string, path: string[], shapes: Shape[], from: string, report: Report): void {
  if (shapes.some((shape) => walk(shape, path) !== undefined)) return;
  const shape = shapes.at(-1)!;
  const last = path.filter((step) => !step.startsWith("[")).at(-1) ?? "";
  // An indicator with several lines has no `value`; its first line is the usual one.
  const near = findPath(shape, [last, last.replace(/^value$/, "out0")], path);
  let known = path.length;
  while (walk(shape, path.slice(0, known)) === undefined) known--;
  const parent = walk(shape, path.slice(0, known));
  const parts = isObject(parent) ? Object.keys(parent).filter((key) => key !== "...").slice(0, 20).join(", ") : "";
  const at = [root, ...path.slice(0, known)].join(".").replaceAll(".[", "[");
  const fix = near ? `Use {{${root}${near}}}.` : parts ? `${at} has: ${parts}.` : Array.isArray(parent) ? `${at} is a list; read one row with ${at}[0].` : `Read {{${at}}} without a path.`;
  report("warning", node, field, `The result of ${from} has no ${read}, so ${effect(node, field)}`, fix);
}

/** The path to the first key with one of these names, such as `.data.ltp`. Paths close to `like` come first. */
function findPath(shape: Shape, names: string[], like: string[] = []): string | null {
  const queue: [Shape, string][] = [[shape, ""]];
  const found: string[] = [];
  for (let i = 0; i < queue.length && i < 400; i++) {
    const [one, path] = queue[i]!;
    if (Array.isArray(one)) queue.push([one[0], `${path}[0]`]);
    else if (isObject(one)) {
      for (const [key, below] of Object.entries(one)) {
        if (names.includes(key)) found.push(`${path}.${key}`);
        queue.push([below as Shape, `${path}.${key}`]);
      }
    }
  }
  return found.sort((a, b) => like.filter((step) => b.includes(step)).length - like.filter((step) => a.includes(step)).length)[0] ?? null;
}

/** Fields that need a number or a single text, not a whole object. */
function needsOneValue(node: FlowNode, field: string, whole: boolean): boolean {
  if (node.type === "varCondition" || node.type === "priceCondition" || node.type === "mathExpression") return true;
  if (node.kind !== "order") return false;
  return !whole || !["orders", "legs", "orderLegs"].includes(field);
}

/** What a variable without a value does in this node. */
function effect(node: FlowNode, field: string): string {
  if (node.type === "fundCheck") return `${OPEN_GUARD}.`;
  if (NUMBERS[node.type]?.includes(field)) return "the run uses the default.";
  if (node.kind === "order") return "the order is not sent and the run fails.";
  if (node.kind === "condition") return "the node fails and takes neither branch.";
  if (node.type === "mathExpression") return "the calculation fails.";
  return "the braces stay in the text as they are.";
}
