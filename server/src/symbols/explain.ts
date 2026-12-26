import {
  alsoOn, checkThere, compose, CRYPTO_PAGE, EXCHANGES, FORMAT_ONLY, FORMAT_PAGE, hints, indexExchange, inWords, isCoin, isIndexUnderlying, isRealDay, knownName, mayHave, MONTH,
  monthInWords, MONTHS, pad, partList, strikeText, tradedOn, unknownCoin, type Day, type Indices, type Kind, type Market, type Parts, type Right,
} from "./format.ts";

export interface Explained {
  valid: boolean;
  symbol: string;
  exchange?: string;
  in_words?: string;
  parts?: Record<string, string>;
  problems?: string[];
  correct_symbol?: string;
  still_needed?: string[];
  notes?: string[];
  check: string;
  page: string;
}

/** What a text says, however it is written. */
interface Reading {
  kind: Kind;
  base: string;
  day?: number;
  month?: number;
  year?: number;
  strike?: string;
  right?: Right;
  market?: Market;
  /** Where this way of writing comes from. */
  origin?: string;
  /** Only a base and a date: FUT, or strike and CE or PE, are missing. */
  noEnding?: true;
}

const M = MONTH;
const month = (name: string) => MONTHS.indexOf(name.slice(0, 3)) + 1;
const year = (text: string) => Number(text) + (text.length === 2 ? 2000 : 0);
const right = (text: string): Right => (text.startsWith("C") ? "CE" : "PE");
const DELTA = "This is how Delta Exchange itself writes it.";
const COINDCX = "This is how CoinDCX itself writes it.";
const BROKER = "Some brokers write it this way.";

/** Ways of writing that belong to one broker, website or library. Tried before everything else. */
const FOREIGN: [RegExp, (m: string[]) => Reading][] = [
  [/^([CP])-([A-Z0-9]+)-([\d.]+)-(\d{2})(\d{2})(\d{2})$/, (m) => ({ kind: "option", market: "crypto", base: m[2]!, strike: m[3], day: Number(m[4]), month: Number(m[5]), year: year(m[6]!), right: right(m[1]!), origin: DELTA })],
  [new RegExp(`^([A-Z0-9]+)-(\\d{1,2})(${M})(\\d{2})-([\\d.]+)-([CP])(-USDT?)?$`), (m) => ({ kind: "option", market: "crypto", base: m[1]!, day: Number(m[2]), month: month(m[3]!), year: year(m[4]!), strike: m[5], right: right(m[6]!), origin: COINDCX })],
  [new RegExp(`^([A-Z0-9]+?)USDT?(\\d{2})(${M})(20\\d{2})$`), (m) => ({ kind: "future", market: "crypto", base: m[1]!, day: Number(m[2]), month: month(m[3]!), year: year(m[4]!), origin: DELTA })],
  [/^S:B-([A-Z0-9]+)_([A-Z]+)$/, (m) => ({ kind: "spot", market: "crypto", base: m[1]! + m[2]!, origin: COINDCX })],
  [/^B-([A-Z0-9]+)_USDT$/, (m) => ({ kind: "perpetual", market: "crypto", base: m[1]!, origin: COINDCX })],
  [/^([A-Z0-9]+?)USDT?\.P$/, (m) => ({ kind: "perpetual", market: "crypto", base: m[1]!, origin: "The ending .P for perpetual futures comes from chart websites." })],
  [/^([A-Z0-9]+)\/USD[TC]?:USD[TC]?$/, (m) => ({ kind: "perpetual", market: "crypto", base: m[1]!, origin: "This is how the CCXT library writes a perpetual future." })],
  [/^([A-Z0-9]+?)[-_/]?(?:USDT?)?[-_]?PERP$/, (m) => ({ kind: "perpetual", market: "crypto", base: m[1]!, origin: "Other exchanges write PERP." })],
  [/^([A-Z0-9]+)-USD$/, (m) => ({ kind: "perpetual", market: "crypto", base: m[1]!, origin: "This is how Yahoo Finance writes a coin's price. The nearest contract in OpenAlgo is the perpetual future; the spot pairs are written against INR or USDT." })],
  [/^([A-Z0-9]{2,})[/_-](INR|USDT|USDC|BTC|ETH)$/, (m) => ({ kind: "spot", market: "crypto", base: m[1]! + m[2]!, origin: "The two coins of a pair are written together." })],
  [/^([A-Z&][A-Z0-9&-]*?)(\d!|-I{1,3})$/, (m) => ({ kind: "future", base: m[1]!, origin: "This is a continuous future of a chart program. An OpenAlgo symbol always names one contract with its expiry date." })],
  [/^\^(NSEI|NSEBANK|BSESN)$/, (m) => ({ kind: "index", market: "india", base: { NSEI: "NIFTY", NSEBANK: "BANKNIFTY", BSESN: "SENSEX" }[m[1]!]!, origin: "This is how Yahoo Finance writes it." })],
  [/^([A-Z0-9&-]+)\.(NS|BO)$/, (m) => ({ kind: "equity", market: "india", base: m[1]!, origin: "This is how Yahoo Finance writes it." })],
  [/^([A-Z0-9&-]+)-(EQ|BE|BZ|SM|ST)$/, (m) => ({ kind: "equity", market: "india", base: m[1]!, origin: `${BROKER} OpenAlgo leaves out the series, such as -EQ.` })],
];

