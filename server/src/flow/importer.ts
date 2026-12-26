/**
 * What OpenAlgo's importer refuses. A port of `migrate_legacy_node_data` and `validate_workflow` of
 * `services/flow_workflow_validator.py`: the same paths and codes, in other words. `test/fixtures/flow/` holds
 * workflows with the answers of the Python code.
 */
import { type Contract, type Fields, has, hasVariable, isBlank, isObject, positive, type Problem, toNumber } from "./contract.ts";
import { aNode, meant, options, show, upperFirst } from "./say.ts";

const OFFSET = /^(?:ATM|(?:ITM|OTM)(?:[1-9]|[1-4]\d|50))$/;
const EXPIRY = /^\d{2}[A-Z]{3}\d{2}$/;
const HANDLES = ["true", "false", "yes", "no"];
/** For this many errors the nearest id is looked up. There can be 500 long ids, and comparing them takes time. */
const MOST_HINTS = 10;

/** The value of a field, or `other` when the field is absent. */
const get = (data: Fields, key: string, other?: unknown): unknown => (has(data, key) ? data[key] : other);

/** Upgrades fields of old exports before the check, as the importer does. */
export function migrate(nodes: unknown[]): unknown[] {
  return nodes.map((node) => {
    if (!isObject(node) || !isObject(node.data)) return node;
    const data = { ...node.data };
    const operator = String(data.operator || "").trim().toLowerCase();
    const move = (from: string, to: string) => {
      data[to] = data[from];
      delete data[from];
    };
    if (node.type === "fundCheck" && !has(data, "minAvailable") && has(data, "threshold")) {
      if (["", "gt", "gte", "ge", ">", ">="].includes(operator) && (operator || !data.operator)) {
        move("threshold", "minAvailable");
        delete data.operator;
      }
    } else if (node.type === "positionCheck" && !has(data, "condition") && has(data, "operator")) {
      const condition = ["gt", ">", "gte", "ge", ">="].includes(operator) ? "quantity_above" : ["lt", "<", "lte", "le", "<="].includes(operator) ? "quantity_below" : null;
      if (condition) {
        data.condition = condition;
        delete data.operator;
      }
    } else if (node.type === "priceCondition" && !has(data, "value") && has(data, "threshold")) {
      move("threshold", "value");
    }
    return { ...node, data };
  });
}

