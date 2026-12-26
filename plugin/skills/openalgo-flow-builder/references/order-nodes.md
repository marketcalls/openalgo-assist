# Order nodes: explain, do not generate

Flow can place orders. This assistant does not write those nodes; it explains them and builds everything up to that point.
Offer this instead of a refusal:

> I build the part that watches and decides, and it ends in a message. Try that for some days. If the signals are what
> you want, you add an order box yourself at the end of the true branch: open the workflow, drag the box from the
> order group, and fill in symbol, side, quantity and product. Do that in sandbox mode first, where orders are simulated
> with live prices, and read the log of every run.

Page to link: https://docs.openalgo.in/flow-editor/flow-editor/node-reference and the warnings on
https://docs.openalgo.in/flow-editor/flow-editor/limitations.

## What each one does

| Node | In words | What people get wrong |
|---|---|---|
| `placeOrder` | one order | the quantity is in shares or contract units, **never lots** |
| `smartOrder` | brings a position to a target size | with target 0 and a positive quantity it can open a position when already flat; use quantity 0 for "only close" |
| `optionsOrder` | finds the strike (ATM, OTM2, ...) and expiry, then orders | here the quantity is in **lots** |
| `optionsMultiOrder` | several option legs | lots as well; legs go one by one, so a refusal in the middle leaves a part filled |
| `basketOrder` | several symbols | one line per order; one product for all unless written as a list |
| `splitOrder` | one large order in pieces | for the exchange's freeze limit |
| `modifyOrder`, `cancelOrder`, `cancelAllOrders` | change or withdraw open orders | `cancelAllOrders` also withdraws orders of other workflows |
| `closePositions` | squares off | **in live trading it closes everything**, whatever symbol is filled in; the filter works in sandbox mode only |

## What a careful user puts in front of an order

- the change of a signal, not its state (see the main skill), because Flow remembers nothing between runs;
- `positionCheck` with `not_exists`, so that a second run does not buy again;
- a `timeWindow` for the hours in which entries make sense (India);
- a separate workflow for the exit, on its own schedule. A stop inside the same run is not possible;
- a value that is missing stops the node instead of turning into 1 unit. That is on purpose.

## Product and size

India: without `product` the exchange decides: `NRML` on NFO, BFO, CDS, BCD, MCX, NCDEX and NCO, otherwise `MIS`. `MIS`
is squared off by the broker the same day; delivery is `CNC`.

Crypto: Delta Exchange ignores the product, CoinDCX futures take `NRML` or `MIS`, and nobody squares off at the end of a
day. Delta Exchange counts futures and options in whole contracts; CoinDCX counts futures in coins, so 1 `BTCUSDFUT` is
one whole bitcoin there. **Flow's order nodes send whole numbers only:** 1.5 becomes 1, and anything below 1 fails. A
part of a coin, on spot or on CoinDCX, cannot be sent from Flow. Rules: `get_market_rules`.
