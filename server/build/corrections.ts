/**
 * Statements of the public docs and skills that are wrong and would mislead a user, and what is right.
 *
 * The page keeps its text. `fetch` shows the right statement at the top of the page and where the wrong one stands, and
 * an example that holds the wrong words is not given out. When a source was corrected, the build says that the entry
 * can be removed.
 */
import { prove, read, type Proof, type Source } from "./lib.ts";

export interface Correction {
  source: Source;
  file: string;
  /** The wrong words, as they stand in the file. For something that is missing there: words next to its place. */
  at: string;
  /** Only for something that is missing: the page is right as soon as it has these words. */
  missing?: string;
  right: string;
  proofs: Proof[];
  /** Where it was read, when `sources/` has no copy of that file. */
  seen?: string;
}

const docs = (file: string, quote: string): Proof => ({ source: "docs", file, quote });
const server = (file: string, quote: string): Proof => ({ source: "server", file, quote });

const COINDCX = "crypto/exchanges/coindcx.md";
const DELTA = "crypto/exchanges/delta-exchange.md";
const TUTORIALS = "flow-editor/tutorials.md";
const UTILITY = "trading-platform/python/indicators/utility.md";
const SCHEDULER = "services/flow_scheduler_service.py";
const LIBRARY_DOCS = "trading-platform/python/README.md";

const LEVERAGE = "The order endpoints have no `leverage` field. An order that carries one is refused with HTTP 400. Set the leverage on the leverage page of OpenAlgo instead.";
const LEVERAGE_PROOFS = [
  docs("api-documentation/v1/orders-api/placeorder.md", "These eleven fields are the complete public `OrderSchema`. Any other field returns HTTP 400."),
  server("blueprints/leverage.py", 'leverage_bp = Blueprint("leverage_bp", __name__, url_prefix="/leverage")'),
];
const NODES = "The Flow editor has 63 node types.";
const NODES_PROOFS = [server(".claude/skills/flow-builder/reference/nodes.md", "**63 node types.**")];
const DAILY_PROOFS = [docs("api-documentation/v1/data-api/history.md", "`D`"), server("frontend/src/lib/flow/constants.ts", "interval: '5m' as const,")];
const WHOLE = "Sandbox mode takes whole quantities only. A part of a coin, such as 0.001 BTC, cannot be tried there.";
const WHOLE_PROOFS = [server("sandbox/order_manager.py", 'quantity = int(order_data["quantity"])'), docs("cli/scalper.md", "**Sandbox takes whole quantities only.**")];
const names = (right: string, call: string) => ({ right, proofs: [docs(UTILITY, call)], seen: "the signature in openalgo 2.4.1, which get_indicator shows" });
const NO_2W = {
  right: "`2W` is refused with HTTP 400. The longer intervals of the history endpoint are D, W, M, Q and Y.",
  proofs: [server("restx_api/data_schemas.py", "validate=validate.OneOf(SUPPORTED_INTERVALS)"), server("utils/constants.py", '# Daily and longer "D", "W", "M", "Q", "Y", ]')],
};

