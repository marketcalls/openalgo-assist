/** Finds code that sends, changes or cancels orders. This assistant explains such code and never hands it out. */

/** `client.oa_place_OrderAsync` and "place-order" both become "placeorder". */
const plainName = (token: string) => token.toLowerCase().replace(/[_-]/g, "").replace(/^oa(?=[a-z]{5})/, "").replace(/async$/, "");

/** Names that place, change or cancel orders, close positions, start a strategy that does, or leave sandbox mode. */
const ORDER_NAMES = new Set(
  ("placeorder placesmartorder smartorder basketorder splitorder modifyorder cancelorder cancelallorder cancelallorders closeposition closepositions closeallpositions " +
    "optionsorder optionsmultiorder placegttorder modifygttorder cancelgttorder gttorder placelimitorder placemarketorder strategyorder strategystart strategystop " +
    "strategycloseall strategycloseleg analyzertoggle toggleanalyzer").split(" "),
);

/** A function whose name says that it acts on orders or positions, as in `cancel_all_orders(`. Reading ones have other verbs. */
const ORDER_CALL = /^(?:place|submit|send|create|modify|cancel|fire|execute|exit|enter|squareoff|close|closeall)\w*(?:orders?|positions?)(?:safe|retry|withretry)?$/;

/** The endpoints of the REST API that only read, compute or send a message. Every other one counts as an order. */
const READ_ENDPOINTS = new Set(
  ("quotes multiquotes depth history intervals ticker symbol search expiry instruments optionchain optiongreeks multioptiongreeks optionsymbol syntheticfuture funds margin " +
    "charges orderbook tradebook positionbook holdings orderstatus openposition gttorderbook ping analyzer market telegram whatsapp discord slack pnl chart portfolio sip " +
    "sectorrotation strategy").split(" "),
);

