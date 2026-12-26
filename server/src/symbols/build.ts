import {
  alsoOn, checkThere, compose, CRYPTO_PAGE, EXAMPLES, EXCHANGES, FORMAT_ONLY, FORMAT_PAGE, hints, indexExchange, inWords, isCoin, knownName, mayHave, partList, readDay, strikeText, tradedOn, unknownCoin,
  type Indices, type Kind, type Market, type Parts, type Right,
} from "./format.ts";

export interface Wanted {
  market: Market;
  kind: Kind;
  base: string;
  expiry?: string;
  strike?: number;
  right?: Right;
  exchange?: string;
}

export interface Built {
  valid: boolean;
  symbol?: string;
  exchange?: string;
  other_exchanges?: string[];
  in_words?: string;
  parts?: Record<string, string>;
  problems?: string[];
  notes?: string[];
  example?: string;
  check: string;
  page: string;
}

const QUOTES = "INR|USDT|USDC|USD";

/** The base as it stands in a symbol. `problem` says why it cannot be used. */
function readBase({ market, kind, base }: Wanted, indices: Indices): { base: string; note?: string; problem?: string } {
  const typed = base.trim();
  const text = typed.toUpperCase().replace(/^(NSE|BSE|NFO|BFO|CDS|BCD|MCX|NCDEX|NCO|CRYPTO|NSE_INDEX|BSE_INDEX):/, "");
  const done = (out: string) => ({ base: out, ...(out !== typed && { note: `I used "${out}" for "${typed}".` }) });
  if (market === "india") {
    const known = kind === "equity" ? undefined : knownName(text, indices);
    if (known) return done(known);
    const plain = text.replace(/-EQ$|\.NS$|\.BO$/, "");
    if (/^[A-Z0-9][A-Z0-9&-]*$/.test(plain)) return done(plain);
    return { base: plain, problem: `"${typed}" is not a symbol. Use the short name of the exchange, such as RELIANCE or BAJAJ-AUTO; the search endpoint finds it from a company name.` };
  }
  if (kind === "spot") {
    const pair = text.replace(/[/_\s-]/g, "");
    const separated = pair !== text;
    if (/^[A-Z0-9]+$/.test(pair) && (separated || new RegExp(`^.+(${QUOTES})$`).test(pair))) return done(pair);
    return { base: pair, problem: "A spot symbol names both coins of the pair, for example BTCINR or BTCUSDT." };
  }
  const coin = text.replace(/(\.P|[-_ ]?PERP|FUT)$/, "").replace(new RegExp(`(?<=.)[/_ -]?(${QUOTES})(:\\w+)?$`), "");
  if (/^[A-Z0-9]+$/.test(coin)) return done(coin);
  return { base: coin, problem: `"${typed}" is not the short name of a coin, such as BTC or ETH.` };
}

