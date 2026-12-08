// lib/model.test.ts
// Tests for the radar-2 token-launch model (lib/model.ts).
//
// Written against the model's documented behaviour only:
//   implied  = round(TVL * 0.25 * growth * maturity * reach)
//   growth   = 1 + clamp(change_7d, -60, 120) / 100 * 0.5
//   maturity = 0.6 + min(ageDays, 1095) / 1095 * 0.4   (unknown age = 365 days)
//   reach    = 1 + min(chains beyond the first, 5) * 0.02
//   implied is rounded and floored at 1.
// Every fixture below is synthetic; no snapshot data is used.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MODEL,
  ageDays,
  impliedValue,
  isPreToken,
  isRankable,
  buildBoard,
  farmSteps,
  stepText,
  liveRows,
  parseSnapshot,
  boardIssue,
  dataScript,
  buildRadar,
} from './model.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const AS_OF = '2026-12-08';

/** Assert two numbers agree within a small floating-point tolerance. */
function approx(actual: number, expected: number, eps = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `expected ${actual} to be within ${eps} of ${expected}`,
  );
}

/** Assert a function throws an error named SnapshotError. */
function assertSnapshotError(fn: () => unknown): void {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof Error, 'thrown value should be an Error');
    assert.equal(err.name, 'SnapshotError');
    return true;
  });
}