export const CORRECTIONS: Correction[] = [
  { source: "docs", file: COINDCX, at: "the `leverage` field in the order request, then", right: LEVERAGE, proofs: LEVERAGE_PROOFS },
  { source: "docs", file: DELTA, at: "the `leverage` field on the order, then", right: LEVERAGE, proofs: LEVERAGE_PROOFS },
  {
    source: "docs", file: DELTA, at: "This is the only `crypto` plugin in OpenAlgo",
    right: "OpenAlgo has two crypto plugins: Delta Exchange and CoinDCX.",
    proofs: [server("utils/constants.py", 'CRYPTO_BROKERS: set[str] = {"coindcx", "deltaexchange"}')],
  },
  { source: "docs", file: DELTA, at: "**Fractional quantities, on spot only.**", missing: "sandbox takes whole", right: WHOLE, proofs: WHOLE_PROOFS },
  { source: "docs", file: COINDCX, at: "**Fractional quantities.**", missing: "sandbox takes whole", right: WHOLE, proofs: WHOLE_PROOFS },
  { source: "docs", file: "new-features/api-analyzer.md", at: "Open `/sandbox` to inspect and update settings.", missing: "whole quantities", right: WHOLE, proofs: WHOLE_PROOFS },
  {
    source: "docs", file: TUTORIALS, at: '"data": { "leftValue": "{{cal.is_new_month}}", "operator": "==", "rightValue": "true" }',
    right:
      "This condition never works: a varCondition node compares only numbers, and `{{cal.is_new_month}}` is True or False, so the node fails and the workflow takes neither branch. Turn the value into 1 or 0 first with two variable nodes: operation \"get\" with sourceVariable \"cal\", jsonPath \"is_new_month\" and variableName \"flag\", then operation \"add\" with variableName \"flag\" and value \"0\". Then compare {{flag}} with 1.",
    proofs: [server("services/flow_executor_service.py", 'message = f"{key} did not resolve to a number: {text!r}"')],
  },
  {
    source: "docs", file: TUTORIALS, at: "`marketHoursOnly` defaults to on, and the window",
    right: "Only a new node in the editor starts with `marketHoursOnly` on. In a workflow that you import, a missing `marketHoursOnly` is off: the schedule then also runs on holidays. A missing start or end of the window is the exchange's own session of that day.",
    proofs: [server(SCHEDULER, '"enabled": bool(data.get("marketHoursOnly", False))'), server(SCHEDULER, "session_start = datetime.fromtimestamp(window[\"start_ms\"] / 1000, ist)")],
  },
  {
    source: "docs", file: "flow-editor/json-format.md", at: '"days": [0, 1, 2, 3, 4],',
    right: "`days` works only with scheduleType \"weekly\". With \"daily\", as in this example, it is ignored. The weekend is left out here only because `marketHoursOnly` is true.",
    proofs: [docs(TUTORIALS, "it narrows a `weekly` schedule, and a `daily` one ignores it"), server(SCHEDULER, 'elif schedule_type == "weekly" and days:')],
  },
  {
    source: "docs", file: "flow-editor/node-reference.md", at: "A leg carrying `strike` and no mode is read as `STRIKE`.",
    right: "Always write strikeMode `STRIKE` on a leg that has a `strike`. Without it the importer accepts the leg, but the run looks for `offset` and fails.",
    proofs: [server("services/flow_executor_service.py", 'strike_mode = leg_values.enum( "strikeMode", VALID_LEG_STRIKE_MODES, default="OFFSET", )')],
  },
  {
    source: "docs", file: "flow-editor/node-reference.md", at: "A fixed dropdown on this node: `1m`, `5m`, `15m`, `1h`, `1d`. Editor default `1d`.",
    right: "A new history node starts with `5m`. For daily bars write `D` in the workflow file: the dropdown offers `1d`, which most brokers refuse.",
    proofs: DAILY_PROOFS,
  },
  {
    source: "docs", file: "flow-editor/market-data.md", at: "from a fixed dropdown, not a free-text box: `1m`, `5m`, `15m`, `1h`, `1d`.",
    right: "For daily bars write `D` in the workflow file: the dropdown offers `1d`, which most brokers refuse.",
    proofs: DAILY_PROOFS,
  },
  {
    source: "docs", file: "flow-editor/node-reference.md", at: "| Percentage move | `moving_up_percent`, `moving_down_percent` | `percentage` |",
    right: "The four moving conditions compare with the price about 5 seconds before, not with the start of the day. For the change since yesterday's close use a priceCondition node with field `change_percent`.",
    proofs: [server("services/flow_price_monitor_service.py", "self._poll_interval = 5  # seconds"), server("services/flow_price_monitor_service.py", "pct_change = ((current_price - last_price) / last_price) * 100")],
  },
  { source: "docs", file: "why-to-build-with-openalgo.md", at: "**61 node types**", right: NODES, proofs: NODES_PROOFS },
  { source: "docs", file: "README.md", at: "a drag-and-drop canvas with 61 node types", right: NODES, proofs: NODES_PROOFS },
  { source: "docs", file: "flow-editor/README.md", at: "all 61 nodes", right: NODES, proofs: NODES_PROOFS },
  { source: "docs", file: UTILITY, at: "filtered_signals = ta.exrem(", ...names("The parameters of `ta.exrem` are called `primary` and `secondary`. The longer names below do not work as names in a call.", "ta.exrem(primary_signals, secondary_signals)") },
  { source: "docs", file: UTILITY, at: "state_array = ta.flip(", ...names("The parameters of `ta.flip` are called `primary` and `secondary`. The longer names below do not work as names in a call.", "ta.flip(primary_signals, secondary_signals)") },
  { source: "docs", file: UTILITY, at: "conditional_values = ta.valuewhen(", ...names("The parameters of `ta.valuewhen` are called `expr`, `array` and `n`. The longer names below do not work as names in a call.", "ta.valuewhen(condition_array, value_array, n=1)") },
  {
    source: "docs", file: "trading-platform/python/indicators/hybrid.md", at: "else 'Below Pivot' if row['close'] < row['Support_1']",
    right: "The labels of this example are shifted by one level. A close below the pivot is below the pivot, a close below Support_1 is \"Below S1\", and a close below Support_2 is \"Below S2\". Check the lowest level first.",
    proofs: [docs("trading-platform/python/indicators/hybrid.md", "else 'Below S1' if row['close'] < row['Support_2']")],
  },
  {
    source: "docs", file: LIBRARY_DOCS, at: "ws_port=8765, ws_url=None, verbose=False",
    right: "In current versions `ws_port` is None unless you give it. With an http:// host the stream then uses port 8765, with an https:// host it uses wss://<your host>/ws.",
    proofs: [docs(LIBRARY_DOCS, "The `ws_port` default then becomes `None`")],
  },
  { source: "docs", file: "trading-platform/r.md", at: "custom intervals (for example `2m`, `3h`, `W`, `2W`, `M`, `Q`)", ...NO_2W },
  { source: "docs", file: "trading-platform/matlab.md", at: "custom intervals (for example `2m`, `3h`, `W`, `2W`, `M`, `Q`)", ...NO_2W },
  {
    source: "docs", file: "api-documentation/v1/http-status-codes.md", at: "Broker module, symbol, order, or linked messaging user not found",
    right: "A symbol that OpenAlgo does not know gives HTTP 400 on quotes, depth and history, with a message that names the symbol. Only the symbol endpoint answers with 404.",
    proofs: [server("restx_api/quotes.py", "success, response_data, status_code = get_quotes(")],
    seen: "services/quotes_service.py:121, depth_service.py:88, history_service.py:134 and symbol_service.py:77 of commit 1c8cb665d",
  },
  {
    source: "docs", file: "symbol-format.md", at: "* **NCO:** `NCO` for NSE Commodities", missing: "`CRYPTO`",
    right: "This list leaves out NCDEX (commodities), MCX_INDEX (indices of MCX, prices only) and CRYPTO (Delta Exchange and CoinDCX). Crypto symbols are BTCUSDFUT for a perpetual future and BTC, the date, the strike and CE or PE for an option, such as BTC19DEC2644500CE.",
    proofs: [docs("api-documentation/v1/order-constants.md", "* NCDEX: NCDEX Commodity"), docs("api-documentation/v1/order-constants.md", "* MCX\\_INDEX: MCX Index"), docs(COINDCX, "`BTC19DEC2644500CE`"), docs(COINDCX, "`BTCUSDFUT`")],
  },
  ...["api-documentation/v1/orders-api/placegttorder.md", LIBRARY_DOCS].map((file): Correction => ({
    source: "docs", file, at: file === LIBRARY_DOCS ? "This checkout has live GTT integrations for Angel" : "This checkout includes live GTT modules for", missing: "Pocketful",
    right: "Newer versions also have GTT for IndMoney and Pocketful. Both take one trigger only (SINGLE) and refuse OCO.",
    proofs: [docs("api-documentation/v1/orders-api/placegttorder.md", "Broker doesn't ship a `gtt_api` module")],
    seen: "broker/indmoney/mapping/gtt_data.py:25 and broker/pocketful/mapping/gtt_data.py:65 of commit 1c8cb665d",
  })),
  ...["| **Rate Limits**             | Order APIs 10/sec, smart orders 2/sec", "Order APIs are capped at 10/sec (smart orders 2/sec)"].map((at): Correction => ({
    source: "docs", file: "skills/execution.md", at,
    right: "Smart orders have the same limit as other orders: 10 per second, unless the server's settings say otherwise.",
    proofs: [server("restx_api/place_smart_order.py", 'SMART_ORDER_RATE_LIMIT = os.getenv("SMART_ORDER_RATE_LIMIT", "10 per second")'), docs("api-documentation/v1/rate-limiting.md", 'SMART_ORDER_RATE_LIMIT="10 per second"')],
  })),
  {
    source: "skills", file: "vectorbt-backtesting-skills/.claude/skills/vectorbt-expert/rules/crypto-market-costs.md", at: "fees_with_funding = 0.0005 + 0.0003",
    right: "Funding is paid for every day a position is open. Added to the fee of a trade it is counted once, whatever the holding time, and comes out far too low.",
    proofs: [{ source: "skills", file: "vectorbt-backtesting-skills/.claude/skills/vectorbt-expert/rules/crypto-market-costs.md", quote: "FUNDING_PERIODS_PER_DAY × N_days" }],
  },
];

