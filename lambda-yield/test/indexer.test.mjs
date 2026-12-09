// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { STRATEGIES, SYA } from '../lib/config.mjs';
import { assertNoShrink, assertValidDoc, runIndexer } from '../lib/indexer.mjs';

const [USDC, USDE, DOLA] = STRATEGIES;
const CLIENT_A = '0x1111111111111111111111111111111111111111';
const CLIENT_B = '0x2222222222222222222222222222222222222222';
const tx = (c) => '0x' + c.repeat(64);
const FINAL = 26_500_000;
const tsOf = (n) => 1_750_000_000 + (n - 25_000_000) * 12;

const skimLog = (strategy, hash, logIndex, block, client, amount) => ({
  address: strategy.address,
  transactionHash: hash,
  logIndex,
  blockNumber: BigInt(block),
  args: { token: CLIENT_A, client, withdrawer: SYA.address, amount, recipient: SYA.address },
});

function defaultLogs() {
  return {
    [USDC.address]: [
      // one claim tx, two surplus-bearing clients
      skimLog(USDC, tx('1'), 3, USDC.deployBlock + 10_000, CLIENT_A, 4_000_000n),
      skimLog(USDC, tx('1'), 5, USDC.deployBlock + 10_000, CLIENT_B, 1_000_000n),
    ],
    [USDE.address]: [skimLog(USDE, tx('2'), 1, USDE.deployBlock + 400_000, CLIENT_A, 3n * 10n ** 18n)],
    [DOLA.address]: [skimLog(DOLA, tx('3'), 2, DOLA.deployBlock + 100, CLIENT_B, 2n * 10n ** 18n)],
  };
}

function fakeChain({ logs = defaultLogs(), finalized = FINAL, yields, registered } = {}) {
  let head = finalized;
  const y = yields ?? { [USDC.address]: 1_000_000n, [USDE.address]: 10n ** 18n, [DOLA.address]: 5n * 10n ** 17n };
  return {
    setHead: (n) => (head = n),
    finalizedBlock: vi.fn(async () => head),
    getLogs: vi.fn(async ({ address, fromBlock, toBlock }) =>
      (logs[address] ?? []).filter((l) => Number(l.blockNumber) >= fromBlock && Number(l.blockNumber) <= toBlock),
    ),
    blockTimestamp: vi.fn(async (n) => tsOf(n)),
    yieldStrategies: vi.fn(async () => registered ?? STRATEGIES.map((s) => s.address)),
    getYield: vi.fn(async (address) => (address in y ? y[address] : null)),
  };
}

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

const run = (store, chain, extra = {}) => runIndexer({ store, chain, remainingMs: () => 600_000, log: () => {}, ...extra });