/** A synthetic pre-token protocol; overrides replace the defaults. */
function protocol(overrides: Record<string, unknown> = {}) {
  return {
    slug: 'test-protocol',
    name: 'Test Protocol',
    tvl_usd: 100_000_000,
    change_7d: 0,
    listed_at: '2020-01-01',
    chains: ['Ethereum'],
    category: 'Lending',
    mcap_usd: null,
    gecko_id: null,
    symbol: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Synthetic snapshot fixture
// ---------------------------------------------------------------------------

const RAW_SNAPSHOT = {
  as_of: '2026-12-08',
  source: 'test-fixture',
  floor_usd: 50_000_000,
  watchlist: ['alpha-lend', 'beta-dex'],
  protocols: [
    protocol({
      slug: 'alpha-lend',
      name: 'Alpha Lend',
      tvl_usd: 200_000_000,
      change_7d: 20,
      listed_at: '2022-01-01',
      chains: ['Ethereum', 'Arbitrum'],
      category: 'Lending',
    }),
    protocol({
      slug: 'beta-dex',
      name: 'Beta Dex',
      tvl_usd: 80_000_000,
      change_7d: -10,
      listed_at: '2024-06-01',
      chains: ['Ethereum'],
      category: 'Dexes',
    }),
    protocol({
      slug: 'gamma-live',
      name: 'Gamma Live',
      tvl_usd: 500_000_000,
      change_7d: 5,
      listed_at: '2021-01-01',
      chains: ['Ethereum', 'Base'],
      category: 'Lending',
      mcap_usd: 400_000_000,
      gecko_id: 'gamma',
      symbol: 'GAM',
    }),
    protocol({
      slug: 'delta-cex',
      name: 'Delta Cex',
      tvl_usd: 300_000_000,
      change_7d: 0,
      listed_at: '2020-01-01',
      chains: ['Ethereum'],
      category: 'CEX',
    }),
    protocol({
      slug: 'epsilon-pool-v2',
      name: 'Epsilon Pool V2',
      tvl_usd: 150_000_000,
      change_7d: 15,
      listed_at: '2023-01-01',
      chains: ['Ethereum'],
      category: 'Dexes',
    }),
    protocol({
      slug: 'zeta-yield',
      name: 'Zeta Yield',
      tvl_usd: 30_000_000,
      change_7d: 40,
      listed_at: '2025-01-01',
      chains: ['Ethereum', 'Solana'],
      category: 'Yield',
    }),
  ],
};

const SNAPSHOT = parseSnapshot(JSON.stringify(RAW_SNAPSHOT));

function board() {
  return buildBoard(SNAPSHOT, MODEL);
}

// ---------------------------------------------------------------------------
// ageDays
// ---------------------------------------------------------------------------

describe('ageDays', () => {
  it('returns null when listedAt is null', () => {
    assert.equal(ageDays(AS_OF, null), null);
  });

  it('counts whole days between two dates', () => {
    assert.equal(ageDays(AS_OF, '2026-12-01'), 7);
    assert.equal(ageDays(AS_OF, '2026-12-08'), 0);
  });

  it('returns 0 when listedAt is after asOf, never negative', () => {
    assert.equal(ageDays(AS_OF, '2026-12-09'), 0);
    assert.equal(ageDays(AS_OF, '2027-01-01'), 0);
  });

  it('returns null for an invalid date', () => {
    assert.equal(ageDays('not-a-date', '2026-12-01'), null);
  });
});

// ---------------------------------------------------------------------------
// impliedValue
// ---------------------------------------------------------------------------

describe('impliedValue', () => {
  it('computes the hand-checked base case', () => {
    const p = protocol({
      tvl_usd: 100_000_000,
      change_7d: 10,
      listed_at: '2020-01-01',
      chains: ['Ethereum'],
    });
    const r = impliedValue(p, AS_OF, MODEL);
    // base 25_000_000 * growth 1.05 * maturity 1.0 * reach 1.0
    assert.equal(r.implied, 26_250_000);
    assert.equal(r.growthPct, 10);
    approx(r.growthMult, 1.05);
    approx(r.maturityMult, 1.0);
    approx(r.reachMult, 1.0);
    assert.ok(Number.isInteger(r.implied));
    assert.equal(r.age, 2533);
  });

  it('treats a null 7-day change as zero growth', () => {
    const r = impliedValue(protocol({ change_7d: null }), AS_OF, MODEL);
    assert.equal(r.growthPct, 0);
    approx(r.growthMult, 1.0);
  });

  it('clamps very negative growth at -60 percent', () => {
    const r = impliedValue(protocol({ change_7d: -90 }), AS_OF, MODEL);
    assert.equal(r.growthPct, -60);
    approx(r.growthMult, 0.7);
  });

  it('clamps very positive growth at 120 percent', () => {
    const r = impliedValue(protocol({ change_7d: 200 }), AS_OF, MODEL);
    assert.equal(r.growthPct, 120);
    approx(r.growthMult, 1.6);
  });

  it('caps the reach multiplier at 5 extra chains', () => {
    const many = impliedValue(
      protocol({ chains: ['Ethereum', 'Arbitrum', 'Base', 'Optimism', 'Polygon', 'Solana', 'Avalanche'] }),
      AS_OF,
      MODEL,
    );
    approx(many.reachMult, 1.1);
    const two = impliedValue(protocol({ chains: ['Ethereum', 'Arbitrum'] }), AS_OF, MODEL);
    approx(two.reachMult, 1.02);
    const one = impliedValue(protocol({ chains: ['Ethereum'] }), AS_OF, MODEL);
    approx(one.reachMult, 1.0);
  });

  it('gives a young protocol a maturity multiplier below 1', () => {
    const r = impliedValue(protocol({ listed_at: '2026-11-08' }), AS_OF, MODEL);
    assert.equal(r.age, 30);
    approx(r.maturityMult, 0.6 + (30 / 1095) * 0.4);
    assert.ok(r.maturityMult < 1);
    assert.ok(r.maturityMult > 0.6);
  });

  it('uses 365 days for an unknown age', () => {
    const r = impliedValue(protocol({ listed_at: null }), AS_OF, MODEL);
    approx(r.maturityMult, 0.6 + (365 / 1095) * 0.4);
    assert.ok(Number.isInteger(r.implied));
    assert.ok(r.implied >= 1);
  });

  it('floors the implied value at 1', () => {
    const r = impliedValue(
      protocol({ tvl_usd: 1, change_7d: -90, listed_at: '2026-12-08' }),
      AS_OF,
      MODEL,
    );
    assert.equal(r.implied, 1);
  });
});

// ---------------------------------------------------------------------------
// isPreToken / isRankable
// ---------------------------------------------------------------------------

describe('isPreToken', () => {
  it('is true when market cap, gecko id and symbol are all null', () => {
    assert.equal(isPreToken(protocol()), true);
  });

  it('is false for a live-token protocol', () => {
    assert.equal(isPreToken(protocol({ mcap_usd: 400_000_000, gecko_id: 'gamma', symbol: 'GAM' })), false);
  });

  it('is false when only some of the three are null', () => {
    assert.equal(isPreToken(protocol({ mcap_usd: 1_000_000 })), false);
    assert.equal(isPreToken(protocol({ gecko_id: 'x' })), false);
    assert.equal(isPreToken(protocol({ symbol: 'X' })), false);
  });
});

describe('isRankable', () => {
  it('is true for a rankable pre-token protocol', () => {
    assert.equal(isRankable(protocol({ slug: 'alpha-lend', name: 'Alpha Lend' })), true);
  });

  it('is false for a live-token protocol', () => {
    assert.equal(isRankable(protocol({ mcap_usd: 1, gecko_id: 'g', symbol: 'G' })), false);
  });

  it('is false for a CEX', () => {
    assert.equal(isRankable(protocol({ category: 'CEX' })), false);
  });

  it('is false when the name ends with a version marker', () => {
    assert.equal(isRankable(protocol({ name: 'Epsilon Pool V2' })), false);
    assert.equal(isRankable(protocol({ name: 'Zeta Farm v1.5' })), false);
    assert.equal(isRankable(protocol({ name: 'Eta Vault 2.0' })), false);
  });

  it('is true when a version marker is not at the end of the name', () => {
    assert.equal(isRankable(protocol({ name: 'V2 Beta Lend' })), true);
  });
});

// ---------------------------------------------------------------------------
// buildBoard
// ---------------------------------------------------------------------------

describe('buildBoard', () => {
  it('includes every watchlist slug', () => {
    const slugs = board().map((row) => row.slug);
    for (const slug of RAW_SNAPSHOT.watchlist) {
      assert.ok(slugs.includes(slug), `board is missing watchlist slug ${slug}`);
    }
  });

  it('ranks rows 1..n in implied-value order', () => {
    const b = board();
    assert.deepEqual(b.map((row) => row.rank), [1, 2, 3]);
    assert.deepEqual(b.map((row) => row.slug), ['alpha-lend', 'beta-dex', 'zeta-yield']);
    for (let i = 1; i < b.length; i++) {
      assert.ok(b[i].implied_value_usd <= b[i - 1].implied_value_usd, 'implied values must be non-increasing');
    }
  });

  it('includes rankable below-floor pre-token protocols', () => {
    assert.ok(board().some((row) => row.slug === 'zeta-yield'));
  });

  it('excludes the CEX, the versioned pool and the live-token protocol', () => {
    const slugs = board().map((row) => row.slug);
    assert.ok(!slugs.includes('delta-cex'));
    assert.ok(!slugs.includes('epsilon-pool-v2'));
    assert.ok(!slugs.includes('gamma-live'));
  });

  it('gives every row 7 farm steps and a positive integer implied value', () => {
    for (const row of board()) {
      assert.equal(row.farm_steps.length, 7, `${row.slug} should have 7 farm steps`);
      assert.ok(Number.isInteger(row.implied_value_usd));
      assert.ok(row.implied_value_usd > 0);
    }
  });
});

// ---------------------------------------------------------------------------
// farmSteps / stepText
// ---------------------------------------------------------------------------

describe('farmSteps and stepText', () => {
  it('returns exactly 7 steps with text, cost and time', () => {
    const steps = farmSteps(protocol({ category: 'Lending' }), 800);
    assert.equal(steps.length, 7);
    for (const step of steps) {
      assert.equal(typeof step.text, 'string');
      assert.ok(step.text.length > 0);
      assert.equal(typeof step.cost, 'string');
      assert.equal(typeof step.time, 'string');
    }
  });

  it('stepText joins text, cost and time in the documented format', () => {
    const steps = farmSteps(protocol({ category: 'Lending' }), 800);
    for (const step of steps) {
      assert.equal(stepText(step), `${step.text} Cost: ${step.cost}. Time: ${step.time}.`);
    }
  });

  it('keeps every step text between 20 and 600 characters', () => {
    const steps = farmSteps(protocol({ category: 'Lending' }), 800);
    for (const step of steps) {
      const text = stepText(step);
      assert.ok(text.length >= 20, `step text too short: ${text}`);
      assert.ok(text.length <= 600, `step text too long: ${text}`);
    }
  });

  it('includes a supplying step in a lending farm plan', () => {
    const steps = farmSteps(protocol({ category: 'Lending' }), 800);
    // Step 0 is the fresh-wallet safety step; the supply action is step 1.
    assert.match(steps[1].text, /supply/i);
    assert.ok(steps.some((step) => /supply/i.test(step.text)));
  });

  it('mentions liquidity in a DEX farm plan', () => {
    const steps = farmSteps(protocol({ category: 'Dexes' }), 800);
    assert.ok(steps.some((step) => /liquidity/i.test(step.text)));
  });
});

// ---------------------------------------------------------------------------
// liveRows
// ---------------------------------------------------------------------------

describe('liveRows', () => {
  it('returns only the live-token protocol', () => {
    const live = liveRows(SNAPSHOT);
    assert.equal(live.length, 1);
    assert.equal(live[0].slug, 'gamma-live');
  });

  it('caps the live set at 24 rows, sorted by market cap descending', () => {
    const manyLive = Array.from({ length: 30 }, (_, i) =>
      protocol({
        slug: `live-${i}`,
        name: `Live ${i}`,
        tvl_usd: 100_000_000,
        listed_at: '2021-01-01',
        chains: ['Ethereum'],
        category: 'Lending',
        mcap_usd: (30 - i) * 1_000_000,
        gecko_id: `live-${i}`,
        symbol: `L${i}`,
      }),
    );
    const snap = parseSnapshot(JSON.stringify({
      ...RAW_SNAPSHOT,
      protocols: [...RAW_SNAPSHOT.protocols, ...manyLive],
    }));
    const live = liveRows(snap);
    assert.equal(live.length, 24);
    assert.deepEqual(
      live.map((row) => row.slug),
      ['gamma-live', ...Array.from({ length: 23 }, (_, i) => `live-${i}`)],
    );
  });
});

// ---------------------------------------------------------------------------
// parseSnapshot
// ---------------------------------------------------------------------------

describe('parseSnapshot', () => {
  it('parses a valid snapshot', () => {
    const snap = parseSnapshot(JSON.stringify(RAW_SNAPSHOT));
    assert.equal(snap.floor_usd, 50_000_000);
    assert.equal(snap.protocols.length, 6);
    assert.deepEqual(snap.watchlist, ['alpha-lend', 'beta-dex']);
    assert.ok(snap.as_of);
  });

  it('rejects bad JSON with SnapshotError', () => {
    assertSnapshotError(() => parseSnapshot('{not json'));
  });

  it('rejects a non-object', () => {
    assertSnapshotError(() => parseSnapshot('"just a string"'));
    assertSnapshotError(() => parseSnapshot('[1, 2, 3]'));
  });

  it('rejects a missing as_of date', () => {
    const { as_of: _asOf, ...bad } = RAW_SNAPSHOT;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(bad)));
  });

  it('rejects a missing source', () => {
    const { source: _source, ...bad } = RAW_SNAPSHOT;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(bad)));
  });

  it('rejects a bad floor', () => {
    assertSnapshotError(() => parseSnapshot(JSON.stringify({ ...RAW_SNAPSHOT, floor_usd: 'fifty' })));
    const { floor_usd: _floor_usd, ...bad } = RAW_SNAPSHOT;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(bad)));
  });

  it('rejects a missing protocols array', () => {
    assertSnapshotError(() => parseSnapshot(JSON.stringify({ ...RAW_SNAPSHOT, protocols: 'nope' })));
  });

  it('rejects a bad watchlist', () => {
    assertSnapshotError(() => parseSnapshot(JSON.stringify({ ...RAW_SNAPSHOT, watchlist: 'nope' })));
    const { watchlist: _watchlist, ...bad } = RAW_SNAPSHOT;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(bad)));
  });

  it('rejects a protocol missing slug, name or TVL', () => {
    const noSlug = JSON.parse(JSON.stringify(RAW_SNAPSHOT));
    delete noSlug.protocols[0].slug;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(noSlug)));
    const noName = JSON.parse(JSON.stringify(RAW_SNAPSHOT));
    delete noName.protocols[0].name;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(noName)));
    const noTvl = JSON.parse(JSON.stringify(RAW_SNAPSHOT));
    delete noTvl.protocols[0].tvl_usd;
    assertSnapshotError(() => parseSnapshot(JSON.stringify(noTvl)));
  });
});