export function importErrors(workflow: unknown, contract: Contract): Problem[] {
  const problems: Problem[] = [];
  const add = (path: string, code: string, message: string, fix: string) => problems.push({ path, code, message, fix });

  if (!isObject(workflow)) {
    add("/", "invalid_type", "A workflow must be one JSON object.", "Start with { and give it name, nodes and edges.");
    return problems;
  }
  if (typeof workflow.name !== "string" || !workflow.name.trim()) {
    add("/name", "required", "The workflow has no name.", 'Add "name" with a short text.');
  }
  const list = (key: "nodes" | "edges"): unknown[] => {
    const value = workflow[key];
    if (Array.isArray(value)) return value;
    add(`/${key}`, "required", `The workflow has no list of ${key}.`, `Add "${key}": [ ... ].`);
    return [];
  };
  const nodes = list("nodes");
  const edges = list("edges");
  const { limits } = contract;
  if (nodes.length > limits.nodes) add("/nodes", "too_large", `The workflow has ${nodes.length} nodes; at most ${limits.nodes} are allowed.`, "Split it into several workflows.");
  if (edges.length > limits.edges) add("/edges", "too_large", `The workflow has ${edges.length} edges; at most ${limits.edges} are allowed.`, "Split it into several workflows.");
  if (problems.some(({ code }) => code === "too_large")) return problems;

  const ids = new Set<string>();
  const triggers: string[] = [];
  nodes.forEach((node, i) => {
    const base = `/nodes/${i}`;
    if (!isObject(node)) {
      add(base, "invalid_type", "A node must be an object.", "Give it id, type, position and data.");
      return;
    }
    const { id, type, data, position } = node;
    if (typeof id !== "string" || !id.trim()) add(`${base}/id`, "required", "The node has no id. An id must be a text.", 'Add for example "id": "node_1".');
    else if (ids.has(id)) add(`${base}/id`, "duplicate", `Two nodes have the id ${show(id)}.`, "Give each node its own id and correct the edges.");
    else ids.add(id);

    if (typeof type !== "string" || !type) add(`${base}/type`, "required", "The node has no type.", "Add one of the node types; get_flow_nodes lists them.");
    else if (!has(contract.types, type)) {
      add(`${base}/type`, "unknown_node_type", `${show(type)} is not a Flow node type.`, `${meant(type, Object.keys(contract.types))}Node types are fixed and case-sensitive; get_flow_nodes lists them.`);
    } else if (contract.triggers.includes(type)) triggers.push(String(id));

    if (isObject(data) && typeof type === "string") {
      problems.push(...valueErrors(base, type, data, contract));
      if (type === "margin") problems.push(...marginErrors(base, data, contract));
      else if (type === "optionsMultiOrder") problems.push(...multiErrors(base, data, contract));
      problems.push(...missingErrors(base, type, data, contract));
    }
    if (!isObject(data)) add(`${base}/data`, "required", "The node has no data object.", 'Add "data": { ... }. It may be empty for a node without fields.');

    if (!isObject(position)) add(`${base}/position`, "required", "The node has no position.", 'Add for example "position": {"x": 0, "y": 100}.');
    else {
      for (const axis of ["x", "y"]) {
        if (typeof position[axis] !== "number") add(`${base}/position/${axis}`, "invalid_type", `position.${axis} must be a number.`, "Write it without quotes.");
      }
    }
  });

  const edgeIds = new Set<string>();
  edges.forEach((edge, i) => {
    const base = `/edges/${i}`;
    if (!isObject(edge)) {
      add(base, "invalid_type", "An edge must be an object.", "Give it id, source and target.");
      return;
    }
    const { id } = edge;
    if (typeof id !== "string" || !id.trim()) add(`${base}/id`, "required", "The edge has no id. An id must be a text.", 'Add for example "id": "edge-1".');
    else if (edgeIds.has(id)) add(`${base}/id`, "duplicate", `Two edges have the id ${show(id)}.`, "Give each edge its own id.");
    else edgeIds.add(id);
    for (const end of ["source", "target"]) {
      const value = edge[end];
      if (typeof value !== "string" || !value) add(`${base}/${end}`, "required", `The edge has no ${end}.`, `Set "${end}" to the id of a node.`);
      else if (ids.size && !ids.has(value)) add(`${base}/${end}`, "dangling_edge", `The ${end} ${show(value)} is not the id of a node.`, `${problems.length < MOST_HINTS ? meant(value, ids) : ""}Use the exact id of a node.`);
    }
  });

  const typeOf = new Map<unknown, unknown>();
  for (const node of nodes) if (isObject(node) && typeof node.id === "string") typeOf.set(node.id, node.type);
  edges.forEach((edge, i) => {
    if (!isObject(edge)) return;
    const handle = edge.sourceHandle;
    if (handle === undefined || handle === null || handle === "") return;
    const type = typeOf.get(edge.source);
    if (typeof type === "string" && contract.branching.includes(type)) {
      if (typeof handle !== "string" || !HANDLES.includes(handle)) {
        add(`/edges/${i}/sourceHandle`, "invalid_source_handle", `${show(handle)} is not a branch of ${aNode(type)}.`, 'Use the text "true" or "false".');
      }
    } else if (type) {
      add(`/edges/${i}/sourceHandle`, "invalid_source_handle", `${upperFirst(aNode(show(type).replaceAll('"', "")))} has only one output, so its edge takes no sourceHandle.`, "Remove sourceHandle from this edge.");
    }
  });

  const slots = new Map<unknown, number>();
  for (const node of nodes) {
    if (isObject(node) && (node.type === "andGate" || node.type === "orGate") && isObject(node.data)) slots.set(node.id, slotCount(node.data.inputCount));
  }
  edges.forEach((edge, i) => {
    if (!isObject(edge)) return;
    const handle = edge.targetHandle;
    if (handle === undefined || handle === null || handle === "") return;
    const count = slots.get(edge.target);
    const slot = typeof handle === "string" ? /^input-(\d+)$/.exec(handle) : null;
    if (count === undefined) {
      if (slot) add(`/edges/${i}/targetHandle`, "invalid_target_handle", `Only andGate and orGate have numbered inputs; the target of this edge has no ${show(handle)}.`, "Remove targetHandle from this edge.");
    } else if (!slot || Number(slot[1]) >= count) {
      add(
        `/edges/${i}/targetHandle`,
        "invalid_target_handle",
        `${show(handle)} is not an input of this gate. It has ${count} input${count === 1 ? "" : "s"}, numbered from "input-0".`,
        "Use one of its inputs, or raise inputCount of the gate.",
      );
    }
  });

  const known = options(contract.triggers);
  if (!nodes.length) add("/nodes", "no_trigger", "The workflow has no nodes.", `Start with a trigger: ${known}.`);
  else if (!triggers.length) add("/nodes", "no_trigger", "The workflow has no trigger, so it can never start.", `Add exactly one of ${known}. httpRequest is not a trigger.`);
  else if (triggers.length > 1) add("/nodes", "multiple_triggers", `The workflow has ${triggers.length} triggers; exactly one is allowed.`, "Keep one trigger and make a second workflow for the other.");

  if (!problems.length) problems.push(...graphErrors(nodes as Fields[], edges as Fields[], ids, triggers, contract));
  return problems;
}