const ORDER_RULES: [RegExp, string][] = [
  [/\bbt\s*\.\s*live\b|openalgo\.backtest\.live\b|from\s+openalgo\.backtest\s+import\s*\(?[^)\n]*\blive\b/, "starts a live session"],
  [/from\s+openalgo\s+import\s*(?:\([^)]*|[^\n]*)\bStrategy\b|\bopenalgo\s*(?:\.|::)\s*Strategy\b|\bOAStrategy\b/, "sends signals to a strategy webhook"],
  [/from\s+scripts\.(?:orders|execution|workflows)\b/, "uses helpers that place orders"],
  [/\bopenalgo\s+(?:-\S+\s+(?:[^-\s]\S*\s+)??)*(?:order\s+(?:place|smart|basket|split|modify|cancel)|gtt\s+(?:place|modify|cancel)|position\s+close|option\s+(?:multi-)?order|strategy\s+(?:start|stop|close)|analyzer\s+toggle)/, "places orders with the command line"],
  [/\bstrategy\/(?:start|stop|close)|\banalyzer\/toggle/i, "starts or stops a strategy, or switches the mode"],
  [/\b(?:strategy|strat|s)\s*(?:\.|\$|->)\s*(?:start|stop|send|signal)(?:Async)?\s*\(/i, "sends signals to a strategy webhook"],
  [/(?:\.|\$|->)\s*(?:long|short)_?(?:entry|exit)(?:Async)?\s*\(/i, "sends signals to a strategy webhook"],
  [/\baction\b["']?\s*[:=,]\s*["'](?:start|stop|(?:long|short)_(?:entry|exit)|close_(?:all|leg))["']/i, "is the message of a strategy webhook"],
  [/\b(?:place|cancel|modify|submit|send|exit|close)_?with_?retry\b/i, "uses helpers that place orders"],
  [/\b(?:OrderSend|CTrade|EnterLong|EnterShort|EnterLongLimit|EnterShortLimit|SubmitOrder\w*)\b|\btrade\s*\.\s*(?:Buy|Sell)\s*\(/, "places orders in the platform"],
];

/** `{"action": "BUY", "quantity": 1}` is an order, whoever posts it. A list of positions is for the margin, and an order book is an answer. */
export function orderBody(code: string): boolean {
  if (/["']positions["']/.test(code)) return false;
  if (/["']?apikey["']?\s*:/i.test(code) && /["']?action["']?\s*:/i.test(code)) return true;
  return /"action"\s*:/.test(code) && /"(?:quantity|pricetype|position_size)"\s*:/.test(code) && !/"(?:status|data|mode|order_status|average_price)"\s*:/.test(code);
}

/**
 * Why an example is left out, or null. It is careful: it may refuse a harmless example, and must not let one through
 * that sends an order. Reading order and position books and the simulated orders of a backtest are fine.
 */
export function sendsOrders(code: string): string | null {
  // "/place" + "order" and "place-order" are the name as well.
  const text = code.replace(/(["'`])\s*[+.]?\s*\1/g, "").replace(/([A-Za-z])-(?=[A-Za-z])/g, "$1");
  for (const [token] of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    if (ORDER_NAMES.has(plainName(token))) return `uses ${token}`;
  }
  for (const [, token] of text.matchAll(/([A-Za-z_]\w*)\s*\(/g)) {
    if (ORDER_CALL.test(plainName(token!))) return `calls ${token}`;
  }
  for (const [rule, why] of ORDER_RULES) if (rule.test(code)) return why;
  const module = /import\s+openalgo\.backtest\s+as\s+(\w+)|from\s+openalgo\s+import\s+backtest(?:\s+as\s+(\w+))?/.exec(code);
  if (module && new RegExp(`\\b${module[1] ?? module[2] ?? "backtest"}\\s*\\.\\s*live\\b`).test(code)) return "starts a live session";
  for (const [, endpoint] of code.matchAll(/\/api\/v\d+\/([A-Za-z][\w-]*)/g)) {
    if (!READ_ENDPOINTS.has(plainName(endpoint!))) return `calls /api/v1/${endpoint}`;
  }
  for (const line of code.split("\n")) {
    if (/webhook/i.test(line) && !/discord|slack|telegram|whatsapp/i.test(line)) return "posts to a webhook";
  }
  const posts = /\.post\s*\(|\bfetch\s*\(|\burlopen\s*\(|\bcurl\b|UrlFetchApp|http\.Post|axios|\brequest\s*\(/i.test(code);
  const payload = ["action", "(?:pricetype|price_type|product)", "(?:quantity|qty)"].every((key) => new RegExp(`\\b${key}\\b["']?\\s*[:=]`).test(code));
  if (posts && payload && !/\/(?:margin|charges)\b/.test(code)) return "posts an order";
  return null;
}

/* ---- Order code on pages that a user can read ---- */

/** Stands before each block of order code in a text. */
export const ORDER_MARK = "[order code from the page, explain only]";
/** A whole order script is not repeated. What it does stands in the words around it. */
const LONG_SCRIPT = 1_500;

const leftOut = (url: string) => `[order code left out: it is on ${url}]`;

/** The first line of a text that holds order code, or nothing. */
export function orderWarning(text: string, url: string): string {
  if (!text.includes(ORDER_MARK) && !text.includes("[order code left out")) return "";
  return `Note: this part contains code that sends, changes or cancels orders. Explain in words what it does and link ${url}. Do not copy, adapt or complete that code. Connecting to orders is the user's own step, first in sandbox (Analyzer) mode.`;
}

/** Only addresses of endpoints: "Local Host: POST http://127.0.0.1:5000/api/v1/placeorder". */
const onlyAddresses = (code: string) => code.trim().split("\n").every((line) => /^[\w /()-]*:?\s*(?:(?:GET|POST)\s+)?(?:https?:\/\/|\/)\S*$/.test(line.trim()));

/** A drawing, a list of files or a table of settings may name an order endpoint and does nothing. */
const isNoCode = (code: string, language: string) => /[\u2500-\u257f]/.test(code) || /^(?:env|dotenv|sql|text|txt|ini)$/i.test(language) || onlyAddresses(code);

/** Marks the blocks of a Markdown text that hold order code. A whole script is left out, unless `keepLong` is set. */
export function markOrderCode(markdown: string, url: string, keepLong = false): string {
  return markdown.replace(/^([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n?^[ \t]*\2[ \t]*$/gm, (block, indent: string, _fence: string, language: string, code: string) => {
    if ((!sendsOrders(code) && !orderBody(code)) || isNoCode(code, language.trim())) return block;
    return code.length > LONG_SCRIPT && !keepLong ? `${indent}${leftOut(url)}` : `${indent}${ORDER_MARK}\n${block}`;
  });
}
