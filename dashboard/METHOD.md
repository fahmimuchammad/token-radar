# Token Radar — method (radar-2)

## The data

The only input is the sealed snapshot `input/snapshot.json`, fetched once by the
house from DefiLlama's public protocol index (`as_of` 2026-11-14). It holds 758
protocols at or above $5,000,000 TVL, each with ten fields: slug, name, category,
chains, tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol. Nothing else
is read. No live data, no price feed, no hand-written list of names.

A protocol "records no token" when its mcap_usd, gecko_id and symbol are all
null. That is a statement about the record, never a claim that it has no token:
a protocol on the board may still have a token its DefiLlama record does not
carry.

## The board

226 rows, ranks 1–226, one protocol each:

- **40 watchlist rows** — every slug in the snapshot's `watchlist`: TVL at or
  above the $50,000,000 floor, no token on record, not a wrapped, staked or
  bridged product, not a versioned pool, not an exchange product.
- **186 early rows** — every other pre-token protocol below the floor that is
  rankable: no token on record, not a CEX, not a versioned pool name. The
  whole early universe, not a top-N cut.

Pre-token protocols above the floor that the watchlist leaves out are **not**
ranked. That group is dominated by wrapped, bridged and staked products of
tokens that already trade — WBTC ($7.9B), Binance staked ETH ($7.4B), USDT0,
canonical bridges — which the house watchlist rule also leaves out. Ranking a
Bitcoin wrapper as a token launch would not be a radar. A few standalone
protocols fall out with them (sub-products of a parent protocol, such as a
curator of a larger house); that is the cost of the rule, stated here rather
than hidden.

Live-token protocols (a token already trades) are never ranked. The 24 largest
by market cap are shown on the Live token tab with their market caps, as facts,
not as a model.

## The value model (radar-2)

One function scores every row, from the snapshot's figures only:

```
implied = round( tvl_usd × 0.25
               × (1 + clamp(change_7d, −60, 120) / 100 × 0.5)
               × (0.6 + min(age_days, 1095) / 1095 × 0.4)
               × (1 + min(max(chains − 1, 0), 5) × 0.02) )
```

- **Base** — a quarter of TVL. The token of a protocol this size is worth a
  fraction of the value it holds; 0.25 is the house's base multiple.
- **Growth** — the seven-day TVL change, clamped to −60%…+120% so one wild week
  cannot decide the board, weighted 0.5. A protocol growing +10% in a week
  earns +5%; one shrinking −10% loses 5%.
- **Maturity** — age since DefiLlama first listed the protocol, 0.6 at day zero
  rising to 1.0 at three years. A protocol that has run for years with no token
  has had longer to build the distribution a launch would price. Unknown age
  counts as 365 days.
- **Reach** — 2% per extra chain, up to +10% for six chains or more. A protocol
  live on more chains has a wider distribution surface for a token. This is
  the one term beyond the house model, and the smallest.

No name is special-cased. Two protocols with the same figures get the same
value; ties break by slug so the ranking is deterministic. The dashboard
recomputes each row from the same figures and checks the number against
board.json.

## The farm plans

Each row carries seven steps, each with what it costs and how long it takes.
The plan is derived from the protocol's own record — category, first chain,
TVL tier, age — never from a hand-written list of names:

1. A fresh wallet, seed phrase offline.
2. The category's action (supply to a lender, provide liquidity to a DEX,
   bridge, stake, deposit margin, fund a prediction market, deposit into a
   curator vault, mint an RWA asset, and so on), with capital sized by TVL
   ($50 / $100 / $150 / $250).
3. One qualifying action a week, in the category's own words (borrow and
   repay, swap through the pool, claim and restake rewards, vote, harvest
   and redeposit).
4. Hold at least 30–60 days, longer for younger protocols.
5. Claim only from the protocol's own published link, and never pay to claim.
6. Watch the protocol's announcements monthly for a token or points update.
7. Keep a farm log: wallet, dates, every transaction.

The plan says how to position for a launch. It does not predict whether or
when a token is issued, and an implied value is a model, not a price.