// ---------------------------------------------------------------------------
// boardIssue
// ---------------------------------------------------------------------------

describe('boardIssue', () => {
  function cloneBoard() {
    return JSON.parse(JSON.stringify(board()));
  }

  it('returns null for a valid board', () => {
    assert.equal(boardIssue(board(), SNAPSHOT), null);
  });

  it('reports a board missing a watchlist slug', () => {
    const bad = cloneBoard().filter((row) => row.slug !== 'beta-dex');
    bad.forEach((row, i) => { row.rank = i + 1; });
    const issue = boardIssue(bad, SNAPSHOT);
    assert.equal(typeof issue, 'string');
    assert.match(issue, /beta-dex/);
  });

  it('reports a board with ranks out of order', () => {
    const bad = cloneBoard();
    bad[1].rank = 1;
    const issue = boardIssue(bad, SNAPSHOT);
    assert.equal(typeof issue, 'string');
    assert.match(issue, /rank/i);
  });

  it('reports out-of-order implied values', () => {
    const bad = cloneBoard();
    const tmp = bad[0].implied_value_usd;
    bad[0].implied_value_usd = bad[2].implied_value_usd;
    bad[2].implied_value_usd = tmp;
    const issue = boardIssue(bad, SNAPSHOT);
    assert.equal(typeof issue, 'string');
    assert.match(issue, /outranks row 1 on implied value/);
  });

  it('reports a board where every row shares one implied value', () => {
    const bad = cloneBoard();
    for (const row of bad) row.implied_value_usd = 42_000_000;
    const issue = boardIssue(bad, SNAPSHOT);
    assert.equal(typeof issue, 'string');
    assert.match(issue, /share the same implied value/);
  });

  it('reports a wrong farm-step count', () => {
    const bad = cloneBoard();
    bad[0].farm_steps = [];
    const issue = boardIssue(bad, SNAPSHOT);
    assert.equal(typeof issue, 'string');
    assert.match(issue, /0 farm steps/);
  });
});

