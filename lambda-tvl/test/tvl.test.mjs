// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  assertValidDoc,
  dateRange,
  emptyDoc,
  findBlockAtOrBefore,
  parseDefillama,
  runTvl,
  upsertDay,
} from '../lib/tvl.mjs';
import { AT, FIXTURE } from './fixture.mjs';

const NOW = new Date('2026-11-30T13:00:00Z');

function memStore(initial = null) {
  let doc = initial;
  return {
    read: vi.fn(async () => (doc ? JSON.parse(JSON.stringify(doc)) : null)),
    write: vi.fn(async (d) => {
      doc = JSON.parse(JSON.stringify(d));
    }),
    get: () => doc,
  };
}

// Block n has timestamp AT.timestamp - (AT.block - n) * 12.
const tsOf = (n) => AT.timestamp - (AT.block - n) * 12;

function fakeChain({ fail = [], archiveFrom = 0 } = {}) {
  return {
    latestBlock: vi.fn(async () => AT),
    blockAtOrBefore: vi.fn(async (ts) => {
      const block = AT.block - Math.ceil((AT.timestamp - ts) / 12);
      return { block, timestamp: tsOf(block) };
    }),
    read: vi.fn(async (calls, block) =>
      Object.fromEntries(
        calls.map((c) => [c.key, fail.includes(c.key) || block < archiveFrom ? null : FIXTURE[c.key]]),
      ),
    ),
  };
}

const llama = vi.fn(async () => [{ date: '2026-11-29', usd: 42000 }]);
const run = (store, chain, extra = {}) =>
  runTvl({ store, chain, fetchDefillama: llama, log: () => {}, now: () => NOW, ...extra });

describe('runTvl', () => {
  it('writes the first snapshot and the DefiLlama series to an empty store', async () => {
    const store = memStore();
    const out = await run(store, fakeChain());
    expect(out.written).toBe(true);
    const doc = store.get();
    expect(doc.version).toBe(1);
    expect(doc.chainId).toBe(1);
    expect(doc.days).toHaveLength(1);
    expect(doc.days[0].date).toBe('2026-11-30');
    expect(doc.days[0].totals.headline).toBeCloseTo(128244.57, 0);
    expect(doc.defillama).toEqual([{ date: '2026-11-29', usd: 42000 }]);
    expect(doc.generatedAt).toBe(NOW.toISOString());
  });

  it('replaces the same day rather than appending a second entry', async () => {
    const store = memStore();
    await run(store, fakeChain());
    await run(store, fakeChain());
    expect(store.get().days).toHaveLength(1);
  });

  it('keeps earlier days', async () => {
    const old = { ...emptyDoc(), days: [{ date: '2026-11-01', totals: { headline: 1 } }] };
    const store = memStore(old);
    await run(store, fakeChain());
    expect(store.get().days.map((d) => d.date)).toEqual(['2026-11-01', '2026-11-30']);
  });

  it('skips the live snapshot when any read fails, but still refreshes DefiLlama', async () => {
    const store = memStore();
    const out = await run(store, fakeChain({ fail: ['staking.PhlimboV3'] }));
    expect(out.live.skipped).toBe(true);
    expect(store.get().days).toHaveLength(0);
    expect(store.get().defillama).toHaveLength(1);
  });

  it('does not write when nothing changed', async () => {
    const store = memStore();
    const out = await runTvl({
      store,
      chain: fakeChain({ fail: ['staking.PhlimboV3'] }),
      fetchDefillama: async () => {
        throw new Error('down');
      },
      log: () => {},
      now: () => NOW,
    });
    expect(out.written).toBe(false);
    expect(store.write).not.toHaveBeenCalled();
  });

  it('does not let a failed read of a retired contract block the live snapshot', async () => {
    const store = memStore();
    const out = await run(store, fakeChain({ fail: ['staking.PhlimboV1', 'earlier.balances', 'vault.DOLA_v2.rate'] }));
    expect(out.live.date).toBe('2026-11-30');
    expect(store.get().days[0].partial).toBeUndefined();
  });

  it('keeps the previous DefiLlama series when the fetch fails', async () => {
    const prev = { ...emptyDoc(), defillama: [{ date: '2026-11-01', usd: 1 }] };
    const store = memStore(prev);
    await runTvl({
      store,
      chain: fakeChain(),
      fetchDefillama: async () => {
        throw new Error('down');
      },
      log: () => {},
      now: () => NOW,
    });
    expect(store.get().defillama).toEqual([{ date: '2026-11-01', usd: 1 }]);
  });

  it('aborts without writing on a doc it does not understand', async () => {
    const store = memStore({ version: 2, chainId: 1, days: [] });
    await expect(run(store, fakeChain())).rejects.toThrow(/version/);
    expect(store.write).not.toHaveBeenCalled();
  });

  it('backfills past days at the end of each UTC day, never before the floor or today', async () => {
    const store = memStore();
    const chain = fakeChain();
    const out = await run(store, chain, { event: { backfill: { from: '2026-04-20', to: '2026-11-30' } } });
    const dates = store.get().days.map((d) => d.date);
    expect(dates[0]).toBe('2026-05-03');
    expect(dates.at(-1)).toBe('2026-11-30');
    expect(dates).toHaveLength(212); // 3 May .. 29 Nov backfilled, 30 Nov live
    expect(out.backfilled).toHaveLength(211);
    expect(chain.blockAtOrBefore).toHaveBeenCalledWith(Date.parse('2026-05-03T23:59:59Z') / 1000);
  });

  it('skips backfill days the RPC cannot serve (not an archive node)', async () => {
    const store = memStore();
    const archiveFrom = AT.block - 3 * 7200; // about three days of history
    const out = await run(store, fakeChain({ archiveFrom }), { event: { backfill: { from: '2026-11-20' } } });
    expect(out.skipped.length).toBeGreaterThan(0);
    expect(out.backfilled.length).toBeGreaterThan(0);
    expect(store.get().days.every((d) => d.categories.minting.usd > 0)).toBe(true);
  });

  it('stops backfilling when the time budget runs out, and leaves existing days alone', async () => {
    const store = memStore();
    let budget = 3;
    const out = await run(store, fakeChain(), {
      event: { backfill: { from: '2026-11-01' } },
      remainingMs: () => (budget-- > 0 ? 600_000 : 0),
    });
    expect(out.stoppedAt).toBeDefined();
    expect(out.backfilled).toHaveLength(3);
  });

  it('does not overwrite an existing day unless asked', async () => {
    const day = { date: '2026-11-28', totals: { headline: 7 } };
    const store = memStore({ ...emptyDoc(), days: [day] });
    await run(store, fakeChain(), { event: { backfill: { from: '2026-11-28' } } });
    expect(store.get().days.find((d) => d.date === '2026-11-28').totals.headline).toBe(7);
    await run(store, fakeChain(), { event: { backfill: { from: '2026-11-28', overwrite: true } } });
    expect(store.get().days.find((d) => d.date === '2026-11-28').totals.headline).toBeGreaterThan(7);
  });
});

