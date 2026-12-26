/**
 * Settings that the importer accepts and that then do nothing, or make the node fail when the workflow runs.
 * Every rule comes from `services/flow_executor_service.py` or the Flow scheduler of the OpenAlgo server.
 */
import { type Contract, type Fields, has, hasVariable, isBlank, isObject, positive, toNumber } from "./contract.ts";
import type { FlowNode } from "./graph.ts";
import { aNode, meant, options, show, upperFirst } from "./say.ts";

export type Severity = "error" | "warning" | "note";
/** `field` is the key in `data`, or null for the whole node. */
export type Report = (severity: Severity, node: FlowNode, field: string | null, message: string, fix: string) => void;

/** Keys that any node may carry: they are for the canvas and for people. */
const ALWAYS_FINE = ["label", "outputVariable", "strategyTag", "notes", "description"];

/** Fields that the run takes as written: a {{variable}} in them is not replaced. */
export const NOT_REPLACED: Record<string, string[]> = {
  timeWindow: ["startTime", "endTime"],
  timeCondition: ["targetTime", "operator"],
  waitUntil: ["targetTime"],
  delay: ["delayValue", "delayUnit", "delayMs"],
  variable: ["operation", "sourceVariable", "jsonPath", "variableName"],
  log: ["level"],
};

/** What happens with a value that is not in the list. */
const UNKNOWN_VALUE: Record<string, string> = {
  "start.scheduleType": "The workflow cannot be activated.",
  "start.intervalUnit": "The schedule then counts in minutes.",
  "priceAlert.trigger": "The alert then fires only once.",
  "priceAlert.expiration": "The alert then never ends by itself.",
  "orderUpdateTrigger.trigger": "The trigger then fires only once.",
  "positionCheck.condition": "The node fails and takes neither branch.",
  "priceCondition.field": "The node fails and takes neither branch.",
  "priceCondition.operator": "The node fails and takes neither branch.",
  "varCondition.operator": "The node fails and takes neither branch.",
  "timeCondition.operator": "The node fails and takes neither branch.",
  "optionsMultiOrder.strategy": "The node then has no legs and fails.",
  "priorPeriodOhlc.period": "The node fails.",
  "delay.delayUnit": "The node then waits that many seconds.",
  "log.level": "The line is then shown as info.",
  "expiry.instrumenttype": "The node then asks for options.",
};

/** Compared letter by letter. All others ignore upper and lower case. */
const EXACT = ["start", "positionCheck", "priceCondition", "varCondition", "timeCondition", "priorPeriodOhlc", "delay", "barOffset", "indicator"];

/** Number fields of nodes that quietly use their default when the text is not a number. */
export const NUMBERS: Record<string, string[]> = {
  history: ["days"],
  barOffset: ["offsetBars"],
  indicator: ["lookbackBars", "tailBars", "offsetBars"],
  optionChain: ["strikeCount"],
  holidays: ["year"],
  positionCheck: ["threshold"],
  fundCheck: ["minAvailable"],
  start: ["intervalValue"],
};

/** Order fields that may be left out, but must not be empty when they are there. */
const NOT_EMPTY: Record<string, string[]> = {
  placeOrder: ["priceType", "product", "price", "triggerPrice"],
  smartOrder: ["priceType", "product", "price", "triggerPrice", "positionSize"],
  splitOrder: ["priceType", "product", "price", "triggerPrice"],
  basketOrder: ["priceType", "product", "price", "triggerPrice"],
  optionsOrder: ["priceType", "product", "price", "triggerPrice", "expiryType", "offset", "optionType", "splitSize", "exchange"],
  optionsMultiOrder: ["priceType", "product", "price", "triggerPrice", "expiryType", "strategy", "strangleWidth", "action", "exchange"],
};

/** A minimum that is no number counts as 0, so the guard is open. */
export const OPEN_GUARD = "the minimum counts as 0 and the check lets every balance through";

/** Order fields that must be a text. A number there makes the node fail. */
const TEXT_ONLY = ["symbol", "exchange", "action", "priceType", "product", "underlying", "expiryType", "optionType", "offset", "strategy", "strategyType"];

/** Old spellings of > < >= <= == != that still work. No answer proposes them. */
const OLD_OPERATORS = ["gt", "lt", "gte", "lte", "eq", "neq"];