/** Python's `int()` with the limits of the validator: 2 when it cannot be read, and at least 1. */
function slotCount(value: unknown): number {
  if (value === undefined || value === null || value === "") return 2;
  if (typeof value === "string" && !/^\s*[+-]?\d+(?:_\d+)*\s*$/.test(value)) return 2;
  const number = toNumber(value);
  return number === null || !Number.isFinite(number) ? 2 : Math.max(Math.trunc(number), 1);
}

/** Constants and numbers that are wrong whatever else is there. A text with a {{variable}} is only known at run time. */
function valueErrors(base: string, type: string, data: Fields, contract: Contract): Problem[] {
  const found: Problem[] = [];
  const add = (field: string, code: string, message: string, fix: string) => found.push({ path: `${base}/data/${field}`, code, message, fix });

  for (const field of ["exchange", "action", "product", "priceType", "pricetype", "operation"]) {
    if (!has(data, field)) continue;
    const value = data[field];
    const allowed = contract.enums[field]!;
    if (hasVariable(value) || (typeof value === "string" && !value.trim() && field !== "operation")) continue;
    if (typeof value !== "string" || !allowed.includes(field === "operation" ? value : value.trim().toUpperCase())) {
      add(field, "invalid_constant", `${show(value)} is not a valid ${field}.`, `${meant(value, allowed)}Use ${options(allowed)}.`);
    }
  }

  for (const field of contract.positive) {
    if (!has(data, field)) continue;
    const value = data[field];
    if (hasVariable(value) || (typeof value === "string" && !value.trim())) continue;
    const zero = type === "smartOrder" && field === "quantity" && typeof value !== "boolean" && toNumber(value) === 0;
    if (!zero && positive(value) === null) {
      add(field, "invalid_quantity", `${field} must be a number above 0; ${show(value)} is not.`, type === "smartOrder" ? "Use a number of 0 or more. 0 means: let positionSize decide." : "Use a whole number of 1 or more.");
    }
  }

  if (contract.priced.includes(type)) found.push(...priceErrors(`${base}/data`, data, "priceType", "triggerPrice"));

  if (type === "indicator" && !isNull(data.params) && typeof data.params !== "string") {
    add("params", "invalid_params", "params must be a text that holds JSON, not a JSON object.", 'Write it in quotes: "params": "{\\"period\\": 14}".');
  }

  if (type === "orderUpdateTrigger") {
    for (const field of ["orderId", "symbol"]) {
      if (!isNull(data[field]) && typeof data[field] !== "string") add(field, "invalid_type", `${field} must be a text.`, "Put it in quotes.");
    }
    const status = get(data, "status", "complete");
    if (!contract.statuses.includes(String(status || "").trim().toLowerCase().replaceAll("_", " "))) {
      add("status", "invalid_status", `${show(status)} is not an order status this trigger knows.`, `Use ${options(contract.statuses)}.`);
    }
  }

  if (type === "httpRequest") {
    const { method, headers, timeout } = data;
    if (typeof method === "string" && method.trim() && !hasVariable(method) && !contract.http_methods.includes(method.trim().toUpperCase())) {
      add("method", "invalid_method", `${show(method)} is not a method this node can send.`, `Use ${options(contract.http_methods)}.`);
    }
    if (typeof headers === "string" && headers.trim() && !hasVariable(headers) && !isObject(parse(headers))) {
      add("headers", "invalid_headers", "headers must be a text that holds one JSON object.", 'Write for example "headers": "{\\"Content-Type\\": \\"application/json\\"}".');
    }
    const [low, high] = contract.http_timeout;
    if (!isNull(timeout) && !hasVariable(timeout)) {
      const number = toNumber(timeout);
      if (number === null || number < low || number > high) add("timeout", "invalid_timeout", `timeout is in milliseconds and must be from ${low} to ${high}.`, "30 seconds are 30000.");
    }
  }
  return found;
}