describe('helpers', () => {
  it('upsertDay sorts by date and replaces a duplicate', () => {
    const days = upsertDay([{ date: '2026-11-03' }, { date: '2026-11-01', v: 1 }], { date: '2026-11-01', v: 2 });
    expect(days).toEqual([{ date: '2026-11-01', v: 2 }, { date: '2026-11-03' }]);
  });

  it('dateRange is inclusive and validates input', () => {
    expect(dateRange('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    expect(() => dateRange('yesterday', '2026-11-02')).toThrow();
  });

  it('assertValidDoc rejects the wrong chain', () => {
    expect(() => assertValidDoc({ version: 1, chainId: 5, days: [] })).toThrow(/chainId/);
  });

  it('parseDefillama prefers the Ethereum default series and keeps one point per day', () => {
    const json = {
      tvl: [{ date: 1, totalLiquidityUSD: 999 }],
      chainTvls: {
        Ethereum: {
          tvl: [
            { date: Date.parse('2026-11-28T00:00:00Z') / 1000, totalLiquidityUSD: 41000.123 },
            { date: Date.parse('2026-11-29T00:00:00Z') / 1000, totalLiquidityUSD: 42000 },
            { date: Date.parse('2026-11-29T15:00:00Z') / 1000, totalLiquidityUSD: 42500 },
          ],
        },
      },
    };
    expect(parseDefillama(json)).toEqual([
      { date: '2026-11-28', usd: 41000.12 },
      { date: '2026-11-29', usd: 42500 },
    ]);
    expect(() => parseDefillama({})).toThrow();
  });

  it('findBlockAtOrBefore finds the last block at or before a timestamp', async () => {
    const latest = { block: 1_000_000, timestamp: 1_800_000_000 };
    // irregular block times: 12 s, with every 10th block taking 24 s
    const ts = (n) => latest.timestamp - (latest.block - n) * 12 - Math.floor((latest.block - n) / 10) * 12;
    const getTs = vi.fn(async (n) => ts(n));
    const target = ts(990_000) + 5;
    const found = await findBlockAtOrBefore(target, latest, getTs);
    expect(found.block).toBe(990_000);
    expect(found.timestamp).toBeLessThanOrEqual(target);
    expect(ts(found.block + 1)).toBeGreaterThan(target);
    expect(getTs.mock.calls.length).toBeLessThan(40);
  });
});
