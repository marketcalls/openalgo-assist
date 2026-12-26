/** Checks a pasted Flow workflow: first what the importer refuses, then what would silently go wrong in a run. */
import { type Contract, isObject } from "./contract.ts";
import { followPaths, type FlowNode, inOrder, label, readGraph } from "./graph.ts";
import { importErrors, migrate } from "./importer.ts";
import { readJson } from "./json.ts";
import { show } from "./say.ts";
import { findSecrets, isSecretField, SECRET_ADVICE } from "./secrets.ts";
import { checkSettings, type Severity } from "./settings.ts";
import { checkVariables } from "./variables.ts";
import { checkWires, exchangesOf } from "./wires.ts";

export interface Finding {
  severity: Severity;
  /** The node id, or the edge id, or null for the workflow as a whole. */
  node: string | null;
  /** Where to look, such as `nodes[2].data.symbol`. */
  place: string;
  message: string;
  fix: string;
}

export interface Checked {
  imports: boolean;
  findings: Finding[];
  order_nodes: { node: string; type: string }[];
  trigger: string | null;
  exchanges: string[];
  nodes: number;
  edges: number;
  secret_note: string | null;
}

/** Order addresses of the OpenAlgo API. An httpRequest node that calls one sends an order too. */
const ORDER_CALL = /\/(?:(?:place(?:smart|gtt)?order|basketorder|splitorder|options(?:multi)?order|modify(?:gtt)?order|cancel(?:all|gtt)?order|closeposition)\b|strategy\/(?:start|stop|close_all|close_leg)\b|(?:strategy|chartink)\/webhook\/)/i;
/** The address that switches the whole server between sandbox and live mode. */
const MODE_CALL = /\/analyzer\/toggle\b/i;