const isNull = (value: unknown): value is undefined | null => value === undefined || value === null;

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** LIMIT and SL need a price, SL and SL-M a trigger price. `base` is the path of the object that holds them. */
function priceErrors(base: string, data: Fields, typeKey: string, triggerKey: string): Problem[] {
  const type = data[typeKey];
  if (typeof type !== "string" || hasVariable(type)) return [];
  const kind = type.trim().toUpperCase();
  const found: Problem[] = [];
  for (const [field, kinds] of [["price", ["LIMIT", "SL"]], [triggerKey, ["SL", "SL-M"]]] as const) {
    if (!kinds.includes(kind as never) || hasVariable(data[field])) continue;
    if (isBlank(data[field])) found.push({ path: `${base}/${field}`, code: "missing_price", message: `An order of type ${kind} needs ${field}.`, fix: `Add ${field} with a price above 0.` });
    else if (positive(data[field]) === null) {
      found.push({ path: `${base}/${field}`, code: "invalid_price", message: `An order of type ${kind} needs a ${field} above 0; ${show(data[field])} is not.`, fix: `Set ${field} to a price, or use priceType MARKET.` });
    }
  }
  return found;
}

/** One leg of a margin basket or of a custom options strategy. */
function legErrors(base: string, leg: Fields, required: string[], typeKey: string, triggerKey: string, option: boolean, contract: Contract): Problem[] {
  const found: Problem[] = [];
  const add = (field: string, code: string, message: string, fix: string) => found.push({ path: `${base}/${field}`, code, message, fix });
  for (const field of required) if (isBlank(leg[field])) add(field, "missing_required_field", `The leg has no ${field}.`, `Add ${field} to this leg.`);
  const constants = ["exchange", "action", "product", typeKey];
  if (option) constants.push("optionType");
  if (option && typeKey === "priceType" && has(leg, "pricetype")) constants.push("pricetype");
  for (const field of constants) {
    if (!has(leg, field)) continue;
    const value = leg[field];
    const allowed = contract.enums[field]!;
    if (typeof value === "string" && (hasVariable(value) || !value.trim())) continue;
    if (typeof value !== "string" || !allowed.includes(value.trim().toUpperCase())) add(field, "invalid_constant", `${show(value)} is not a valid ${field}.`, `${meant(value, allowed)}Use ${options(allowed)}.`);
  }
  if (has(leg, "quantity")) {
    const value = leg.quantity;
    if (!(typeof value === "string" && (hasVariable(value) || !value.trim())) && positive(value) === null) {
      add("quantity", "invalid_quantity", `quantity must be a number above 0; ${show(value)} is not.`, "Use a whole number of 1 or more.");
    }
  }
  return [...found, ...priceErrors(base, leg, typeKey, triggerKey)];
}