const OPTION = new RegExp(`^([A-Z0-9&-]+?)(\\d{2})(${M})(\\d{2})(\\d+(?:\\.\\d+)?)(CE|PE)$`);
const FUTURE = new RegExp(`^([A-Z0-9&-]+?)(\\d{2})(${M})(\\d{2})FUT$`);

const standard = (text: string): Reading | null => {
  let m = OPTION.exec(text);
  if (m) return { kind: "option", base: m[1]!, day: Number(m[2]), month: month(m[3]!), year: year(m[4]!), strike: m[5], right: right(m[6]!) };
  m = FUTURE.exec(text);
  if (m) return { kind: "future", base: m[1]!, day: Number(m[2]), month: month(m[3]!), year: year(m[4]!) };
  m = /^([A-Z0-9]+?)USDT?FUT$/.exec(text);
  return m && { kind: "perpetual", market: "crypto", base: m[1]! };
};

/** NIFTY28MAR202420800CE */
const longYear = (text: string): Reading | null => {
  const m = new RegExp(`^([A-Z0-9&-]+?)(\\d{2})(${M})(20\\d{2})(\\d+(?:\\.\\d+)?)(CE|PE)$`).exec(text);
  return m && { kind: "option", base: m[1]!, day: Number(m[2]), month: month(m[3]!), year: year(m[4]!), strike: m[5], right: right(m[6]!), origin: "The year has two digits in OpenAlgo." };
};

/** Forms without a day, or with the date in digits. */
const compact = (text: string): Reading | null => {
  // NIFTY24APR20800CE: year and month, no day.
  let m = new RegExp(`^([A-Z&-]+)(\\d{2})(${M})(\\d{1,6}(?:\\.\\d+)?)(CE|PE)$`).exec(text);
  if (m) return { kind: "option", base: m[1]!, month: month(m[3]!), year: year(m[2]!), strike: m[4], right: right(m[5]!), origin: BROKER };
  m = new RegExp(`^([A-Z&-]+)(\\d{2})(${M})FUT$`).exec(text);
  if (m) return { kind: "future", base: m[1]!, month: month(m[3]!), year: year(m[2]!), origin: BROKER };
  // NIFTY2441820800CE: year, month as one sign (O, N, D for the last three), day.
  m = /^([A-Z&-]+)(\d{2})([1-9OND])(\d{2})(\d+(?:\.\d+)?)(CE|PE)$/.exec(text);
  if (m) return { kind: "option", base: m[1]!, day: Number(m[4]), month: "OND".includes(m[3]!) ? 10 + "OND".indexOf(m[3]!) : Number(m[3]), year: year(m[2]!), strike: m[5], right: right(m[6]!), origin: BROKER };
  return null;
};

