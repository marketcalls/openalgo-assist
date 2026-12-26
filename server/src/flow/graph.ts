/** The nodes and wires of a workflow, as far as they are sound, and what follows from the wiring. */
import { type Contract, type Fields, has, isObject, type NodeContract } from "./contract.ts";
import { show } from "./say.ts";

export interface FlowNode {
  index: number;
  id: string;
  type: string;
  kind: NodeContract["kind"];
  contract: NodeContract;
  data: Fields;
  incoming: Edge[];
  outgoing: Edge[];
}

export interface Edge {
  index: number;
  source: FlowNode;
  target: FlowNode;
  /** The result of the source that this edge waits for, or null when it is followed whatever the result. */
  branch: boolean | null;
  /** The branch written on the edge. A gate reads the result itself, so for a gate this decides nothing. */
  handle: boolean | null;
}

/** Nodes of a known type with their edges. Everything else was already refused by the importer check. */
export function readGraph(nodes: unknown[], edges: unknown[], contract: Contract): FlowNode[] {
  const found = new Map<string, FlowNode>();
  nodes.forEach((node, index) => {
    if (!isObject(node) || typeof node.id !== "string" || typeof node.type !== "string" || !isObject(node.data)) return;
    const known = has(contract.types, node.type) ? contract.types[node.type]! : null;
    if (!known || found.has(node.id)) return;
    found.set(node.id, { index, id: node.id, type: node.type, kind: known.kind, contract: known, data: node.data, incoming: [], outgoing: [] });
  });
  edges.forEach((edge, index) => {
    if (!isObject(edge)) return;
    const source = found.get(edge.source as string);
    const target = found.get(edge.target as string);
    if (!source || !target) return;
    const handle = edge.sourceHandle;
    const written = !contract.branching.includes(source.type) ? null : handle === "true" || handle === "yes" ? true : handle === "false" || handle === "no" ? false : null;
    const wire = { index, source, target, branch: target.kind === "gate" ? null : written, handle: written };
    source.outgoing.push(wire);
    target.incoming.push(wire);
  });
  return [...found.values()];
}

/** `"node_2" (getQuote)` for messages. */
export const label = (node: FlowNode): string => `${show(node.id)} (${node.type})`;

/** The nodes in an order where each one comes after all nodes that lead to it. Null when there is a loop. */
export function inOrder(nodes: FlowNode[]): FlowNode[] | null {
  const waiting = new Map(nodes.map((node) => [node, node.incoming.length]));
  const order = nodes.filter((node) => !node.incoming.length);
  for (let i = 0; i < order.length; i++) {
    for (const { target } of order[i]!.outgoing) {
      const left = waiting.get(target)! - 1;
      waiting.set(target, left);
      if (!left) order.push(target);
    }
  }
  return order.length === nodes.length ? order : null;
}

export interface Paths {
  /** All nodes that may run before this one on its way from the trigger. */
  before: Set<FlowNode>;
  /** Branches that every way to this node takes: condition -> true or false. */
  always: Map<FlowNode, boolean>;
  /** Nodes on the longest way, this one included. */
  depth: number;
  /** How often the node may run in one run of the workflow. */
  runs: number;
}

/** With more ways into one node than this, each one counts, whether two of them exclude each other or not. */
const MOST_WAYS = 50;

/** Do two ways need different results of the same condition? */
function opposite(one: Map<FlowNode, boolean>, other: Map<FlowNode, boolean>): boolean {
  for (const [condition, result] of one) if (other.has(condition) && other.get(condition) !== result) return true;
  return false;
}

/** Follows every way from the trigger. `order` comes from `inOrder`. */
export function followPaths(order: FlowNode[], trigger: FlowNode): Map<FlowNode, Paths> {
  const paths = new Map<FlowNode, Paths>([[trigger, { before: new Set(), always: new Map(), depth: 1, runs: 1 }]]);
  for (const node of order) {
    if (node === trigger) continue;
    const ways = node.incoming.filter((edge) => paths.has(edge.source));
    if (!ways.length) continue;
    const before = new Set<FlowNode>();
    let depth = 0;
    let runs = 0;
    let always = null as Map<FlowNode, boolean> | null;
    const taken: Map<FlowNode, boolean>[] = [];
    for (const { source, branch } of ways) {
      const from = paths.get(source)!;
      before.add(source);
      for (const one of from.before) before.add(one);
      depth = Math.max(depth, from.depth + 1);
      const own = new Map(from.always);
      if (branch !== null) own.set(source, branch);
      // Two ways that need opposite results of one condition never both happen.
      const excluded = taken.length < MOST_WAYS && taken.some((other) => opposite(other, own));
      runs = excluded ? Math.max(runs, from.runs) : runs + from.runs;
      taken.push(own);
      always = always === null ? own : new Map([...always].filter(([condition, result]) => own.get(condition) === result));
    }
    // A condition or a gate gives one result in a run, however many ways lead to it.
    const once = node.kind === "condition" || node.kind === "gate";
    paths.set(node, { before, always: always!, depth, runs: once ? 1 : Math.min(runs, 1e6) });
  }
  return paths;
}