export function buildSymbol(wanted: Wanted, indices: Indices, today: Date): Built {
  const { market, kind } = wanted;
  const page = market === "crypto" ? CRYPTO_PAGE : FORMAT_PAGE;
  const example = EXAMPLES[market][kind];
  const problems: string[] = [];
  const notes: string[] = [];
  const no = (): Built => ({ valid: false, problems, ...(example && { example }), check: FORMAT_ONLY, page });

  if (!example) {
    problems.push(market === "india" ? `"${kind}" is a crypto word. For India use equity, index, future or option.` : `"${kind}" is an Indian market word. For crypto use spot, perpetual, future or option.`);
    return no();
  }
  const read = readBase(wanted, indices);
  if (read.problem) problems.push(read.problem);
  if (read.note) notes.push(read.note);

  const parts: Parts = { kind, base: read.base };
  if (kind === "future" || kind === "option") {
    const day = wanted.expiry ? readDay(wanted.expiry) : `A ${kind} needs its expiry date. The expiry endpoint lists the dates.${market === "crypto" && kind === "future" ? " For a future without an expiry use the kind perpetual." : ""}`;
    if (typeof day === "string") problems.push(day);
    else parts.expiry = day;
  } else if (wanted.expiry) notes.push(`The expiry was left out: a symbol of the kind ${kind} has none.`);
  if (kind === "option") {
    const strike = wanted.strike === undefined ? null : strikeText(wanted.strike);
    if (strike) parts.strike = strike;
    else problems.push(wanted.strike === undefined ? "An option needs a strike price." : `${wanted.strike} is not a strike price.`);
    if (wanted.right) parts.right = wanted.right;
    else problems.push("An option needs CE (call) or PE (put).");
  } else if (wanted.strike !== undefined || wanted.right) notes.push(`Strike and CE or PE were left out: they belong to options only.`);

  // The exchange: the one asked for if it fits, else the usual one.
  const usual = market === "crypto" ? "CRYPTO" : kind === "equity" ? "NSE" : kind === "index" ? indexExchange(parts.base, indices) : (tradedOn(parts.base) ?? "NFO");
  const asked = wanted.exchange?.trim().toUpperCase();
  let exchange = usual;
  if (asked) {
    const known = EXCHANGES[asked];
    exchange = asked;
    if (!known) notes.push(`The exchange ${asked} is unknown to me. OpenAlgo may support it in a newer version, so check it with the connected broker. The symbol follows the usual format.`);
    else if (known.market !== market) problems.push(market === "crypto" ? `${asked} is an Indian exchange. All crypto symbols use the exchange CRYPTO.` : `CRYPTO is for crypto symbols. ${usual ? `Use ${usual}.` : "Use the Indian exchange of the contract."}`);
    else if (!known.kinds.includes(kind)) problems.push(`${asked} (${known.name}) has no symbols of the kind ${kind}.${usual ? ` Use ${usual}.` : ""}`);
    else if (usual && market === "india" && kind !== "equity" && usual !== asked && (tradedOn(parts.base) || kind === "index") && !mayHave(asked, parts.base)) problems.push(`${parts.base} belongs to ${usual}, not to ${asked}.`);
    else if (usual && usual !== asked && mayHave(asked, parts.base) && !alsoOn(parts.base).includes(asked)) notes.push(checkThere(asked, parts.base));
  } else if (market === "india") {
    if (kind === "index" && !usual) notes.push("The docs page does not list this index. The exchange is NSE_INDEX, BSE_INDEX, MCX_INDEX or GLOBAL_INDEX; the search endpoint tells which.");
    if ((kind === "future" || kind === "option") && !tradedOn(parts.base)) notes.push("I took NFO, which is right for a share of NSE. Contracts of BSE are on BFO, currencies on CDS or BCD, commodities on MCX, NCDEX or NCO.");
  }
  if (market === "crypto") {
    const coin = kind === "spot" ? parts.base.replace(new RegExp(`(?<=.)(${QUOTES}|BTC|ETH)$`), "") : parts.base;
    const indian = knownName(coin, indices);
    if (indian) problems.push(`${indian} belongs to the Indian market (${tradedOn(indian) ?? indexExchange(indian, indices)}), not to crypto.`);
    else if (!isCoin(coin)) notes.push(unknownCoin(coin));
  }
  if (problems.length) return no();

  notes.push(...hints(market, parts, today));
  const others = kind === "equity" ? ["NSE", "BSE"].filter((e) => e !== exchange) : kind === "index" || !usual || market === "crypto" ? [] : [usual, ...alsoOn(parts.base)].filter((e) => e !== exchange && tradedOn(parts.base));
  return {
    valid: true,
    symbol: compose(parts),
    ...(exchange && { exchange }),
    ...(others.length && { other_exchanges: others }),
    in_words: inWords(parts, exchange),
    parts: partList(parts),
    ...(notes.length && { notes }),
    check: FORMAT_ONLY,
    page,
  };
}