const flat = (text: string) => text.replace(/\s+/g, " ");
const of = (source: Source, file: string) => CORRECTIONS.filter((one) => one.source === source && one.file === file);

/** Does this code hold something that is known to be wrong? Then it is not given out as an example. */
export const wrongExample = (source: Source, file: string, code: string): boolean => of(source, file).some((one) => !one.missing && flat(code).includes(flat(one.at)));

/** The right statements for a text that is a part of a page. */
export const correctionsIn = (source: Source, file: string, text: string): string[] => [...new Set(of(source, file).filter((one) => flat(text).includes(flat(one.at))).map((one) => one.right))];

const MARK = /\u0003(\d+)\u0003/g;

/** Marks in the text of a page where a statement is wrong. `takeNotes` turns the marks into the right statements. */
export function markCorrections(source: Source, file: string, text: string): string {
  let marked = text;
  for (const one of of(source, file)) marked = marked.replace(one.at, (words) => `${words}\u0003${CORRECTIONS.indexOf(one)}\u0003`);
  return marked;
}

/** Takes the marks out of a text. */
export function takeNotes(text: string): { text: string; notes: string[] } {
  const notes = [...text.matchAll(MARK)].map(([, number]) => `Correction by OpenAlgo Assist: ${CORRECTIONS[Number(number)]!.right}`);
  return { text: text.replace(MARK, ""), notes: [...new Set(notes)] };
}

/** Proves every entry, and names those whose page was corrected in the meantime. */
export async function checkCorrections(): Promise<void> {
  await prove(CORRECTIONS.flatMap(({ proofs }) => proofs));
  for (const { source, file, at, missing } of CORRECTIONS) {
    const text = await read(source, file);
    if (missing ? text.includes(missing) : !text.includes(at)) console.log(`corrections: ${source}/${file} was corrected; remove its entry "${at.slice(0, 60)}" from build/corrections.ts`);
    else if (!text.includes(at)) throw new Error(`corrections: ${source}/${file} no longer has the words "${at}"`);
  }
}
