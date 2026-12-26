/** What an OpenAlgo symbol consists of. No Node API here: this runs in the Worker. */

export type Market = "india" | "crypto";
export const KINDS = ["equity", "index", "future", "option", "spot", "perpetual"] as const;
export type Kind = (typeof KINDS)[number];
export type Right = "CE" | "PE";

export interface Exchange {
  market: Market;
  name: string;
  kinds: Kind[];
}

/** Every exchange code of the server. The build compares this list with `utils/constants.py`. */
export const EXCHANGES: Record<string, Exchange> = {
  NSE: { market: "india", name: "NSE shares", kinds: ["equity"] },
  BSE: { market: "india", name: "BSE shares", kinds: ["equity"] },
  NFO: { market: "india", name: "NSE futures and options", kinds: ["future", "option"] },
  BFO: { market: "india", name: "BSE futures and options", kinds: ["future", "option"] },
  CDS: { market: "india", name: "NSE currency", kinds: ["future", "option"] },
  BCD: { market: "india", name: "BSE currency", kinds: ["future", "option"] },
  MCX: { market: "india", name: "MCX commodities", kinds: ["future", "option"] },
  NCDEX: { market: "india", name: "NCDEX commodities", kinds: ["future", "option"] },
  NCO: { market: "india", name: "NSE commodities", kinds: ["future", "option"] },
  NSE_INDEX: { market: "india", name: "NSE indices, prices only", kinds: ["index"] },
  BSE_INDEX: { market: "india", name: "BSE indices, prices only", kinds: ["index"] },
  MCX_INDEX: { market: "india", name: "MCX indices, prices only", kinds: ["index"] },
  GLOBAL_INDEX: { market: "india", name: "global indices, prices only", kinds: ["index"] },
  CRYPTO: { market: "crypto", name: "crypto", kinds: ["spot", "perpetual", "future", "option"] },
};

/** The index names on the docs page, by exchange code. Comes from `data/markets/indices.json`. */
export type Indices = Record<string, string[]>;

export const FORMAT_ONLY =
  "This checks only how the symbol is written. Whether the contract is listed, and its lot size, tick size and freeze quantity, comes from the search or symbol endpoint of your own OpenAlgo.";
export const FORMAT_PAGE = "https://docs.openalgo.in/symbol-format";
export const CRYPTO_PAGE = "https://docs.openalgo.in/crypto/exchanges";

/**
 * Where the futures and options of an underlying trade: docs page flow-editor/node-reference, and of the server
 * INDEX_DERIVATIVE_UNDERLYINGS, utils/mcx_contracts.py and docs/prompt/symbol-format.md (NCO).
 */