function marginErrors(base: string, data: Fields, contract: Contract): Problem[] {
  const key = ["positionsJson", "positions"].find((one) => !isBlank(data[one]));
  if (!key) {
    if (!isBlank(data.symbol)) return [];
    return [{ path: `${base}/data/positionsJson`, code: "missing_alternative", message: "The margin node has no positions.", fix: "Add positionsJson with a list of positions, or symbol for a single position." }];
  }
  const at = `${base}/data/${key}`;
  const wrong = (path: string, message: string): Problem => ({
    path,
    code: "invalid_positions",
    message,
    fix: 'Write a list in quotes: "[{\\"symbol\\": \\"SBIN\\", \\"exchange\\": \\"NSE\\", \\"action\\": \\"BUY\\", \\"quantity\\": 1, \\"product\\": \\"MIS\\", \\"pricetype\\": \\"MARKET\\"}]".',
  });
  let positions: unknown = data[key];
  if (typeof positions === "string") {
    if (hasVariable(positions)) return [];
    positions = parse(positions.trim());
    if (positions === undefined) return [wrong(at, `${key} is not valid JSON.`)];
  }
  if (!Array.isArray(positions) || !positions.length) return [wrong(at, `${key} must be a list with at least one position.`)];
  return positions.flatMap((leg, i) =>
    isObject(leg)
      ? legErrors(`${at}/${i}`, leg, ["symbol", "exchange", "action", "quantity", "product", "pricetype"], "pricetype", "trigger_price", false, contract)
      : [wrong(`${at}/${i}`, "Each position must be an object.")],
  );
}

function multiErrors(base: string, data: Fields, contract: Contract): Problem[] {
  const strategy = get(data, "strategy", "straddle");
  if (hasVariable(strategy)) return [];
  if (typeof strategy !== "string" || strategy.trim().toLowerCase() !== "custom") {
    const type = data.priceType;
    if (typeof type !== "string" || hasVariable(type) || ["MARKET", "LIMIT"].includes(type.trim().toUpperCase())) return [];
    return [{ path: `${base}/data/priceType`, code: "invalid_constant", message: "A ready-made options structure accepts only MARKET and LIMIT.", fix: 'Use one of these, or strategy "custom" with legs that carry their own trigger price.' }];
  }

  const key = !has(data, "legs") && has(data, "orderLegs") ? "orderLegs" : "legs";
  const legs = data[key];
  const at = `${base}/data/${key}`;
  if (isBlank(legs)) return [{ path: at, code: "missing_required_field", message: "A custom options strategy has no legs.", fix: "Add legs: a list with one object for each leg." }];
  if (hasVariable(legs)) return [];
  if (!Array.isArray(legs) || !legs.length) return [{ path: at, code: "invalid_legs", message: "legs must be a list with at least one leg.", fix: "Write a JSON list, not a text." }];
  return legs.flatMap((leg, i) => {
    const path = `${at}/${i}`;
    if (!isObject(leg)) return [{ path, code: "invalid_legs", message: "Each leg must be an object.", fix: "Give it optionType, action, quantity and offset or strike." }];
    // A leg takes from the node what it does not say itself.
    const typeKey = has(leg, "priceType") ? "priceType" : "pricetype";
    const full = { ...leg };
    for (const [own, node] of [["product", "product"], [typeKey, "priceType"], ["price", "price"], ["triggerPrice", "triggerPrice"]] as const) {
      if (!has(full, own) && has(data, node)) full[own] = data[node];
    }
    return [...legErrors(path, full, ["optionType", "action", "quantity"], typeKey, "triggerPrice", true, contract), ...strikeErrors(path, leg, contract)];
  });
}

