/** Wires, gates, repeated runs, trading hours and limits: things that depend on more than one node. */
import { type Contract, isBlank, isObject, toNumber } from "./contract.ts";
import { type FlowNode, label, type Paths } from "./graph.ts";
import { show } from "./say.ts";
import type { Report, Severity } from "./settings.ts";

const MESSAGES = ["log", "telegramAlert", "whatsappAlert", "slackAlert", "discordAlert"];
/** Nodes that tell whether an order or a position is already there. */
const MEMORY = ["positionCheck", "openPosition", "positionBook", "orderBook", "tradeBook", "strategyPnl"];

export type ReportEdge = (severity: Severity, edge: number, message: string, fix: string) => void;

export function checkWires(nodes: FlowNode[], paths: Map<FlowNode, Paths> | null, contract: Contract, report: Report, reportEdge: ReportEdge): void {
  for (const node of nodes) {
    for (const edge of node.outgoing) {
      const { target } = edge;
      // A condition that only feeds the same gate as this one has to run whatever the result.
      const joins = target.kind === "condition" && target.outgoing.some(({ target: gate }) => gate.kind === "gate" && node.outgoing.some((other) => other.target === gate));
      if (edge.handle === null && contract.branching.includes(node.type) && target.kind !== "gate" && !joins) {
        const message = `The edge from ${label(node)} to ${label(target)} has no sourceHandle, so ${target.type} runs whatever the result`;
        if (node.kind === "trigger" || MESSAGES.includes(target.type)) reportEdge("note", edge.index, `${message}.`, 'This is fine for a message that should always be sent. Otherwise add sourceHandle "true" or "false".');
        else reportEdge("warning", edge.index, `${message}, even when the check fails.`, 'Add sourceHandle "true" or "false" to this edge.');
      }
      if (edge.handle === false && target.kind === "gate") {
        reportEdge("warning", edge.index, `The gate reads the result of ${label(node)} itself. The branch "false" on this edge does not turn the result around.`, "Put a notGate between them when you need the opposite.");
      }
      if (node.outgoing.some((other) => other.index < edge.index && other.target === target && other.handle === edge.handle) && target.kind !== "gate") {
        reportEdge("warning", edge.index, `Two edges go from ${label(node)} to ${label(target)}, so ${target.type} runs twice.`, "Remove one of them.");
      }
    }
    if ((node.kind === "condition" || node.kind === "gate") && !node.outgoing.length) report("note", node, null, "Nothing follows this check, so its result has no effect.", "Connect the nodes that depend on it.");
    if (node.kind === "gate") checkGate(node, paths, report);
  }
  if (paths) checkRuns(nodes, paths, contract, report);
  checkWait(nodes, contract, report);
  checkHours(nodes, report);
}