const TRADED_ON: [string, string[]][] = [
  ["NFO", ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50", "NIFTYFPI"]],
  ["BFO", ["SENSEX", "BANKEX", "SENSEX50"]],
  [
    "MCX",
    ("GOLD GOLDM GOLDGUINEA GOLDPETAL GOLDTEN SILVER SILVERM SILVERMIC SILVER100 CRUDEOIL CRUDEOILM NATURALGAS NATGASMINI COPPER ZINC ZINCMINI LEAD LEADMINI ALUMINIUM ALUMINI NICKEL " +
      "MCXBULLDEX MCXMETLDEX MENTHAOIL COTTON COTTONOIL KAPAS CARDAMOM ELECDMBL STEELREBAR").split(" "),
  ],
  [
    "NCO",
    ("GOLDMINI GOLD10GM GOLD1GM GOLDGUINEA8GM SILVERMINI SILVERMICRO WTICRUDEOIL WTICRUDEOILMINI BRENTCRUDEOIL BRENTCRUDEOILMINI NATURALGASHENRYHUB NATURALGASMINI ELECTRICITYFUTURES " +
      "ALUMINIUMFUTURES ALUMINIUMMINIFUTURES LEADFUTURES LEADMINIFUTURES ZINCFUTURES ZINCMINIFUTURES NICKELFUTURES").split(" "),
  ],
  ["CDS", ["USDINR", "EURINR", "GBPINR", "JPYINR"]],
];
const DERIVATIVES = new Map(TRADED_ON.flatMap(([exchange, names]) => names.map((name) => [name, exchange] as const)));

/** The exchange of a contract when the docs name it. Government bonds (726GS2033) trade with the currencies. */
export const tradedOn = (base: string): string | undefined => DERIVATIVES.get(base) ?? (/^\d{3,4}GS\d{4}$/.test(base) ? "CDS" : undefined);
/** The other exchange of an underlying that has two: NSE and BSE have the currencies, MCX and NCO some commodities. */
export const alsoOn = (base: string): string[] => (tradedOn(base) === "CDS" ? ["BCD"] : ["GOLD", "SILVER", "COPPER", "ALUMINI"].includes(base) ? ["NCO"] : []);
/** May this exchange have the underlying, although the usual one is another? Every exchange for commodities can list one. */
export const mayHave = (exchange: string, base: string): boolean => alsoOn(base).includes(exchange) || (["MCX", "NCO", "NCDEX"].includes(exchange) && ["MCX", "NCO"].includes(tradedOn(base) ?? ""));
export const checkThere = (exchange: string, base: string): string => `The usual exchange of ${base} is ${tradedOn(base)}. The search endpoint tells whether ${exchange} has this contract too.`;
/** Underlyings whose level is far above 1,000, so that a strike below it is a misread symbol. */
export const isIndexUnderlying = (base: string): boolean => ["NFO", "BFO"].includes(DERIVATIVES.get(base) ?? "");

/** Everyday names of indices and commodities, and what OpenAlgo calls them. */
const ALIASES: Record<string, string> = {
  NIFTY50: "NIFTY",
  NIFTYBANK: "BANKNIFTY",
  NIFTYFINSERVICE: "FINNIFTY",
  NIFTYFINANCIALSERVICES: "FINNIFTY",
  NIFTYMIDSELECT: "MIDCPNIFTY",
  NIFTYMIDCAPSELECT: "MIDCPNIFTY",
  MIDCAPNIFTY: "MIDCPNIFTY",
  NIFTYNEXT50: "NIFTYNXT50",
  BSESENSEX: "SENSEX",
  BSEBANKEX: "BANKEX",
  VIX: "INDIAVIX",
};

const letters = (text: string) => text.toUpperCase().replace(/[^A-Z0-9&]/g, "");

/** The OpenAlgo name of an index, or of a commodity written with a space, when it is a known one. */
export function knownName(text: string, indices: Indices): string | undefined {
  const name = letters(text);
  return ALIASES[name] ?? (DERIVATIVES.has(name) ? name : Object.values(indices).some((names) => names.includes(name)) ? name : undefined);
}

export function indexExchange(name: string, indices: Indices): string | undefined {
  return Object.entries(indices).find(([, names]) => names.includes(name))?.[0];
}

const COINS = new Set("USDT USDC BTC ETH SOL XRP BNB DOGE ADA TRX AVAX LINK DOT MATIC POL LTC BCH SHIB PEPE SUI TON NEAR UNI AAVE ATOM ARB OP APT XAUT PAXG HYPE FIL ETC XLM 1INCH".split(" "));
export const isCoin = (name: string): boolean => COINS.has(name);
export const unknownCoin = (name: string): string => `${name} is not a coin that I know. The search endpoint with the exchange CRYPTO tells whether your OpenAlgo has it.`;

export const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const MONTH = `(?:${MONTHS.join("|")})`;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface Day {
  day: number;
  /** 1 to 12 */
  month: number;
  year: number;
}

export const pad = (n: number) => String(n).padStart(2, "0");
const utc = ({ day, month, year }: Day) => new Date(Date.UTC(year, month - 1, day));

export function isRealDay(d: Day): boolean {
  const date = utc(d);
  return d.month >= 1 && d.month <= 12 && date.getUTCDate() === d.day && date.getUTCMonth() === d.month - 1;
}

/** 28 March 2024 as 28MAR24 */
export const expiryCode = (d: Day) => `${pad(d.day)}${MONTHS[d.month - 1]}${pad(d.year % 100)}`;
export const isoDay = (d: Day) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
export const dayInWords = (d: Day) => `${WEEKDAYS[utc(d).getUTCDay()]}, ${d.day} ${MONTH_NAMES[d.month - 1]} ${d.year}`;
export const monthInWords = (month: number, year: number) => `${MONTH_NAMES[month - 1]} ${year}`;
export const isWeekend = (d: Day) => [0, 6].includes(utc(d).getUTCDay());
export const isPast = (d: Day, today: Date) => utc(d).getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());