// ---------------------------------------------------------------------------
// dataScript / buildRadar
// ---------------------------------------------------------------------------

describe('dataScript', () => {
  it('starts with window.RADAR=, ends with a newline, and parses as JSON', () => {
    const { radar } = buildRadar(SNAPSHOT, MODEL);
    const script = dataScript(radar);
    assert.ok(script.startsWith('window.RADAR='));
    assert.ok(script.endsWith('\n'));
    // The script ends with a semicolon before the newline; strip it for parsing.
    const json = script.slice('window.RADAR='.length).trim().replace(/;$/, '');
    const parsed = JSON.parse(json);
    assert.equal(parsed.rows.length, 3);
    assert.equal(parsed.live.length, 1);
    assert.deepEqual(parsed.rows.map((row) => row.slug), ['alpha-lend', 'beta-dex', 'zeta-yield']);
  });
});

describe('buildRadar', () => {
  it('board and radar agree on size and slug order', () => {
    const { board: b, radar } = buildRadar(SNAPSHOT, MODEL);
    assert.equal(radar.rows.length, b.length);
    assert.deepEqual(radar.rows.map((row) => row.slug), b.map((row) => row.slug));
  });

  it('radar rows are the compact form of the board', () => {
    const { board: b, radar } = buildRadar(SNAPSHOT, MODEL);
    for (let i = 0; i < b.length; i++) {
      assert.equal(radar.rows[i].slug, b[i].slug);
      assert.equal(radar.rows[i].implied_value_usd, b[i].implied_value_usd);
    }
  });

  it('radar live matches the live set', () => {
    const { radar } = buildRadar(SNAPSHOT, MODEL);
    assert.deepEqual(radar.live.map((row) => row.slug), liveRows(SNAPSHOT).map((p) => p.slug));
  });

  it('board equals buildBoard output', () => {
    const { board: b } = buildRadar(SNAPSHOT, MODEL);
    assert.deepEqual(b, board());
  });
});