/** Dates as people write them inside a symbol: 28MAR24, 28 March 2024, 29 DEC. The third part is every digit that follows. */
const WRITTEN_DAY = /(\d{1,2})[ /-]?(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEP(?:T|TEMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)(?=[^A-Z]|FUT|CE|PE|[CP]\d|CALL|PUT|$)([ ',/-]*)(\d*)/;

/**
 * Any order, any spaces: finds the date, then strike, right and base in what is left. The year counts only when it
 * stands alone: in "29 DEC 24500 CE" the 24 belongs to the strike.
 */
const loose = (text: string, indices: Indices, lastYear: number, whole: (text: string) => Reading | null): Reading | null => {
  const spaced = text.replace(/[_,;|]+/g, " ").replace(/\s+/g, " ").trim();
  let left = spaced;
  let date: Pick<Reading, "day" | "month" | "year"> = {};
  const day = WRITTEN_DAY.exec(spaced);
  const iso = /(20\d{2})-(\d{2})-(\d{2})/.exec(spaced);
  const numbers = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})(?!\d)/.exec(spaced);
  const onlyMonth = new RegExp(`(?<![A-Z])(${M})[A-Z]*?[ '-]*(20\\d{2})(?!\\d)`).exec(spaced);
  if (iso) {
    date = { day: Number(iso[3]), month: Number(iso[2]), year: Number(iso[1]) };
    left = spaced.replace(iso[0], " ");
  } else if (day) {
    const [all, number, name, between, digits] = day as unknown as string[];
    // "28MAR2420800 CE" is the written form with a space in it.
    const written = digits!.length > 4 && !between ? whole(spaced.replace(/ /g, "")) : null;
    if (written) return written;
    const isYear = digits!.length === 2 || (digits!.length === 4 && digits!.startsWith("20") && Number(digits) <= lastYear);
    date = { day: Number(number), month: month(name!), ...(isYear && { year: year(digits!) }) };
    left = `${spaced.slice(0, day.index)} ${isYear ? "" : digits} ${spaced.slice(day.index + all!.length)}`;
  } else if (onlyMonth) {
    date = { month: month(onlyMonth[1]!), year: year(onlyMonth[2]!) };
    left = spaced.replace(onlyMonth[0], " ");
  } else if (numbers) {
    const [a, b] = [Number(numbers[1]), Number(numbers[2])];
    if (a > 12 || b > 12) date = { day: Math.max(a, b), month: Math.min(a, b), year: Number(numbers[3]) };
    left = spaced.replace(numbers[0], " ");
  } else if (!/(?:FUT|\d ?(?:CE|PE|CALL|PUT))$/.test(spaced)) return null;

  // The base is the first word, or the letters in front. Known names may hold digits or a space.
  left = left.replace(/FUT$/, " FUT");
  const front = /^[ -]*((?:NIFTY ?(?:50|BANK|NEXT ?50|NXT50|FIN SERVICE|MID SELECT)|SENSEX ?50|BANK NIFTY|CRUDE OIL(?: M)?|NATURAL GAS)(?![A-Z0-9])|\d{3,4}GS\d{4}|1INCH|[A-Z&][A-Z&-]*[A-Z]|[A-Z])/.exec(left);
  if (!front) return null;
  const base = knownName(front[1]!, indices) ?? front[1]!.replace(/-$/, "");
  const rest = left.slice(front[0].length).replace(/-/g, " ");
  const side = /(?<![A-Z])(CE|PE|CALL|PUT|C|P)(?![A-Z])/.exec(rest)?.[1];
  const strike = /\d+(?:\.\d+)?/.exec(rest)?.[0];
  if (/(?<![A-Z])(FUT|FUTURES?|F)(?![A-Z])/.test(rest) && !side) return { kind: "future", base, ...date };
  if (side || strike) return { kind: "option", base, ...date, ...(strike && { strike }), ...(side && { right: right(side) }) };
  return { kind: "future", base, ...date, noEnding: true };
};

export function explainSymbol(input: string, exchangeInput: string | undefined, indices: Indices, today: Date): Explained {
  const typed = input.trim();
  const problems: string[] = [];
  const notes: string[] = [];
  let text = typed.toUpperCase();
  let exchange = exchangeInput?.trim().toUpperCase() || undefined;

  // "NSE:SBIN": the exchange is a field of its own.
  const prefix = /^([A-Z][A-Z_]{2,12}) ?: ?(.+)$/.exec(text);
  if (prefix) {
    problems.push(`The exchange does not belong in the symbol. Send ${prefix[1]} in the field \`exchange\`.`);
    text = prefix[2]!;
    if (EXCHANGES[prefix[1]!]) exchange ??= prefix[1]!;
  }

  // The files of the exchanges name the kind of contract first: OPTIDX_NIFTY_29DEC2026_CE_26000.
  const listed = /^(OPT|FUT)(?:IDX|STK|CUR|COM)[ _-](.+)$/.exec(text);
  if (listed) {
    problems.push(`OpenAlgo leaves out ${listed[0].split(/[ _-]/)[0]}. The ending FUT, CE or PE says what it is.`);
    text = listed[1] === "OPT" ? listed[2]! : `${listed[2]!.replace(/[ _-](?:XX[ _-].*|FUT)$/, "")} FUT`;
  }

  // "24APR20800CE" fits the OpenAlgo form too, as 24 April 2020 and strike 800. These rules tell which reading makes sense.
  const lastYear = today.getUTCFullYear() + 6;
  const highEnough = (r: Reading) => Number(r.strike) >= (isIndexUnderlying(r.base) ? 1000 : 0.0001);
  const makesSense = (r: Reading) => r.year! <= lastYear && (r.kind !== "option" || highEnough(r));
  const cryptoAsked = exchange === "CRYPTO";
  const unknownExchange = exchange && !EXCHANGES[exchange];

  // 1. Forms of others, 2. the OpenAlgo form, 3. compact forms, 4. anything with a date, 5. a plain name.
  let reading: Reading | null = null;
  for (const [pattern, read] of FOREIGN) {
    const m = pattern.exec(text);
    if (m && (reading = read(m))) break;
  }
  if (!reading) {
    /** The OpenAlgo form and the compact ones of brokers, whichever makes sense. */
    const whole = (text: string): Reading | null => {
      const usual = standard(text);
      let other = !usual || usual.year === 2020 ? longYear(text) : null;
      if ((!other || !makesSense(other)) && (!usual || (usual.kind === "option" && !makesSense(usual)))) other = compact(text);
      if (other && !makesSense(other)) other = null;
      if (other && usual) {
        problems.push(`Read as an OpenAlgo symbol this means strike ${Number(usual.strike)} and an expiry on ${pad(usual.day!)} ${monthInWords(usual.month!, usual.year!)}, which is hardly what you want.`);
      }
      return other ?? usual;
    };
    reading = whole(text) ?? loose(text, indices, lastYear, whole);
  }
  if (!reading) {
    const name = knownName(text, indices);
    const plain = name ?? text.replace(/\s+/g, "");
    const pair = /^([A-Z0-9]+)(INR|USDT|USDC|USD|BTC|ETH)$/.exec(plain);
    const isIndex = name && indexExchange(name, indices);
    if (pair && plain !== "USDINR" && (isCoin(pair[1]!) || (/^USD|INR/.test(pair[2]!) && (cryptoAsked || pair[2] === "USDT")))) {
      reading = pair[2] === "USD" ? { kind: "perpetual", market: "crypto", base: pair[1]!, origin: `${DELTA} In OpenAlgo a perpetual future ends in FUT.` } : { kind: "spot", market: "crypto", base: plain };
    } else if (cryptoAsked && !/^[A-Z0-9]{1,12}$/.test(plain)) {
      problems.push("I cannot read this as a spot pair, perpetual, dated future or option. MOVE options, spreads and other special kinds on Delta Exchange keep the exchange's own symbol, so it can still be right: the search endpoint tells.");
      return { valid: false, symbol: typed, exchange: "CRYPTO", problems, check: FORMAT_ONLY, page: CRYPTO_PAGE };
    } else if (cryptoAsked && !isCoin(plain)) {
      const place = name && (tradedOn(name) ?? indexExchange(name, indices));
      if (place) problems.push(`${name} belongs to the Indian market and not to crypto. Its exchange is ${isIndex ? `${isIndex} for the prices${tradedOn(name) ? ` and ${tradedOn(name)} for futures and options` : ""}` : place}.`);
      else problems.push(`${unknownCoin(plain)} A share of the Indian market has the exchange NSE or BSE. Symbols of a coin look like BTCINR (spot) and BTCUSDFUT (perpetual future).`);
      return { valid: false, symbol: typed, exchange: isIndex ? isIndex : (place ?? "CRYPTO"), problems, check: FORMAT_ONLY, page: place ? FORMAT_PAGE : CRYPTO_PAGE };
    } else if (isCoin(plain) && (cryptoAsked || !exchange)) {
      problems.push(`${plain} alone is a coin and not a symbol. The spot pair is written ${plain}INR or ${plain}USDT, the perpetual future ${plain}USDFUT.`);
      return { valid: false, symbol: typed, ...(exchange && { exchange }), problems, check: FORMAT_ONLY, page: CRYPTO_PAGE };
    } else if (EXCHANGES[exchange ?? ""]?.kinds.includes("future") || (!isIndex && tradedOn(plain) && !exchange?.endsWith("_INDEX") && !unknownExchange)) {
      const on = (exchange && EXCHANGES[exchange]!.kinds.includes("future") ? exchange : tradedOn(plain))!;
      const second = [tradedOn(plain), ...alsoOn(plain)].filter((e) => e && e !== on);
      problems.push(`${plain} is only the underlying. On ${on} a symbol also has the expiry date and FUT, or the expiry date, strike and CE or PE, as in BANKNIFTY24APR24FUT and NIFTY28MAR2420800CE. The expiry endpoint lists the dates.`);
      if (second.length) notes.push(`${second.join(" and ")} may have ${plain} too.`);
      return { valid: false, symbol: typed, exchange: on, problems, still_needed: ["expiry date"], ...(notes.length && { notes }), check: FORMAT_ONLY, page: FORMAT_PAGE };
    } else if (isIndex) reading = { kind: "index", market: "india", base: plain };
    // Shares are called 3MINDIA or 63MOONS. Long numbers, or two of them, belong to a contract written in another way.
    else if (/^[A-Z0-9&]+(-[A-Z0-9]+)?$/.test(plain) && !/\s/.test(text) && !/\d{4}|\d{2}[A-Z]{1,9}\d{2}/.test(plain)) reading = { kind: exchange?.endsWith("_INDEX") ? "index" : "equity", market: "india", base: plain };
    else {
      problems.push("I cannot read this as a symbol. If it is a company name, the search endpoint finds its symbol.");
      notes.push("Shares are written like INFY, futures like BANKNIFTY24APR24FUT, options like NIFTY28MAR2420800CE, crypto perpetual futures like BTCUSDFUT.");
      return { valid: false, symbol: typed, ...(exchange && { exchange }), problems, notes, check: FORMAT_ONLY, page: FORMAT_PAGE };
    }
  }

  // What is missing or impossible in the reading.
  const needed: string[] = [];
  // A coin's future without a date is the perpetual one: BTCFUT.
  const kind = reading.kind === "future" && !reading.month && isCoin(reading.base.replace(/USDT?$/, "")) ? "perpetual" : reading.kind;
  let base = reading.base;
  const coinContract = isCoin(base.replace(/USDT?$/, "")) && (!exchange || kind === "future" || kind === "option") && !unknownExchange;
  const indian = !coinContract && knownName(base, indices);
  const market: Market = reading.market ?? (coinContract || (cryptoAsked && !indian) ? "crypto" : "india");
  if (market === "crypto" && kind !== "spot") base = base.replace(/(?<=.)USDT?$/, "");
  const official = market === "india" && kind !== "equity" ? knownName(base, indices) : undefined;
  if (official && official !== base) {
    problems.push(`OpenAlgo's name for ${base} is ${official}.`);
    base = official;
  }
  if (reading.noEnding) problems.push("The ending is missing: FUT for a future, or the strike and CE or PE for an option.");
  else if (reading.origin) problems.push(reading.origin);
  let expiry: Day | undefined;
  if (kind === "future" || kind === "option") {
    if (reading.month === undefined) {
      problems.push(`${/\d[-/.]\d{1,2}[-/.]\d/.test(text) ? "The date can be read in two ways, day first or month first." : "The expiry date is missing."} OpenAlgo writes it as DDMMMYY, such as 28MAR24.`);
      needed.push("the expiry date; the expiry endpoint lists the dates");
    } else if (reading.year === undefined) {
      problems.push(`The year of the expiry is missing after ${reading.day} ${MONTHS[reading.month - 1]}. OpenAlgo writes the full date as DDMMMYY, such as 28MAR24.`);
      needed.push("the year of the expiry; the expiry endpoint lists the dates");
    } else if (reading.day === undefined) {
      problems.push(`The day of the expiry is missing. OpenAlgo always writes the full date, also for a monthly contract (here a day in ${monthInWords(reading.month, reading.year)}${reading.origin === BROKER ? `; if ${pad(reading.year % 100)} is the day, the year is missing` : ""}).`);
      needed.push("the day of the expiry; the expiry endpoint lists the dates");
    } else {
      expiry = { day: reading.day, month: reading.month!, year: reading.year! };
      if (!isRealDay(expiry)) {
        problems.push(`${pad(expiry.day)}${MONTHS[expiry.month - 1] ?? `, month ${expiry.month},`}${pad(expiry.year % 100)} is not a date in the calendar.`);
        needed.push("a real expiry date");
        expiry = undefined;
      }
    }
  }
  let strike: string | undefined;
  if (kind === "option") {
    strike = reading.strike === undefined ? undefined : (strikeText(reading.strike) ?? undefined);
    if (!strike) {
      problems.push(reading.strike === undefined ? "The strike price is missing." : "The strike price cannot be 0.");
      needed.push("the strike price");
    } else if (!highEnough({ ...reading, base })) {
      problems.push(`A strike of ${strike} is far below the level of ${base}, so I may have read it wrongly.`);
      needed.push("the strike price");
      strike = undefined;
    }
    if (!reading.right) {
      problems.push("CE (call) or PE (put) is missing.");
      needed.push("CE or PE");
    }
  }

  const parts: Parts = { kind, base, ...(expiry && { expiry }), ...(strike && { strike }), ...(reading.right && { right: reading.right }) };
  const page = market === "crypto" ? CRYPTO_PAGE : FORMAT_PAGE;

  // The exchange that fits.
  const usual = market === "crypto" ? "CRYPTO" : kind === "equity" ? /\.(NS|BO)$/.exec(typed.toUpperCase())?.[1]?.replace("NS", "NSE").replace("BO", "BSE") : kind === "index" ? indexExchange(base, indices) : tradedOn(base);
  const known = exchange ? EXCHANGES[exchange] : undefined;
  if (unknownExchange) notes.push(`The exchange ${exchange} is unknown to me. OpenAlgo may support it in a newer version, so check it with the connected broker. I read the symbol in the usual format.`);
  else if (known && known.market !== market) {
    problems.push(market === "crypto" ? `${exchange} is an Indian exchange. All crypto symbols use the exchange CRYPTO.` : `This is not a crypto symbol.${usual ? ` Its exchange is ${usual}.` : ""}`);
    exchange = usual;
  } else if (known && !known.kinds.includes(kind)) {
    const better = usual ?? (kind === "index" ? "NSE_INDEX" : kind === "equity" ? "NSE or BSE" : "NFO");
    problems.push(`${exchange} (${known.name}) has no ${kind === "equity" ? "shares" : kind === "index" ? "indices" : kind === "spot" ? "spot pairs" : `${kind}s`}. Use ${better}.`);
    exchange = kind === "equity" ? undefined : better;
  } else if (exchange && usual && kind !== "equity" && usual !== exchange && !mayHave(exchange, base)) {
    problems.push(`${base} belongs to ${usual}, not to ${exchange}.`);
    exchange = usual;
  } else if (exchange && usual && usual !== exchange && kind !== "equity" && !alsoOn(base).includes(exchange)) {
    notes.push(checkThere(exchange, base));
  } else if (!exchange) {
    exchange = usual;
    if (!usual && (kind === "future" || kind === "option")) notes.push("The exchange is NFO for a share of NSE and BFO for a share of BSE. Commodities are on MCX, NCDEX or NCO.");
    if (kind === "equity" && !usual) notes.push("Any plain name looks like a share. The search endpoint tells whether there is one with this symbol, and whether it is on NSE, BSE or both.");
  }

  if (market === "crypto" && !indian && !isCoin(kind === "spot" ? base.replace(/(?<=.)(?:INR|USDT|USDC|USD|BTC|ETH)$/, "") : base)) {
    notes.push(unknownCoin(kind === "spot" ? base.replace(/(?<=.)(?:INR|USDT|USDC|USD|BTC|ETH)$/, "") : base));
  }
  if (exchange === usual && alsoOn(base).includes("NCO") && kind !== "equity") notes.push(`NCO (NSE commodities) may have ${base} too.`);

  const answer = (more: Partial<Explained>): Explained => ({
    valid: false,
    symbol: typed,
    ...(exchange && { exchange }),
    ...more,
    ...(notes.length && { notes }),
    check: FORMAT_ONLY,
    page,
  });
  if (needed.length) return answer({ parts: partList(parts), problems, still_needed: needed });

  const correct = compose(parts);
  if (correct !== typed && !problems.length) {
    if (correct === typed.toUpperCase()) problems.push("Symbols are written in capital letters.");
    else if (correct === typed.toUpperCase().replace(/[\s_-]+/g, "")) problems.push("Symbols have no spaces or signs between their parts.");
    else if (typed.toUpperCase().replace(new RegExp(`(${M})20(?=\\d{2})`), "$1") === correct) problems.push("The year has two digits in OpenAlgo.");
    else if (kind === "option" && OPTION.test(typed.toUpperCase())) problems.push("The strike has no zeros at the end: 292.5, not 292.50, and 20800, not 20800.0.");
    else if (kind === "option") problems.push("The order is base, expiry date (DDMMMYY), strike, then CE or PE.");
    else if (kind === "future") problems.push("The order is base, expiry date (DDMMMYY), then FUT.");
    else problems.push(`OpenAlgo writes this as ${correct}.`);
  }
  if (reading.noEnding) notes.push(`${correct} is the future. For an option add the strike and CE or PE instead, for example ${base}${correct.slice(base.length, -3)}100CE with your own strike.`);
  notes.push(...hints(market, parts, today));
  return answer({ valid: !problems.length, in_words: kind === "equity" && !exchange ? `Written like the share ${correct}.` : inWords(parts, exchange), parts: partList(parts), ...(problems.length && { problems }), ...(correct !== typed && { correct_symbol: correct }) });
}