/** An expiry as people write it. Text means: this is why it cannot be used. */
export function readDay(text: string): Day | string {
  const t = text.trim().toUpperCase().replace(/(\d)(ST|ND|RD|TH)\b/g, "$1");
  let match = new RegExp(`^(\\d{1,2})[\\s/.-]*(${MONTH})[A-Z]*[\\s,/.-]*(\\d{4}|\\d{2})$`).exec(t);
  let day: Day | null = match && { day: Number(match[1]), month: MONTHS.indexOf(match[2]!) + 1, year: Number(match[3]) + (match[3]!.length === 2 ? 2000 : 0) };
  if (!day) {
    match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    day = match && { day: Number(match[3]), month: Number(match[2]), year: Number(match[1]) };
  }
  if (!day) {
    if (new RegExp(`^(${MONTH})[A-Z]*[\\s-]*(\\d{4}|\\d{2})$|^\\d{2}(${MONTH})$`).test(t)) return `"${text}" has no day. A symbol always holds the full expiry date, also for a monthly contract. The expiry endpoint lists the dates.`;
    if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(t)) return `"${text}" can be read in two ways, day first or month first. Write the month in letters, such as 28MAR24, or the date as 2024-03-28.`;
    return `"${text}" is not a date I can read. Write it as 28MAR24, 28-MAR-24 or 2024-03-28.`;
  }
  if (!isRealDay(day)) return `"${text}" is not a date in the calendar.`;
  if (day.year < 2000 || day.year > 2099) return `The year of "${text}" cannot be written with two digits.`;
  return day;
}

/** A strike as in a symbol: 20800, 292.5. Never 292.50 or 20800.0. Null when it is not a price. */
export function strikeText(strike: number | string): string | null {
  const text = String(strike).replaceAll(",", "").trim();
  if (!/^\d{1,9}(\.\d{1,8})?$/.test(text) || Number(text) <= 0) return null;
  return text.replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export interface Parts {
  kind: Kind;
  base: string;
  expiry?: Day;
  strike?: string;
  right?: Right;
}

/** The symbol of complete parts. For spot, `base` is the pair; for a perpetual, the coin. */
export function compose({ kind, base, expiry, strike, right }: Parts): string {
  if (kind === "future") return `${base}${expiryCode(expiry!)}FUT`;
  if (kind === "option") return `${base}${expiryCode(expiry!)}${strike}${right}`;
  return kind === "perpetual" ? `${base}USDFUT` : base;
}

export function inWords(parts: Parts, exchange?: string): string {
  const where = exchange ? `, exchange ${exchange}` : "";
  const expires = parts.expiry ? `, expires on ${dayInWords(parts.expiry)}` : "";
  switch (parts.kind) {
    case "equity":
      return `The share ${parts.base}${where}.`;
    case "index":
      return `The index ${parts.base}${where}. ${isIndexUnderlying(parts.base) || tradedOn(parts.base) ? "An index gives prices only; its futures and options can be traded." : "An index gives prices only and cannot be traded."}`;
    case "future":
      return `Future on ${parts.base}${expires}${where}.`;
    case "option":
      return `${parts.right === "CE" ? "Call" : "Put"} option (${parts.right}) on ${parts.base}, strike ${parts.strike}${expires}${where}.`;
    case "spot":
      return `The spot pair ${parts.base}${where}.`;
    case "perpetual":
      return `Perpetual future on ${parts.base}, without an expiry date${where}.`;
  }
}

/** The parts as they go into an answer. */
export function partList({ kind, base, expiry, strike, right }: Parts): Record<string, string> {
  return { kind, base, ...(expiry && { expiry: isoDay(expiry) }), ...(strike && { strike }), ...(right && { right }) };
}

export const EXAMPLES: Record<Market, Partial<Record<Kind, string>>> = {
  india: { equity: "INFY", index: "NIFTY", future: "BANKNIFTY24APR24FUT", option: "NIFTY28MAR2420800CE" },
  crypto: { spot: "BTCINR", perpetual: "BTCUSDFUT", future: "BTC28FEB25FUT", option: "BTC19DEC2644500CE" },
};

/** Things worth knowing about a correct contract. */
export function hints(market: Market, parts: Parts, today: Date): string[] {
  const out: string[] = [];
  if (parts.expiry && isPast(parts.expiry, today)) out.push("This expiry date is in the past. Brokers serve the prices and history of a contract only while it trades.");
  if (market === "india" && parts.expiry && isWeekend(parts.expiry)) out.push("This expiry date is a weekend, which is unusual in India. Check it with the expiry endpoint.");
  if (market === "crypto") {
    if (parts.kind === "future") out.push("Dated crypto futures exist on Delta Exchange only. CoinDCX has perpetual futures.");
    if (parts.kind === "option") out.push("On CoinDCX, options are for viewing only: orders are not possible through its API. Delta Exchange accepts them.");
    if (parts.kind === "perpetual") out.push("Quantity 1 means one contract on Delta Exchange, but one whole coin on CoinDCX.");
  }
  return out;
}