const OFFSET = /^(?:ATM|(?:ITM|OTM)(?:[1-9]|[1-4]\d|50))$/i;
const EXPIRY = /^\d{2}[A-Z]{3}\d{2}$/i;
const CLOCK = /^\s*(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\s*$/;
const DEFAULT_CLOCK: Record<string, string> = { startTime: "09:15", endTime: "15:30", targetTime: "09:30" };

/** Texts that are used in the run, and so are worth a check. */
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && !hasVariable(value);

export function checkSettings(node: FlowNode, contract: Contract, report: Report): void {
  unknownKeys(node, contract, report);
  const { type, data } = node;
  const say = (severity: Severity, field: string | null, message: string, fix: string) => report(severity, node, field, message, fix);

  if (!isBlank(data.outputVariable) && !node.contract.result) {
    const why = node.kind === "condition" || node.kind === "gate" ? "It only chooses the branch to follow." : "It stores no result.";
    say("warning", "outputVariable", `${upperFirst(aNode(type))} does not fill outputVariable. ${why}`, "Remove outputVariable, and do not read this name in later nodes.");
  }

  else if (!isBlank(data.outputVariable) && typeof data.outputVariable !== "string") say("warning", "outputVariable", "outputVariable must be a text. With another value the node fails or stores nothing.", 'Write a name in quotes, such as "quote".');

  const known: Record<string, string[]> = { ...node.contract.values };
  if (type === "priceCondition") Object.assign(known, { field: contract.price_fields, operator: contract.operators });
  for (const [field, values] of Object.entries(known)) {
    const value = data[field];
    if (field === "conditionType" || isBlank(value) || hasVariable(value)) continue;
    const word = typeof value === "string" ? (EXACT.includes(type) ? value : value.trim().toLowerCase()) : null;
    if (word !== null && values.includes(word)) continue;
    const effect = field === "source" ? "The request for price data then fails: source chooses where the data comes from, not a price field." : (UNKNOWN_VALUE[`${type}.${field}`] ?? "");
    if (word === null) {
      say("warning", field, `${field} must be a text, not ${show(value)}.`, `Use ${options(values.filter((one) => !OLD_OPERATORS.includes(one)))}.`);
      continue;
    }
    say("warning", field, `${show(value)} is not a ${field} that this node knows. ${effect}`.trim(), `${meant(value, values)}Use ${options(values.filter((one) => !OLD_OPERATORS.includes(one)))}.`);
  }

  for (const field of NOT_REPLACED[type] ?? []) {
    if (!hasVariable(data[field])) continue;
    say("warning", field, `This node does not replace a {{variable}} in ${field}; it takes the text as it is.`, field === "sourceVariable" ? "Write only the name, without braces." : "Write a fixed value.");
  }
  for (const field of Object.keys(DEFAULT_CLOCK)) {
    if (!(NOT_REPLACED[type] ?? []).includes(field) || isBlank(data[field]) || hasVariable(data[field])) continue;
    if (typeof data[field] !== "string" || !CLOCK.test(data[field])) say("warning", field, `${show(data[field])} is not a time. The run then uses ${DEFAULT_CLOCK[field]} for the part it cannot read.`, 'Write it as "HH:MM", such as "14:30".');
  }
  for (const field of NUMBERS[type] ?? []) {
    const value = data[field];
    if (isBlank(value) || hasVariable(value)) continue;
    if (toNumber(value) === null) say("warning", field, `${field} must be a number; ${show(value)} is not, so ${type === "fundCheck" ? OPEN_GUARD : "the run uses the default"}.`, "Write a number without quotes.");
  }

  if (node.kind === "trigger") {
    for (const [field, value] of Object.entries(data)) {
      if (hasVariable(value) && node.contract.fields.includes(field) && !(type === "orderUpdateTrigger" && field === "orderId")) {
        say("warning", has(node.contract.ignored ?? {}, field) ? null : field, `A trigger cannot use a {{variable}}: it is set up before anything runs.`, `Write a fixed value for ${field}.`);
      }
    }
  } else if (node.kind !== "order" && typeof data.symbol === "string" && !hasVariable(data.symbol) && /[a-z]/.test(data.symbol)) {
    say("warning", "symbol", "OpenAlgo symbols are in capital letters, and this node looks up the symbol exactly as written.", `Write ${show(data.symbol.toUpperCase())}.`);
  }

  if (["history", "indicator", "barOffset"].includes(type) && text(data.interval)) interval(data, say, contract);
  RULES[type]?.(data, say, contract);
  if (node.kind === "order") orderRules(node, say, contract);
}

function unknownKeys(node: FlowNode, all: Contract, report: Report): void {
  const { type, data, contract } = node;
  const readable = contract.fields.filter((field) => field !== "outputVariable" || contract.result);
  const missing = contract.required.filter((field) => isBlank(data[field]));
  const unknown = Object.keys(data).filter((key) => !contract.fields.includes(key) && !ALWAYS_FINE.includes(key));
  for (const key of unknown) {
    const old = has(contract.ignored ?? {}, key) ? contract.ignored![key]! : null;
    if (old) report("warning", node, key, `Nothing reads ${key} on ${aNode(type)}, so it has no effect.`, `Remove it: ${old}.`);
    else {
      // With one unknown name and one missing name, the first is most likely meant to be the second.
      const near = meant(key, readable) || (missing.length === 1 && unknown.length === 1 ? `Did you mean "${missing[0]}"? ` : "");
      const parameter = type === "indicator" && Object.values(all.indicators).some(({ params }) => params.includes(key));
      const list = parameter ? `Settings of the indicator go into the text field params, as in "params": "{\\"${key}\\": 14}".` : readable.length ? `This node reads: ${readable.join(", ")}.` : "This node has no fields.";
      report("warning", node, key, `Nothing reads ${show(key)} on ${aNode(type)}, and the importer does not say so. The setting has no effect.`, `${parameter ? "" : near}${list}`);
    }
  }
}

/** The one way to branch on a true or false value, found by running the executor. */
export const FLAG_AS_NUMBER =
  'Turn it into 1 or 0 first with two variable nodes: operation "get" with sourceVariable "cal", jsonPath "is_new_month" and variableName "flag", then operation "add" with variableName "flag" and value "0". Then compare {{flag}} with 1.';

/** Candle intervals. The importer takes any text, and the broker then refuses what it does not know. */
function interval(data: Fields, say: Say, { intervals }: Contract): void {
  const given = (data.interval as string).trim();
  if (intervals.includes(given)) return;
  // Historify builds other lengths itself, such as 25m or 2W.
  if (data.source === "db" && /^[1-9]\d*[mhDWMQY]$/.test(given)) return;
  const [, number = "", unit = ""] = /^(\d*)\s*([a-z]+)$/i.exec(given) ?? [];
  const count = number || "1";
  const letter = /^mon|^M$/.test(unit) ? "M" : unit[0]?.toLowerCase();
  const wanted = letter === "M" || /^[dwqy]$/.test(letter ?? "") ? (count === "1" ? letter!.toUpperCase() : "") : count === "60" && letter === "m" ? "1h" : `${count}${letter}`;
  const daily = wanted === "D" ? " The dropdown of the history node offers 1d, but the spelling of OpenAlgo is D." : "";
  say("warning", "interval", `${show(given)} is not an interval of OpenAlgo. Most brokers refuse it, and the node then gets no candles.${daily}`, `${intervals.includes(wanted) ? `Write ${show(wanted)}. ` : ""}The intervals are ${intervals.join(", ")}; the intervals node lists those of your broker.`);
}

type Say = (severity: Severity, field: string | null, message: string, fix: string) => void;

/** Rules for single node types. */
const RULES: Record<string, (data: Fields, say: Say, contract: Contract) => void> = {
  start(data, say) {
    const type = data.scheduleType;
    if (isBlank(type)) say("warning", "scheduleType", "Without scheduleType the workflow never starts by itself.", 'Add scheduleType: "daily", "weekly", "interval" or "once". Use "manual" when you only want to press Run Now.');
    if (type === "daily" || type === "weekly") {
      if (isBlank(data.time)) say("note", "time", "time is missing, so the workflow runs at 09:15.", 'Add time as "HH:MM".');
      else if (!hasVariable(data.time) && !(typeof data.time === "string" && /^(?:[01]?\d|2[0-3]):[0-5]?\d$/.test(data.time.trim()))) {
        say("warning", "time", `${show(data.time)} is not a time in the form HH:MM, so the workflow cannot be activated.`, 'Write hours and minutes only, such as "09:20".');
      }
    }
    if (type === "weekly") {
      const days = data.days;
      if (!Array.isArray(days) || !days.length) say("warning", "days", "A weekly schedule without days cannot be activated.", "Add days as a list of numbers: 0 is Monday, 4 is Friday, 6 is Sunday.");
      else if (days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) say("warning", "days", "days holds something other than the numbers 0 to 6. Such an entry is skipped, and with no valid day the workflow cannot be activated.", "Use numbers: 0 is Monday, 4 is Friday, 6 is Sunday. For example [0,1,2,3,4].");
    }
    if (type === "once") {
      const when = data.executeAt;
      if (isBlank(when)) say("warning", "executeAt", "A schedule of type once cannot be activated without executeAt.", 'Add the date and time, such as "2027-01-04T09:20:00".');
      else if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}$/.test(when.trim())) say("warning", "executeAt", "executeAt has a date but no time, so the workflow runs at midnight. The field time does not count here.", `Add the time, such as "${when.trim()}T09:20:00".`);
      else if (!hasVariable(when) && (typeof when !== "string" || Number.isNaN(Date.parse(when.trim())))) say("warning", "executeAt", "executeAt is not a date and time that the scheduler can read.", 'Write it as "2027-01-04T09:20:00".');
    }
    if (type === "interval") {
      const value = data.intervalValue;
      if (isBlank(value)) say("warning", "intervalValue", "intervalValue is missing, so the workflow runs every minute (or every second or hour, by intervalUnit).", "Add intervalValue and intervalUnit, such as 5 and \"minutes\".");
      else if (!hasVariable(value) && toNumber(value) !== null && (typeof value !== "number" || value <= 0)) say("warning", "intervalValue", "intervalValue must be a number above 0, not a text.", "Write it without quotes, such as 5.");
    }
    if (data.marketHoursOnly !== undefined && typeof data.marketHoursOnly !== "boolean") say("warning", "marketHoursOnly", "marketHoursOnly must be true or false. Any other text or number counts as true, and an empty value as false.", "Write true or false without quotes.");
    for (const field of ["marketHoursStart", "marketHoursEnd"]) {
      if (!isBlank(data[field]) && !hasVariable(data[field]) && !(typeof data[field] === "string" && CLOCK.test(data[field]))) say("warning", field, `${show(data[field])} is not a time.`, 'Write it as "HH:MM".');
    }
  },

  priceAlert(data, say, { condition_aliases }) {
    if (!text(data.condition)) return;
    const said = data.condition.trim().toLowerCase().replaceAll("-", "_");
    const condition = has(condition_aliases, said) ? condition_aliases[said]! : said;
    if (/^moving_(?:up|down)/.test(condition)) {
      const percent = condition.endsWith("_percent");
      say("warning", "condition", `${condition} compares with the price of the last look, about 5 seconds before, not with the start of the day.${percent ? " A move of this size within 5 seconds is very rare." : " So it is true at nearly any small move."}`, percent ? "For the change since yesterday's close use a start node with an interval, and a priceCondition node with field change_percent." : "Use crossing_up or crossing_down with a price level.");
    } else if (typeof data.trigger === "string" && data.trigger.trim().toLowerCase() === "every_time" && !/^crossing_(?:up|down)$/.test(condition)) {
      say("warning", "trigger", `With every_time and ${condition} the workflow runs again about every 5 seconds, as long as the condition is true.`, "Use crossing_up or crossing_down, which are true only at the moment of the crossing, or trigger once.");
    }
  },

  positionCheck(data, say) {
    if (typeof data.condition === "string" && /^(?:quantity|pnl)_/.test(data.condition) && isBlank(data.threshold)) say("note", "threshold", `threshold is missing, so ${data.condition} compares with 0.`, "Add threshold when you mean another number.");
  },

  priceCondition(data, say) {
    if (isBlank(data.value) && isBlank(data.threshold)) say("warning", "value", "value is missing, so the price is compared with 0.", "Add value with the price level.");
    else if (text(data.value) && toNumber(data.value) === null) say("warning", "value", `${show(data.value)} is not a number, so the node fails and takes neither branch.`, "Write a number, or a variable in double braces such as {{level.pdh}}.");
  },

  varCondition(data, say) {
    if (isBlank(data.rightValue)) say("warning", "rightValue", "rightValue is empty, so the node fails and takes neither branch.", "Add the number or the {{variable}} to compare with.");
    for (const field of ["leftValue", "rightValue"]) {
      if (text(data[field]) && /^(?:true|false)$/i.test(data[field].trim())) say("warning", field, "This node compares only numbers. With true or false it fails and takes neither branch.", FLAG_AS_NUMBER);
      else if (text(data[field]) && toNumber(data[field]) === null) {
        say("warning", field, `${show(data[field])} is not a number, so the node fails and takes neither branch.`, /^[a-z_]\w*[.[]/i.test(data[field]) ? "To read a variable, put it in double braces, such as {{rsi.latest.value}}." : "This node compares numbers. For the weekday use {{weekday_num}} (1 = Monday).");
      }
    }
  },

  timeWindow(data, say) {
    if (data.invertCondition !== undefined && typeof data.invertCondition !== "boolean") say("warning", "invertCondition", "invertCondition must be true or false. Any other text counts as true.", "Write true or false without quotes.");
  },

  delay(data, say, { limits }) {
    const value = toNumber(data.delayValue ?? null);
    const unit = data.delayUnit === "minutes" ? 60 : data.delayUnit === "hours" ? 3600 : 1;
    const seconds = value !== null ? value * unit : (toNumber(data.delayMs ?? null) ?? 0) / 1000;
    if (seconds > limits.delay) say("warning", value !== null ? "delayValue" : "delayMs", `The longest wait is ${limits.delay} seconds. This node goes on after that, so it continues too early.`, "Use a second workflow with its own schedule for a longer pause.");
    if (data.delayValue !== undefined && data.delayValue !== null && !hasVariable(data.delayValue) && (value === null || !Number.isInteger(value))) say("warning", "delayValue", "delayValue must be a whole number, or the run stops here with an error.", "Write for example 30 with delayUnit \"seconds\".");
  },

  mathExpression(data, say) {
    if (typeof data.expression !== "string") return;
    const rest = data.expression.replace(/\{\{[^{}]*\}\}/g, "1");
    const word = rest.match(/[A-Za-z_]\w*/g)?.find((one) => one !== "floor" && !/^e\d*$/i.test(one));
    if (/[<>=!&|?]/.test(rest)) say("warning", "expression", "This node only calculates; it cannot compare, so it fails.", "Use a varCondition node to compare.");
    else if (word) say("warning", "expression", `${show(word)} is not a number. The node knows only + - * / % ** ( ) and floor(...).`, "Put a variable in double braces, and use an indicator node for other calculations.");
  },

  indicator(data, say, contract) {
    const { indicatorName, params } = data;
    const name = text(indicatorName) ? indicatorName.trim().toLowerCase() : null;
    const indicator = name !== null && has(contract.indicators, name) ? contract.indicators[name]! : null;
    if (name !== null && !indicator) {
      const two = ["crossover", "crossunder", "cross", "correlation", "beta", "exrem", "flip", "valuewhen"].includes(name);
      say(
        "warning",
        "indicatorName",
        two ? `The indicator node cannot run ${name}: it needs two series.` : `${show(indicatorName)} is not an indicator of this node, so the node fails.`,
        two && name.startsWith("cross") ? "Compare latest and previous of two indicator nodes with two varCondition nodes and an andGate." : `${meant(name, Object.keys(contract.indicators))}get_flow_nodes with node "indicator" lists all names.`,
      );
    }
    // The node hands the times over as plain numbers, so ta.vwap sees one single day.
    if (name === "vwap") say("warning", "indicatorName", "This is not the VWAP of the day: it does not start again each morning, but covers all bars that the node loaded, up to 200.", "No Flow node gives the VWAP of the day. For an alert with it use the OpenScript study openscript-supertrend-vwap-study from get_strategy_templates, and say why.");
    if (text(params)) {
      let given: unknown;
      try {
        given = JSON.parse(params);
      } catch {}
      if (!isObject(given)) say("warning", "params", "params is not a JSON object, so the node fails.", 'Write it as a text: "{\\"period\\": 14}".');
      else if (indicator) {
        for (const key of Object.keys(given)) {
          if (!indicator.params.includes(key)) say("warning", "params", `${name} has no parameter ${show(key)}, so the node fails.`, `${meant(key, indicator.params)}${indicator.params.length ? `It takes: ${indicator.params.join(", ")}.` : "It takes no parameters."}`);
        }
      }
    }
    for (const field of ["lookbackBars", "tailBars"]) if ((toNumber(data[field] ?? null) ?? 0) > 200) say("note", field, `${field} is limited to 200 bars, unless the server sets FLOW_MAX_HISTORY_BARS higher.`, "Use 200 or less.");
    if (has(data, "sourceSeries") && data.sourceSeries !== null && data.sourceSeries !== "" && !hasVariable(data.sourceSeries) && !Array.isArray(data.sourceSeries) && !(typeof data.sourceSeries === "string" && data.sourceSeries.trim().startsWith("["))) {
      say("warning", "sourceSeries", "sourceSeries must be a list, so the node fails.", "Use the list of an earlier node, such as {{h.data}} of a history node, or remove the field to read the prices of symbol.");
    }
    if (!isBlank(data.sourceField) && isBlank(data.sourceSeries)) say("warning", "sourceField", "sourceField only works together with sourceSeries.", "Remove it. A normal indicator node reads the prices it needs by itself.");
  },

  unsubscribe(data, say) {
    if (isBlank(data.streamType) || (text(data.streamType) && data.streamType.trim().toLowerCase() === "all")) {
      say("warning", "streamType", "streamType all, which is also the default, ends the price streams of the whole OpenAlgo server, also those that the sandbox needs for waiting LIMIT and stop orders.", "Remove this node: subscriptions of a workflow need no clean-up. Or name streamType and symbol.");
    }
    if (isBlank(data.symbol) && text(data.streamType) && data.streamType.trim().toLowerCase() !== "all") say("warning", "symbol", "Without a symbol only streamType all works, so the node fails.", "Add symbol. At the end of a run you need no unsubscribe node.");
  },

  httpRequest(data, say) {
    const { url, headers } = data;
    if (typeof url === "string" && url.trim() && !url.trim().startsWith("{{")) {
      const host = /^(https?):\/\/(?:[^/@]*@)?(\[[^\]]*\]|[^/:?#]*)/i.exec(url.trim());
      if (!host) say("warning", "url", "The address must start with http:// or https://, or the node refuses it.", "Write the full address.");
      else if (/^(?:localhost|.*\.local|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(?:1[6-9]|2\d|3[01])\..*|0\.0\.0\.0|\[.*\])$/i.test(host[2]!)) {
        say("warning", "url", "This address is on the own computer or the local network. The node refuses such addresses.", "Use a public address. For data of OpenAlgo itself use the Flow nodes, such as getQuote or history.");
      }
    }
    if (headers !== undefined && headers !== null && typeof headers !== "string" && !isObject(headers)) say("warning", "headers", "headers must be a JSON object, so the node fails.", 'Write "{\\"Content-Type\\": \\"application/json\\"}".');
  },

  optionSymbol: expiryDate,
  optionChain: expiryDate,
  syntheticFuture: expiryDate,
  closePositions(data, say) {
    if (isBlank(data.symbol)) say("warning", null, "Without a symbol this node closes every position of the account, in all exchanges and products, also those of other strategies.", "Make sure that you want this.");
    else say("warning", "symbol", "Only the sandbox (Analyzer) mode closes just this symbol. In live mode the broker closes every position of the account.", "Do not use this node in live mode for a single symbol.");
  },
  cancelAllOrders(_, say) {
    say("note", null, "This node cancels every open order of the account, also those of other strategies.", "Make sure that you want this.");
  },
  modifyOrder(data, say) {
    const extra = ["symbol", "exchange", "action", "product", "priceType", "pricetype"].filter((field) => !isBlank(data[field]));
    if (extra.length) say("warning", extra[0]!, `${extra.join(", ")} on a modifyOrder node changes the live order. A wrong value can turn a SELL into a BUY.`, "Leave these fields out, so that the order keeps its values.");
    if (["newQuantity", "newPrice", "newTriggerPrice", "quantity", "price", "triggerPrice"].every((field) => isBlank(data[field]))) say("note", null, "The node changes nothing: it has no newQuantity, newPrice or newTriggerPrice.", "Add the value that should change.");
  },
};

function expiryDate(data: Fields, say: Say): void {
  if (!isBlank(data.expiryDate) && !hasVariable(data.expiryDate) && !(typeof data.expiryDate === "string" && EXPIRY.test(data.expiryDate.trim()))) {
    say("warning", "expiryDate", `${show(data.expiryDate)} is not an expiry date that this node reads.`, "Write it as DDMMMYY, such as 28OCT25.");
  }
  if (text(data.offset) && !OFFSET.test(data.offset.trim())) say("warning", "offset", `${show(data.offset)} is not a strike this node knows.`, 'Use "ATM", "ITM1" to "ITM50" or "OTM1" to "OTM50".');
}

// ------------------------------------------------------------------------------------------------------------ orders

const WHOLE = "Use a whole number. Flow cannot send a part of a unit, not even for crypto.";

const notNumber = (value: unknown): boolean => !hasVariable(value) && !isBlank(value) && (typeof value === "boolean" || !Number.isFinite(toNumber(value) ?? NaN));

/** The run cuts a quantity to a whole number and refuses what is below 1. */
function wholeNumber(value: unknown, field: string, say: Say, below = "the node fails"): void {
  const number = hasVariable(value) || typeof value === "boolean" ? null : toNumber(value);
  if (number === null || !Number.isFinite(number) || number <= 0 || Number.isInteger(number)) return;
  say("warning", field, number < 1 ? `The node uses only whole numbers, so with ${number} ${below}.` : `The node uses only whole numbers, so ${number} becomes ${Math.trunc(number)}.`, WHOLE);
}

function orderRules(node: FlowNode, say: Say, contract: Contract): void {
  const { type, data } = node;
  for (const field of TEXT_ONLY) {
    if (node.contract.fields.includes(field) && has(data, field) && data[field] !== null && typeof data[field] !== "string" && /^(?:place|smart|split|options|basket)/.test(type) && !node.contract.required.includes(field)) {
      say("warning", field, `${field} must be a text, so the node fails.`, `Write ${field} in quotes, or remove it.`);
    }
  }
  for (const field of ["symbol", "underlying"]) {
    if (/^(?:place|smart|split|options)/.test(type) && node.contract.required.includes(field) && !isBlank(data[field]) && typeof data[field] !== "string") say("warning", field, `${field} must be a text, so the node fails.`, "Write it in quotes.");
  }
  for (const field of NOT_EMPTY[type] ?? []) {
    const reported = (field === "price" || field === "triggerPrice") && typeof data.priceType === "string" && !/^\s*market\s*$/i.test(data.priceType);
    if (has(data, field) && isBlank(data[field]) && !reported) say("warning", field, `${field} is there but empty. The node then fails instead of using a default.`, `Remove ${field}, or give it a value.`);
    else if (field === "positionSize" && notNumber(data[field])) say("warning", field, "positionSize must be a number, so the node fails.", "Write the position you want to end with, such as 0 or 10.");
    else if (/^(?:price|triggerPrice)$/.test(field) && notNumber(data[field]) && !reported) say("warning", field, `${field} must be a number, so the node fails.`, "Write a number, or remove the field for a market order.");
  }
  if (["placeOrder", "smartOrder", "splitOrder", "optionsOrder", "optionsMultiOrder"].includes(type)) wholeNumber(data.quantity, "quantity", say, type === "smartOrder" ? "the quantity becomes 0" : "the node fails");
  if (type === "modifyOrder") for (const field of ["newQuantity", "newPrice", "newTriggerPrice", "quantity", "price", "triggerPrice"]) if (notNumber(data[field])) say("warning", field, `${field} must be a number, so the node fails.`, "Write a number, or a variable in double braces.");
  if (type === "modifyOrder") wholeNumber(data.newQuantity, "newQuantity", say);
  if (type === "splitOrder" || type === "optionsOrder") wholeNumber(data.splitSize, "splitSize", say);
  if (text(data.exchange) && /_INDEX$/i.test(data.exchange.trim()) && ["placeOrder", "smartOrder", "splitOrder"].includes(type)) {
    say("warning", "exchange", "An index cannot be traded. The index exchanges only give prices.", "Use the exchange of the contract, such as NFO for an index future or option.");
  }
  if (type === "smartOrder" && isBlank(data.positionSize)) say("warning", "positionSize", "positionSize is missing and counts as 0: the order closes the position. When there is none, some brokers place the quantity as a new order.", "Say the position you want to end with.");
  if (type === "optionsOrder" || type === "optionsMultiOrder") optionRules(type, data, say, contract);
  if (type === "basketOrder") basketRules(data, say, contract);
}

function optionRules(type: string, data: Fields, say: Say, contract: Contract): void {
  if (text(data.exchange) && data.exchange.trim().toUpperCase() === "CRYPTO") say("warning", "exchange", "This node is made for Indian options. With CRYPTO it looks for the option on NFO and finds nothing.", "Flow has no node that picks crypto option strikes. Use the full option symbol in the other nodes.");
  expiryDate({ expiryDate: data.expiryDate, offset: type === "optionsOrder" ? data.offset : undefined }, say);
  if (text(data.expiryType) && !contract.expiry_types.includes(data.expiryType.trim().toLowerCase()) && !EXPIRY.test(data.expiryType.trim())) {
    say("warning", "expiryType", `${show(data.expiryType)} is not an expiry this node knows, so the node fails.`, `${meant(data.expiryType, contract.expiry_types)}Use ${options(contract.expiry_types)}, or a date such as 28OCT25.`);
  }
  if (type === "optionsOrder") {
    if (text(data.optionType) && !contract.enums.optionType!.includes(data.optionType.trim().toUpperCase())) say("warning", "optionType", `${show(data.optionType)} is not an option type, so the node fails.`, 'Use "CE" for a call or "PE" for a put.');
    return;
  }

  if (text(data.strangleWidth) && !OFFSET.test(data.strangleWidth.trim())) say("warning", "strangleWidth", `${show(data.strangleWidth)} is not a valid strangleWidth, so the node fails.`, 'Use "OTM1" to "OTM50".');
  const strategy = data.strategy ?? data.strategyType;
  if (!has(data, "strategy") && !has(data, "strategyType")) {
    say("warning", "strategy", "strategy is missing. The importer checks the node as a straddle, but the run takes it as custom and needs legs.", 'Write strategy, such as "straddle" or "custom".');
  }
  const legs = data.legs ?? data.orderLegs;
  if (typeof strategy === "string" && !hasVariable(strategy) && strategy.trim().toLowerCase() !== "custom") {
    if (Array.isArray(legs) && legs.length) say("warning", "legs", `With strategy ${show(strategy)} the legs are ignored.`, 'Use strategy "custom" to trade your own legs.');
    return;
  }
  if (!Array.isArray(legs)) return;
  legs.forEach((leg, i) => {
    if (!isObject(leg)) return;
    const own: Say = (severity, field, message, fix) => say(severity, field ? `legs/${i}/${field}` : `legs/${i}`, `Leg ${i + 1}: ${message}`, fix);
    for (const key of Object.keys(leg)) {
      if (!contract.leg_fields.includes(key) && !ALWAYS_FINE.includes(key)) own("warning", key, `nothing reads ${show(key)}, so it has no effect.`, `${meant(key, contract.leg_fields)}A leg has: ${contract.leg_fields.join(", ")}.`);
    }
    const mode = isBlank(leg.strikeMode) ? "" : String(leg.strikeMode).trim().toUpperCase();
    if (!isBlank(leg.strike) && mode !== "STRIKE" && !hasVariable(leg.strikeMode)) own("warning", "strikeMode", "strike is set, but without strikeMode STRIKE the run looks for offset instead.", 'Add strikeMode "STRIKE", or use offset.');
    if (mode === "STRIKE" && isBlank(leg.strike)) own("warning", "strike", "strikeMode is STRIKE, but strike is missing, so the node fails.", 'Add strike, or use strikeMode "OFFSET" with offset.');
    for (const field of ["product", "priceType", "pricetype", "price", "triggerPrice", "trigger_price", "splitSize", "splitsize", "strikeMode"]) {
      if (has(leg, field) && isBlank(leg[field])) own("warning", field, `${field} is there but empty, so the node fails.`, "Remove it to use the value of the node.");
      else if (/^(?:price|trigger_?price|splitsize)$/i.test(field) && has(leg, field) && notNumber(leg[field])) own("warning", field, `${field} must be a number, so the node fails.`, "Write a number, or remove the field.");
    }
    wholeNumber(leg.quantity, "quantity", own);
  });
}

function basketRules(data: Fields, say: Say, contract: Contract): void {
  const rows: { row: number; fields: Fields }[] = [];
  if (typeof data.orders === "string" && !hasVariable(data.orders)) {
    for (const [i, line] of data.orders.trim().split("\n").entries()) {
      if (!line.trim()) continue;
      const parts = line.split(",").map((part) => part.trim());
      if (parts.length < 4) say("warning", "orders", `Line ${i + 1} has fewer than four values, so the whole basket fails.`, "Write each line as SYMBOL,EXCHANGE,ACTION,QUANTITY.");
      else {
        if (parts.length > 4) say("warning", "orders", `Line ${i + 1} has more than four values. Everything after the quantity is ignored.`, "Set product and priceType on the node, or write orders as a list of objects.");
        rows.push({ row: i + 1, fields: { symbol: parts[0], exchange: parts[1], action: parts[2], quantity: parts[3] } });
      }
    }
  } else if (Array.isArray(data.orders)) {
    data.orders.forEach((row, i) => {
      if (isObject(row)) rows.push({ row: i + 1, fields: row });
      else say("warning", "orders", `Entry ${i + 1} is not an object, so the whole basket fails.`, "Give it symbol, exchange, action and quantity.");
    });
  } else if (!isBlank(data.orders) && typeof data.orders !== "string") say("warning", "orders", "orders must be a text with one order on each line, or a list of objects.", "Write each line as SYMBOL,EXCHANGE,ACTION,QUANTITY.");

  for (const { row, fields } of rows) {
    const own: Say = (severity, _, message, fix) => say(severity, "orders", `Row ${row}: ${message}`, fix);
    for (const field of ["symbol", "exchange", "action", "quantity"]) if (isBlank(fields[field])) own("warning", field, `${field} is missing, so the whole basket fails.`, `Add ${field}.`);
    for (const field of ["exchange", "action", "product", "pricetype", "priceType"]) {
      const allowed = contract.enums[field]!;
      if (text(fields[field]) && !allowed.includes(fields[field].trim().toUpperCase())) own("warning", field, `${show(fields[field])} is not a valid ${field}, so the whole basket fails.`, `${meant(fields[field], allowed)}Use ${options(allowed)}.`);
    }
    if (!isBlank(fields.quantity) && !hasVariable(fields.quantity) && positive(fields.quantity) === null) own("warning", "quantity", `${show(fields.quantity)} is not a quantity, so the whole basket fails.`, "Use a whole number of 1 or more.");
    wholeNumber(fields.quantity, "quantity", own, "the whole basket fails");
  }
}