export function checkWorkflow(text: string, contract: Contract): Checked {
  const found: Finding[] = [];
  const result: Checked = { imports: false, findings: found, order_nodes: [], trigger: null, exchanges: [], nodes: 0, edges: 0, secret_note: null };
  const add = (severity: Severity, node: string | null, place: string, message: string, fix: string) => found.push({ severity, node, place, message, fix });

  let source = text.replace(/^\uFEFF/, "");
  const inside = betweenMarks(source);
  if (inside !== null) {
    source = inside;
    add("note", null, "file", "The JSON stands between ``` marks. They were left out for this check.", "Paste only the JSON into the Import box, without the ``` lines.");
  }
  const read = readJson(source);
  if ("error" in read) {
    const { line, column, message, fix } = read.error;
    if (findSecrets(source).length) result.secret_note = SECRET_ADVICE;
    add("error", null, `line ${line}, column ${column}`, message, fix);
    return result;
  }

  let workflow = read.value;
  const inner = isObject(workflow) && !("nodes" in workflow) ? Object.values(workflow).find((one) => isObject(one) && Array.isArray(one.nodes)) : Array.isArray(workflow) ? workflow.find((one) => isObject(one) && Array.isArray(one.nodes)) : undefined;
  if (inner) add("note", null, "file", "The workflow stands inside another object or list.", "Paste only the inner object that has name, nodes and edges.");
  if (isObject(workflow) && Array.isArray(workflow.nodes)) workflow = { ...workflow, nodes: migrate(workflow.nodes) };

  const problems = importErrors(workflow, contract);
  result.imports = !problems.length;
  const nodes = isObject(workflow) && Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const edges = isObject(workflow) && Array.isArray(workflow.edges) ? workflow.edges : [];
  result.nodes = nodes.length;
  result.edges = edges.length;
  const idOf = (list: unknown[], index: number) => {
    const one = list[index];
    return isObject(one) && typeof one.id === "string" && one.id ? plain(one.id, index) : `number ${index + 1}`;
  };
  for (const { path, message, fix } of problems) {
    const [, list, index] = path.split("/");
    const owner = index === undefined ? null : idOf(list === "nodes" ? nodes : edges, Number(index));
    add("error", owner, place(path), message, fix);
  }

  const graph = readGraph(nodes, edges, contract);
  // OpenAlgo refuses a workflow above its limits. Looking at each node would only cost time.
  const tooLarge = problems.some(({ code }) => code === "too_large");
  const refused = new Set(problems.map((problem) => problem.path));
  const report = (severity: Severity, node: FlowNode, field: string | null, message: string, fix: string) => {
    const path = `/nodes/${node.index}/data${field ? `/${field}` : ""}`;
    if (!refused.has(path)) add(severity, plain(node.id, node.index), field ? place(path) : `nodes[${node.index}]`, message, fix);
  };
  const reportEdge = (severity: Severity, index: number, message: string, fix: string) => add(severity, idOf(edges, index), `edges[${index}]`, message, fix);

  const secrets = [...secretFields(workflow)];
  for (const { path, kind } of secrets) {
    const [, list, index] = path.split("/");
    add("warning", list === "nodes" && index ? idOf(nodes, Number(index)) : null, place(path), `This looks like ${kind}. It is not repeated here.`, "Remove it from the workflow and replace it with a new one; see secret_note. For Slack, Discord, Telegram and WhatsApp messages use the alert nodes: they need no address or token.");
  }
  if (secrets.length || findSecrets(source).length) result.secret_note = SECRET_ADVICE;

  const trigger = graph.find((node) => node.kind === "trigger");
  if (!tooLarge) {
    for (const node of graph) checkSettings(node, contract, report);
    const order = inOrder(graph);
    const paths = order && trigger ? followPaths(order, trigger) : null;
    checkVariables(graph, paths ?? new Map(), contract, report);
    checkWires(graph, paths, contract, report, reportEdge);
  }

  for (const node of graph) {
    if (node.kind === "order") result.order_nodes.push({ node: plain(node.id, node.index), type: node.type });
    else if (node.type === "httpRequest" && typeof node.data.url === "string" && ORDER_CALL.test(node.data.url)) {
      result.order_nodes.push({ node: plain(node.id, node.index), type: node.type });
      report("warning", node, "url", `${label(node)} calls an address that sends or changes orders.`, "Check whether you want this.");
    } else if (node.type === "httpRequest" && typeof node.data.url === "string" && MODE_CALL.test(node.data.url)) {
      report("warning", node, "url", `${label(node)} can switch the whole OpenAlgo server from sandbox (Analyzer) to live mode. Then the orders of every program that uses it are real.`, "Remove this node, and switch the mode yourself in OpenAlgo.");
    }
  }
  result.trigger = trigger?.type ?? null;
  result.exchanges = [...exchangesOf(graph)].filter((exchange) => contract.enums.exchange!.includes(exchange));
  const rank = { error: 0, warning: 1, note: 2 };
  found.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return result;
}

/** What stands between a first line ```json and a last ```, or null when the text has no such marks. */
function betweenMarks(text: string): string | null {
  const whole = text.trim();
  const first = whole.indexOf("\n");
  if (first < 0 || !/^```\w*\s*$/.test(whole.slice(0, Math.min(first, 40))) || !whole.endsWith("```")) return null;
  return whole.slice(first + 1, -3).trim();
}

/** An id as it is, or the number of the node when the id is long or may be a secret. */
const plain = (id: string, index: number): string => (show(id) === `"${id}"` ? id : `number ${index + 1}`);

/** `/nodes/2/data/legs/0/strike` as `nodes[2].data.legs[0].strike`. Names that are not plain words are left out. */
function place(path: string): string {
  let out = "";
  for (const step of path.split("/").slice(1)) {
    if (/^\d+$/.test(step)) out += `[${step}]`;
    else if (/^[A-Za-z_]\w{0,30}$/.test(step)) out += `${out ? "." : ""}${step}`;
    else break;
  }
  return out || "file";
}

/** Texts that look like a key, a password or a token, with their place. */
function* secretFields(value: unknown, path = ""): Generator<{ path: string; kind: string }> {
  if (typeof value === "string") {
    const kind = findSecrets(value)[0]?.kind ?? (isSecretField(path.split("/").at(-1)!, value) ? "a key, a password or a token" : null);
    if (kind) yield { path, kind };
  } else if (Array.isArray(value)) for (const [i, one] of value.entries()) yield* secretFields(one, `${path}/${i}`);
  else if (isObject(value)) for (const [key, one] of Object.entries(value)) yield* secretFields(one, `${path}/${key.replaceAll("/", "")}`);
}