function checkGate(gate: FlowNode, paths: Map<FlowNode, Paths> | null, report: Report): void {
  const wires = gate.incoming.length;
  const stuck = gate.incoming.map(({ source }) => source).filter((source) => source.kind !== "condition" && source.kind !== "gate" && source.type !== "priceAlert");
  for (const source of stuck) {
    report("warning", gate, null, `${label(source)} is connected to this gate, but it has no true or false result. The gate waits for it for ever, and nothing after it runs.`, "Connect only conditions and gates to a gate.");
  }
  if (gate.type === "notGate") {
    if (wires > 1) report("warning", gate, null, `A notGate uses one input, but ${wires} are connected. Only the first one counts.`, "Join them with an andGate or an orGate first.");
  } else {
    const declared = gate.data.inputCount;
    if (typeof declared === "string" && declared.trim()) report("warning", gate, "inputCount", "inputCount is a text, so the run does not compare it with the wires.", "Write it as a number without quotes.");
    const count = isBlank(declared) ? 2 : (toNumber(declared) ?? 2);
    if (typeof declared === "number" && Number.isInteger(declared) && declared > wires && !stuck.length) report("warning", gate, "inputCount", `The gate is set to ${declared} inputs, but ${wires} ${wires === 1 ? "is" : "are"} connected. It then fails, and nothing after it runs.`, `Connect the missing input, or set inputCount to ${Math.max(wires, 2)}.`);
    else if (count < wires) report("note", gate, "inputCount", `${wires} conditions are connected, but the gate shows ${count} inputs. All of them count.`, `Set inputCount to ${wires}.`);
    if (wires === 1 && !(typeof declared === "number" && declared > 1)) report("note", gate, null, "Only one condition is connected, so the gate changes nothing.", "Connect a second condition, or remove the gate.");
  }
  // A condition on a branch may never be asked. The gate then waits, and even its "false" branch does not run.
  const answersFalse = gate.type !== "andGate" || gate.outgoing.some((edge) => edge.handle === false || edge.target.kind === "gate");
  const late = gate.incoming.find(({ source }) => paths?.get(source)?.always.size);
  if (late && answersFalse) {
    const [condition] = paths!.get(late.source)!.always.keys();
    report("warning", gate, null, `${label(late.source)} only runs on one branch of ${label(condition!)}. On the other branch the gate gets no answer from it and nothing after the gate runs.`, `Connect ${show(late.source.id)} before the branch, so that it always runs.`);
  }
}

const minutes = (value: unknown): number | null => {
  const clock = typeof value === "string" ? /^\s*(\d{1,2}):(\d{2})/.exec(value) : null;
  return clock ? Number(clock[1]) * 60 + Number(clock[2]) : null;
};

function checkWait(nodes: FlowNode[], contract: Contract, report: Report): void {
  const start = nodes.find((node) => node.type === "start");
  for (const node of nodes) {
    if (node.type !== "waitUntil") continue;
    const from = start && ["daily", "weekly"].includes(start.data.scheduleType as string) ? (minutes(start.data.time) ?? 555) : null;
    const until = minutes(node.data.targetTime);
    const most = contract.limits.wait / 60;
    if (from !== null && until !== null && until - from > most) report("warning", node, "targetTime", `The workflow starts more than ${most} minutes before this time. The node waits at most ${most} minutes, so it fails.`, `Start the workflow at ${node.data.targetTime}, or put this part into a workflow of its own.`);
    else if (from === null) report("note", node, "targetTime", `The node waits at most ${most} minutes. When the run starts earlier than that, the node fails.`, "Start the workflow shortly before this time.");
  }
}