/** How a leg picks its strike and its expiry. */
function strikeErrors(base: string, leg: Fields, contract: Contract): Problem[] {
  const found: Problem[] = [];
  const add = (field: string, code: string, message: string, fix: string) => found.push({ path: `${base}/${field}`, code, message, fix });
  const { strikeMode, strike, offset, expiry, expiryType } = leg;
  if (!isNull(strikeMode) && !hasVariable(strikeMode) && !(typeof strikeMode === "string" && ["OFFSET", "STRIKE"].includes(strikeMode.trim().toUpperCase()))) {
    add("strikeMode", "invalid_constant", `${show(strikeMode)} is not a valid strikeMode.`, 'Use "OFFSET" with offset, or "STRIKE" with strike.');
  }
  if (!isBlank(strike)) {
    const number = typeof strike === "boolean" ? null : toNumber(strike);
    if (!hasVariable(strike) && (number === null || number <= 0)) add("strike", "invalid_strike", `strike must be a number above 0; ${show(strike)} is not.`, "Use a listed strike price, such as 25000.");
  } else if (!isBlank(offset)) {
    if (!hasVariable(offset) && !(typeof offset === "string" && OFFSET.test(offset.trim().toUpperCase()))) add("offset", "invalid_constant", `${show(offset)} is not a valid offset.`, 'Use "ATM", "ITM1" to "ITM50" or "OTM1" to "OTM50".');
  } else add("offset", "missing_required_field", "The leg names no strike.", 'Add offset (such as "ATM" or "OTM2"), or strike together with strikeMode "STRIKE".');
  if (!isBlank(expiry) && !hasVariable(expiry) && !(typeof expiry === "string" && EXPIRY.test(expiry.trim().toUpperCase()))) {
    add("expiry", "invalid_expiry", `${show(expiry)} is not an expiry date.`, "Write it as DDMMMYY, such as 28OCT25.");
  }
  if (!isBlank(expiryType) && !hasVariable(expiryType) && !(typeof expiryType === "string" && contract.expiry_types.includes(expiryType.trim().toLowerCase()))) {
    add("expiryType", "invalid_constant", `${show(expiryType)} is not a valid expiryType for a leg.`, `Use ${options(contract.expiry_types)}, or write a date in expiry.`);
  }
  return found;
}

/** Fields that must be there, always or for some settings. */
function missingErrors(base: string, type: string, data: Fields, contract: Contract): Problem[] {
  const found: Problem[] = [];
  const add = (field: string, code: string, message: string, fix: string) => found.push({ path: `${base}/data/${field}`, code, message, fix });
  const required = has(contract.types, type) ? [...contract.types[type]!.required] : [];

  if (type === "indicator" && isBlank(data.sourceSeries)) required.push("symbol", "exchange");
  if (type === "syntheticFuture") required.push("expiryDate");
  if (type === "optionSymbol" || type === "optionChain") {
    const { underlying } = data;
    if (!hasVariable(underlying) && !(typeof underlying === "string" && /^[A-Z]+\d{2}[A-Z]{3}\d{2}(?:FUT)?$/.test(underlying.toUpperCase()))) required.push("expiryDate");
  }
  if (type === "variable") {
    const operation = get(data, "operation", "set");
    if (operation === "get" || operation === "stringify") required.push("sourceVariable");
    else if (["add", "subtract", "multiply", "divide", "parse_json"].includes(operation as string)) required.push("value");
  }

  if (type === "orderUpdateTrigger") {
    const filled = (value: unknown) => typeof value === "string" && value.trim() !== "";
    if (!filled(data.orderId) && !filled(data.symbol)) {
      add("orderId", "missing_alternative", "The order update trigger does not say what to watch.", "Add symbol, or orderId with a fixed order id.");
    } else if (hasVariable(data.orderId)) {
      add("orderId", "invalid_trigger_filter", "A trigger cannot use a {{variable}}: it is set up before anything runs.", "Watch the symbol instead, or write a fixed order id.");
    }
  }

  if (type === "priceAlert") {
    const given = get(data, "condition", "");
    const word = (given === null ? "none" : typeof given === "string" ? given : "?").trim().toLowerCase().replaceAll("-", "_");
    const condition = has(contract.condition_aliases, word) ? contract.condition_aliases[word]! : word;
    const needs = has(contract.conditions, condition) ? contract.conditions[condition]! : [];
    if (condition && !has(contract.conditions, condition)) {
      const known = Object.keys(contract.conditions);
      add("condition", "unknown_condition", `${show(given)} is not a condition that a price alert knows, so it would never fire.`, `${meant(given, known)}Use ${options(known)}.`);
    }
    required.push(...needs);
    for (const field of needs) {
      if (has(data, field) && positive(data[field]) === null) add(field, "invalid_threshold", `${field} must be a number above 0 for this condition; ${show(data[field])} is not.`, `Set ${field} to a real level. A trigger cannot use a {{variable}}.`);
    }
    const low = positive(data.priceLower);
    const high = positive(data.priceUpper);
    if (needs.includes("priceLower") && low !== null && high !== null && low >= high) add("priceLower", "invalid_threshold", "priceLower must be below priceUpper.", "Exchange the two values.");
  }

  if (type === "fundCheck" && isBlank(data.minAvailable) && isBlank(data.threshold)) {
    add("minAvailable", "missing_required_field", "The fund check has no minAvailable.", "Add minAvailable: the cash that must be free, such as 50000.");
  }

  for (const field of required) {
    if (isBlank(data[field])) add(field, "missing_required_field", `${upperFirst(aNode(type))} needs ${field}.`, `Add ${field} to data of this node.`);
  }
  return found;
}

