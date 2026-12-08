# Token Radar — make.fun token-radar-01

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/fahmimuchammad/token-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/fahmimuchammad/token-radar/reward.svg)](https://make.fun/c/token-radar-01)

A token launch radar: 226 pre-token protocols from DefiLlama's sealed snapshot,
ranked by an implied value the model derives from TVL, seven-day growth, age
with no token, and chain reach. Every row carries a seven-step farm plan with
costs and times.

## Run

```sh
node main.ts --input <snapshot.json|directory>   # writes /output
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22+, standard library only) reads the snapshot, scores the
board, writes `board.json` and `data.js`, copies `dashboard/` and
`screenshots/`, and writes `dossier.json` with `buildDossier` from
`vendor/makefun-board.ts`.

## Structure

- `main.ts` — entrypoint: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — the radar-2 model, the board, the farm plans.
- `vendor/makefun-board.ts` — make.fun's dossier library (vendored, unchanged).
- `dashboard/` — the static page (no network): `index.html`, `app.css`,
  `app.js`, `METHOD.md`. Reads `data.js` beside it.
- `screenshots/` — the board, a detail view, a filtered view (real renders).
- `LICENSE` — MIT.

## Method

See `dashboard/METHOD.md`: the model formula, the board's composition (why
wrapped/bridged/staked products above the floor are left out), and how the
farm plans are derived. All numbers trace to the snapshot; nothing is
invented.