function checkRuns(nodes: FlowNode[], paths: Map<FlowNode, Paths>, contract: Contract, report: Report): void {
  const trigger = nodes.find((node) => node.kind === "trigger");
  let visits = 0;
  let deepest: FlowNode | null = null;
  // Who looks at the value before the latest one has thought of messages that repeat.
  const looksBack = new Set(nodes.filter(({ type, data }) => /\bprevious\b|\bis_new_/.test(JSON.stringify(data)) || (type === "barOffset" && (toNumber(data.offsetBars ?? null) ?? 0) > 0)));
  const repeats = trigger?.type === "start" && ["interval", "daily", "weekly"].includes(trigger.data.scheduleType as string);
  for (const node of nodes) {
    const path = paths.get(node);
    if (!path) continue;
    visits += path.runs;
    const { expiryDate } = node.data;
    if (repeats && typeof expiryDate === "string" && /^\s*\d{2}[A-Z]{3}\d{2}\s*$/i.test(expiryDate) && ["optionSymbol", "optionChain", "syntheticFuture"].includes(node.type)) {
      report("note", node, "expiryDate", "This date does not move on. Soon after that day the contracts are gone, every run fails, and no message comes.", "Tell the user to change it after every expiry, or keep a list of dates: get_flow_nodes with node expiry shows how.");
    }
    if (path.depth - 1 > contract.limits.depth && (!deepest || path.depth > paths.get(deepest)!.depth)) deepest = node;
    if (path.runs > 1 && (node.kind === "order" || (MESSAGES.includes(node.type) && node.type !== "log"))) {
      report("warning", node, null, `${path.runs > 9 ? "Many" : path.runs} ways lead to this node, and it runs once for each way that is followed${node.kind === "order" ? ", so it can send the order more than once in one run" : ""}.`, "Join the conditions with an orGate, so that only one way leads here.");
    }
    if (MESSAGES.includes(node.type) && node.type !== "log" && trigger?.type === "start" && trigger.data.scheduleType === "interval") {
      const before = [...path.before];
      if (before.some((one) => one.kind === "condition") && !before.some((one) => looksBack.has(one))) {
        report("note", node, null, "Flow remembers nothing between two runs. While the condition stays true, this message is sent again on every interval.", "To get one message at the crossing, also check the value before, such as {{rsi.previous.value}} >= 30 together with {{rsi.latest.value}} < 30, and run the workflow about as often as a bar lasts.");
      }
    }
    if (node.kind === "order" && trigger?.type === "start" && trigger.data.scheduleType === "interval" && ["placeOrder", "optionsOrder", "optionsMultiOrder", "basketOrder", "splitOrder"].includes(node.type)) {
      const checks = [...path.before].filter((one) => one.kind === "condition");
      if (!checks.length) report("warning", node, null, "No condition stands before this node, so it runs again on every interval.", "Put a check before it.");
      else if (![...path.before].some((one) => MEMORY.includes(one.type))) report("note", node, null, "Flow remembers nothing between two runs. While the condition stays true, this node runs again on every interval.", "Check first whether the position is already there, for example with positionCheck.");
    }
  }
  if (deepest) report("warning", deepest, null, `This node is step ${paths.get(deepest)!.depth} on its way from the trigger. A run stops after ${contract.limits.depth + 1} steps in a row.`, "Shorten the chain, or split it into two workflows.");
  if (visits > contract.limits.visits && trigger) report("warning", trigger, null, `One run may visit ${visits > 1e5 ? "far more" : visits} nodes; it stops after ${contract.limits.visits}. A node is visited once for each way that leads to it.`, "Use fewer parallel ways, or split the workflow.");
}

/** Which exchanges the workflow trades or reads. A field with a {{variable}} is not known here. */
export function exchangesOf(nodes: FlowNode[]): Set<string> {
  const found = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && /^[A-Za-z_]{3,12}$/.test(value.trim())) found.add(value.trim().toUpperCase());
  };
  for (const { type, data } of nodes) {
    add(data.exchange);
    if (typeof data.orders === "string") for (const line of data.orders.split("\n")) add(line.split(",")[1]);
    else if (Array.isArray(data.orders)) for (const row of data.orders) if (isObject(row)) add(row.exchange);
    if (type === "optionsOrder" && !data.exchange) add("NFO");
  }
  return found;
}

/** Exchanges that trade longer than NSE. */
const LATE = ["MCX", "CDS", "BCD", "NCO"];
/** Exchanges without a calendar in OpenAlgo that this check could name. */
const NO_CALENDAR = ["GLOBAL_INDEX", "NCDEX"];

/** With marketHoursOnly a run outside the hours is skipped, also the one run of a daily or weekly schedule. */
function checkClock(start: FlowNode, calendar: string, report: Report): void {
  const { scheduleType, time, executeAt, marketHoursStart, marketHoursEnd } = start.data;
  // Without hours of its own the workflow follows the session of the exchange. Only the cash market is named here.
  const [open, close] = ["NSE", "BSE"].includes(calendar) ? [555, 930] : [null, null];
  const from = minutes(marketHoursStart) ?? open;
  const until = minutes(marketHoursEnd) ?? close;
  if (from !== null && until !== null && from > until) {
    report("warning", start, "marketHoursEnd", "marketHoursEnd is before marketHoursStart, so every run is skipped.", "Write the hours of one day, such as 09:15 and 15:30, or set marketHoursOnly to false.");
    return;
  }
  const once = typeof executeAt === "string" ? /[T ](\d{1,2}:\d{2})/.exec(executeAt)?.[1] : undefined;
  const at = scheduleType === "daily" || scheduleType === "weekly" ? (isBlank(time) ? 555 : minutes(time)) : scheduleType === "once" ? minutes(once) : null;
  if (at === null || ((from === null || at >= from) && (until === null || at <= until))) return;
  const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  const hours = from !== null && until !== null ? `from ${clock(from)} to ${clock(until)}` : from !== null ? `from ${clock(from)}` : `until ${clock(until!)}`;
  report("warning", start, scheduleType === "once" ? "executeAt" : "time", `The workflow starts at ${clock(at)}, but marketHoursOnly lets it run only ${hours}. So every run is skipped, without an error.`, "Set marketHoursOnly to false, or move marketHoursStart and marketHoursEnd so that this time is inside. With false it also runs on holidays.");
}