describe('runIndexer', () => {
  it('backfills an empty doc: every strategy scanned from its deploy block, snapshot at finalized, weeks derived', async () => {
    const store = memStore();
    const chain = fakeChain();
    const { summary } = await run(store, chain);
    const doc = store.get();
    expect(assertValidDoc(doc)).toBe(doc);
    expect(doc.cursors).toEqual({ USDC: FINAL, USDe: FINAL, DOLA: FINAL });
    expect(doc.sya).toBe(SYA.address);
    expect(doc.skims).toHaveLength(4);
    // no withdrawer filter, sorted by (block, logIndex), amounts as decimal strings
    expect(doc.skims.map((r) => [r.strategy, r.logIndex, r.amount])).toEqual([
      ['USDC', 3, '4000000'],
      ['USDC', 5, '1000000'],
      ['USDe', 1, '3000000000000000000'],
      ['DOLA', 2, '2000000000000000000'],
    ]);
    expect(doc.skims[0]).toMatchObject({ client: CLIENT_A, withdrawer: SYA.address, timestamp: tsOf(USDC.deployBlock + 10_000) });
    // first scan of each strategy starts at its deploy block
    for (const s of STRATEGIES) {
      const first = chain.getLogs.mock.calls.find(([a]) => a.address === s.address)[0];
      expect(first.fromBlock).toBe(s.deployBlock);
    }
    expect(doc.snapshots).toEqual([
      { block: FINAL, timestamp: tsOf(FINAL), yields: { USDC: '1000000', USDe: '1000000000000000000', DOLA: '500000000000000000' } },
    ]);
    expect(chain.getYield).toHaveBeenCalledWith(USDC.address, FINAL);
    expect(doc.strategies.map((s) => [s.key, s.label, s.deployTimestamp, s.retiredAt])).toEqual([
      ['USDC', 'USDC (autoUSD)', tsOf(USDC.deployBlock), null],
      ['USDe', 'USDe (sUSDe)', tsOf(USDE.deployBlock), null],
      ['DOLA', 'DOLA (sDOLA)', tsOf(DOLA.deployBlock), null],
    ]);
    // realised + pending, all spread into weeks
    // (each week is rounded to 6 dp, so allow the accumulated rounding over ~70 weeks)
    const sum = (k) => doc.weeks.reduce((a, w) => a + w.rawUsd[k], 0);
    expect(sum('USDC')).toBeCloseTo(5 + 1, 4);
    expect(sum('USDe')).toBeCloseTo(3 + 1, 4);
    expect(sum('DOLA')).toBeCloseTo(2 + 0.5, 4);
    expect(doc.weeks.at(-1).provisional).toBe(true);
    expect(summary).toMatchObject({ wrote: true, added: 4, snapshot: FINAL });
    expect(store.write).toHaveBeenCalledTimes(1);
  });

  it('a second run with nothing new is idempotent: no write', async () => {
    const store = memStore();
    const chain = fakeChain();
    await run(store, chain);
    const before = JSON.stringify(store.get());
    const { summary } = await run(store, chain);
    expect(summary).toMatchObject({ wrote: false, added: 0, snapshot: null });
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(store.get())).toBe(before);
  });

  it('a later run appends new skims, advances cursors and takes a new snapshot', async () => {
    const logs = defaultLogs();
    const store = memStore();
    const chain = fakeChain({ logs });
    await run(store, chain);
    logs[USDC.address].push(skimLog(USDC, tx('4'), 0, FINAL + 50, CLIENT_A, 9_000_000n));
    chain.setHead(FINAL + 100);
    const { summary } = await run(store, chain);
    const doc = store.get();
    expect(summary).toMatchObject({ wrote: true, added: 1, snapshot: FINAL + 100 });
    expect(doc.skims).toHaveLength(5);
    expect(doc.snapshots.map((s) => s.block)).toEqual([FINAL, FINAL + 100]);
    // the second scan resumed at cursor + 1
    const resumed = chain.getLogs.mock.calls.filter(([a]) => a.address === USDC.address).at(-1)[0];
    expect(resumed.fromBlock).toBe(FINAL + 1);
  });

  it('the shrink guard throws when skims or snapshots would shrink, and passes otherwise', () => {
    const prev = { skims: [1, 2], snapshots: [1] };
    expect(() => assertNoShrink(prev, { skims: [1], snapshots: [1] })).toThrow(/skims would shrink 2 → 1/);
    expect(() => assertNoShrink(prev, { skims: [1, 2], snapshots: [] })).toThrow(/snapshots would shrink 1 → 0/);
    expect(() => assertNoShrink(prev, { skims: [1, 2, 3], snapshots: [1, 2] })).not.toThrow();
  });

  it('keeps stored rows the chain no longer returns (existing rows always win, never shrink)', async () => {
    const store = memStore();
    await run(store, fakeChain());
    // a later run against a chain that returns nothing at all
    const chain = fakeChain({ logs: {}, finalized: FINAL + 10 });
    await run(store, chain);
    expect(store.get().skims).toHaveLength(4);
    expect(store.get().snapshots).toHaveLength(2);
  });

  it('takes no snapshot while any cursor is short of the finalized block', async () => {
    const store = memStore();
    const chain = fakeChain();
    // time runs out before the third strategy is scanned
    let n = 0;
    const { summary } = await runIndexer({
      store,
      chain,
      log: () => {},
      remainingMs: () => (n++ < 2 ? 600_000 : 0),
      scan: { initialChunk: 10_000_000, minChunk: 100, maxChunk: 10_000_000, reserveMs: 30_000 },
    });
    const doc = store.get();
    expect(doc.cursors.USDC).toBe(FINAL);
    expect(doc.cursors.USDe).toBe(FINAL);
    expect(doc.cursors.DOLA).toBe(DOLA.deployBlock - 1);
    expect(doc.snapshots).toEqual([]);
    expect(chain.getYield).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ wrote: true, snapshot: null });
    // the weeks still exist (backfill-only), ending at the latest skim
    expect(doc.weeks.at(-1).provisional).toBe(true);
  });

  it('an unregistered strategy (getYield revert) is marked retired, keeps its history and does not fail the run', async () => {
    const store = memStore();
    const logs = [];
    const chain = fakeChain({
      yields: { [USDC.address]: 1_000_000n, [DOLA.address]: 0n }, // USDe → null (StrategyNotRegistered)
      registered: [USDC.address, DOLA.address],
    });
    const { summary } = await runIndexer({ store, chain, remainingMs: () => 600_000, log: (m) => logs.push(m) });
    const doc = store.get();
    const usde = doc.strategies.find((s) => s.key === 'USDe');
    expect(usde.retiredAt).toEqual({ block: FINAL, timestamp: tsOf(FINAL) });
    expect(doc.snapshots[0].yields).toEqual({ USDC: '1000000', DOLA: '0' });
    expect(doc.skims.filter((r) => r.strategy === 'USDe')).toHaveLength(1);
    expect(summary.retired).toEqual(['USDe']);
    expect(logs.some((m) => m.includes('checkpointing is future work'))).toBe(true);
    // the drift check runs before the snapshot, so this first run reports the missing strategy
    expect(logs.some((m) => m.startsWith('WARN SYA getYieldStrategies differs'))).toBe(true);

    // the next run does not snapshot it again
    chain.setHead(FINAL + 10);
    chain.getYield.mockClear();
    logs.length = 0;
    await runIndexer({ store, chain, remainingMs: () => 600_000, log: (m) => logs.push(m) });
    // once retired, it is excluded from the drift check
    expect(logs.some((m) => m.startsWith('WARN SYA getYieldStrategies differs'))).toBe(false);
    expect(chain.getYield.mock.calls.map(([a]) => a)).toEqual([USDC.address, DOLA.address]);
    expect(store.get().snapshots.at(-1).yields).not.toHaveProperty('USDe');
  });

  it('skips the snapshot (but keeps the scan) when a getYield read fails for another reason', async () => {
    const store = memStore();
    const chain = fakeChain();
    chain.getYield.mockImplementationOnce(async () => {
      throw new Error('timeout');
    });
    const { summary } = await run(store, chain);
    expect(summary).toMatchObject({ wrote: true, snapshot: null, added: 4 });
    expect(store.get().strategies.every((s) => s.retiredAt === null)).toBe(true);
  });

  it('warns, without changing behaviour, when the live registry differs from the pinned set', async () => {
    const logs = [];
    const chain = fakeChain({ registered: [USDC.address, USDE.address, DOLA.address, CLIENT_A] });
    await runIndexer({ store: memStore(), chain, remainingMs: () => 600_000, log: (m) => logs.push(m) });
    expect(logs.some((m) => m.startsWith('WARN SYA getYieldStrategies differs') && m.includes(CLIENT_A.toLowerCase()))).toBe(true);
  });

  it('does not advance a cursor when timestamp enrichment fails', async () => {
    const store = memStore();
    const chain = fakeChain();
    chain.blockTimestamp.mockImplementation(async (n) => {
      if (n === USDC.deployBlock + 10_000) throw new Error('rpc down');
      return tsOf(n);
    });
    await run(store, chain);
    const doc = store.get();
    expect(doc.cursors.USDC).toBe(USDC.deployBlock - 1);
    expect(doc.skims.some((r) => r.strategy === 'USDC')).toBe(false);
    expect(doc.snapshots).toEqual([]);
  });

  it('rejects a malformed stored doc without writing', async () => {
    const store = memStore({ version: 2, chainId: 1 });
    await expect(run(store, fakeChain())).rejects.toThrow(/version/);
    expect(store.write).not.toHaveBeenCalled();
  });
});