/** Loops, and nodes the trigger does not reach. Only asked when everything else is right. */
function graphErrors(nodes: Fields[], edges: Fields[], ids: Set<string>, triggers: string[], contract: Contract): Problem[] {
  const next = new Map<string, string[]>([...ids].map((id) => [id, []]));
  for (const edge of edges) next.get(edge.source as string)?.push(edge.target as string);
  const found: Problem[] = [];

  // Taking away nodes that nothing points to leaves exactly the loops and what hangs on them.
  const waiting = new Map<string, number>([...ids].map((id) => [id, 0]));
  for (const targets of next.values()) for (const target of targets) waiting.set(target, waiting.get(target)! + 1);
  const free = [...ids].filter((id) => !waiting.get(id));
  let left = ids.size;
  for (let id = free.pop(); id !== undefined; id = free.pop()) {
    left--;
    waiting.delete(id);
    for (const target of next.get(id)!) {
      waiting.set(target, waiting.get(target)! - 1);
      if (!waiting.get(target)) free.push(target);
    }
  }
  if (left) {
    // From any remaining node, going back along remaining nodes ends in the loop.
    const before = new Map<string, string>();
    for (const [id, targets] of next) if (waiting.has(id)) for (const target of targets) before.set(target, id);
    const path: string[] = [];
    for (let id = [...waiting.keys()][0]!; !path.includes(id); id = before.get(id)!) path.push(id);
    const loop = path.slice(path.indexOf(before.get(path.at(-1)!)!)).reverse();
    const names = [...loop, loop[0]!].slice(0, 7).map(show).join(" -> ");
    found.push({ path: "/edges", code: "cycle", message: `The nodes form a loop: ${names}${loop.length > 6 ? " ..." : ""}.`, fix: "Remove the edge that goes back. To repeat, let a start node run the workflow on an interval." });
  }

  const seen = new Set<string>();
  const stack = [...triggers];
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...next.get(id)!);
  }
  const lost = nodes.filter((node) => !seen.has(node.id as string) && !contract.decorative.includes(node.type as string)).map((node) => show(node.id));
  if (lost.length) {
    found.push({ path: "/nodes", code: "unreachable", message: `The trigger never reaches ${lost.slice(0, 8).join(", ")}${lost.length > 8 ? ` and ${lost.length - 8} more` : ""}.`, fix: "Connect these nodes with edges, or remove them." });
  }
  return found;
}