function checkHours(nodes: FlowNode[], report: Report): void {
  const start = nodes.find((node) => node.type === "start");
  if (!start || start.data.scheduleType === "manual" || isBlank(start.data.scheduleType)) return;
  const exchanges = exchangesOf(nodes);
  const crypto = exchanges.has("CRYPTO");
  const others = [...exchanges].filter((exchange) => exchange !== "CRYPTO" && !NO_CALENDAR.includes(exchange));
  const { marketHoursOnly, marketHoursExchange } = start.data;
  const calendar = typeof marketHoursExchange === "string" && marketHoursExchange.trim() ? marketHoursExchange.trim().toUpperCase() : "NSE";

  if (marketHoursOnly === undefined || marketHoursOnly === null) {
    if (crypto && !others.length) report("note", start, "marketHoursOnly", "marketHoursOnly is missing, so the workflow runs day and night. That fits crypto, which trades all the time.", "Add marketHoursOnly false to make it clear.");
    else report("warning", start, "marketHoursOnly", "marketHoursOnly is missing. The editor shows it as on, but the run treats it as off, so the workflow also runs at night, on weekends and on holidays.", "Add marketHoursOnly true with marketHoursStart, marketHoursEnd and marketHoursExchange, or false when you want that.");
    return;
  }
  if (marketHoursOnly !== true) {
    if (others.length && crypto) report("note", start, "marketHoursOnly", "The workflow uses crypto, which trades all the time, and Indian exchanges, which do not. It runs day and night for both.", "Use one workflow for each market.");
    return;
  }
  checkClock(start, calendar, report);
  if (crypto && exchanges.size > 1 && !others.length) return;
  if (crypto && !others.length && calendar !== "CRYPTO") {
    report("warning", start, "marketHoursOnly", `The workflow uses only crypto, which trades all the time, but it runs only in the trading hours of ${show(calendar)}.`, "Set marketHoursOnly to false.");
  } else if (crypto && !others.length) {
    if (!isBlank(start.data.marketHoursStart) || !isBlank(start.data.marketHoursEnd)) report("note", start, "marketHoursStart", "Crypto trades all the time, but this workflow only runs between marketHoursStart and marketHoursEnd, in Indian time.", "Set marketHoursOnly to false to run day and night.");
  } else if (crypto) {
    report("note", start, "marketHoursExchange", "The workflow uses crypto and Indian exchanges, but it has one set of trading hours.", "Use one workflow for each market.");
  } else if (calendar === "CRYPTO" && others.length) {
    report("warning", start, "marketHoursExchange", "marketHoursExchange is CRYPTO, which never closes, but the workflow uses Indian exchanges.", "Set marketHoursExchange to the exchange you trade.");
  } else {
    const late = others.filter((exchange) => LATE.includes(exchange));
    if (late.length && late.length === others.length && !LATE.includes(calendar)) report("note", start, "marketHoursExchange", `The workflow uses ${late.join(", ")}, but it follows the trading hours of ${show(calendar)}.`, `Set marketHoursExchange to ${show(late[0])} and correct marketHoursEnd.`);
  }
}
