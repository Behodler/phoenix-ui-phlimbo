// Pure TVL maths: the list of contract reads, and the snapshot built from their results.
// No I/O here, so the counting rules are unit-tested directly (test/snapshot.test.mjs).
//
// Counting rules (see README.md for the reasoning):
//   minting       stables deposited through the phUSD minters, read per client from each
//                 yield strategy (totalBalanceOf), plus any strategy remainder (unclaimed yield)
//   stableStaker  stables staked in Stable Staker, per client from each strategy, plus the
//                 stakers' idle balances
//   staking       phUSD in the phUSD farm (every Phlimbo generation), at the phUSD market price
//   phoenixPools  the phUSD/sUSDS and Antimatter/sUSDS Uniswap V2 pools, both sides at market,
//                 plus the earlier 50/50 phUSD/sUSDS pool while it held liquidity
//   tokenPol      the Uniboost LP (EYE, SCX, Flax against WETH), valued as twice the WETH side,
//                 plus USDC on the dispatchers waiting to be pooled
// headline = all five; defillamaComparable = minting + stableStaker (DefiLlama's default TVL).
// Stablecoins (USDC, DOLA, USDe, USDS) are valued at $1. phUSD is NOT: it is priced from its pool.
//
// Every strategy, farm and pool that has ever held Phoenix value is read on every run, so a
// backfilled day counts whatever was live then. Reads of retired contracts are OPTIONAL: they
// count as zero when they fail and never block a snapshot (see isOptional).
import {
  BALANCER_PHUSD_POOL,
  CLIENTS,
  PHLIMBOS,
  PHOENIX_POOLS,
  STRATEGIES,
  TOKENS,
  UNI_POOLER,
  UNIBOOST,
  UNIV2_USDC_WETH,
} from './config.mjs';

const ONE = 10n ** 18n;

/** Key of the earlier phUSD/sUSDS pool inside phoenixPools.pools. */
export const EARLIER_POOL = 'phUSD_sUSDS_earlier';

const RETIRED = new Set(Object.entries(STRATEGIES).filter(([, s]) => s.retired).map(([id]) => id));
const OLD_FARMS = new Set(Object.keys(PHLIMBOS).filter((name) => name !== 'PhlimboV3'));

/**
 * A read whose failure is expected and harmless: retired strategies, older farms and the
 * earlier pool (some are not deployed at a backfilled block, and the pool's vault is paused).
 */
export function isOptional(key) {
  const [kind, id] = key.split('.');
  if (kind === 'vault' || kind === 'strategy') return RETIRED.has(id);
  if (kind === 'staking') return OLD_FARMS.has(id);
  return kind === 'earlier';
}

/** Distinct stablecoin symbols across all strategies, in config order. */
const STABLES = [...new Set(Object.values(STRATEGIES).map((s) => s.token))];

/** Every read a snapshot needs, as `{ key, address, functionName, args }`. One multicall. */
export function buildCalls() {
  const calls = [];
  const add = (key, address, functionName, args = []) => calls.push({ key, address, functionName, args });

  for (const [id, s] of Object.entries(STRATEGIES)) {
    if (s.vault) {
      add(`vault.${id}.shares`, s.vault, 'balanceOf', [s.strategy]);
      add(`vault.${id}.rate`, s.vault, 'convertToAssets', [ONE]);
    }
    for (const group of Object.values(CLIENTS)) {
      for (const [name, client] of Object.entries(group)) {
        add(`strategy.${id}.${name}`, s.strategy, 'totalBalanceOf', [TOKENS[s.token].address, client]);
      }
    }
  }
  for (const [name, staker] of Object.entries(CLIENTS.stableStaker)) {
    for (const sym of STABLES) add(`idle.${sym}.${name}`, TOKENS[sym].address, 'balanceOf', [staker]);
  }

  for (const [name, farm] of Object.entries(PHLIMBOS)) add(`staking.${name}`, TOKENS.phUSD.address, 'balanceOf', [farm]);
  add('sUSDS.rate', TOKENS.sUSDS.address, 'convertToAssets', [ONE]);

  for (const [name, p] of Object.entries(PHOENIX_POOLS)) {
    add(`pool.${name}.reserves`, p.pair, 'getReserves');
    add(`pool.${name}.token0`, p.pair, 'token0');
    add(`pool.${name}.supply`, p.pair, 'totalSupply');
    add(`pool.${name}.pol`, p.pair, 'balanceOf', [UNI_POOLER]);
  }

  const bp = BALANCER_PHUSD_POOL;
  add('earlier.balances', bp.pool, 'getCurrentLiveBalances');
  add('earlier.supply', bp.pool, 'totalSupply');
  bp.poolers.forEach((pooler, i) => add(`earlier.pol${i}`, bp.pool, 'balanceOf', [pooler]));

  add('eth.reserves', UNIV2_USDC_WETH, 'getReserves');
  for (const [name, u] of Object.entries(UNIBOOST)) {
    add(`uniboost.${name}.reserves`, u.pair, 'getReserves');
    add(`uniboost.${name}.token0`, u.pair, 'token0');
    add(`uniboost.${name}.supply`, u.pair, 'totalSupply');
    add(`uniboost.${name}.lp`, u.pair, 'balanceOf', [u.dispatcher]);
    add(`uniboost.${name}.usdc`, TOKENS.USDC.address, 'balanceOf', [u.dispatcher]);
  }
  return calls;
}

/** bigint with `decimals` → JS number. Fine for display-scale values. */
export const toNum = (v, decimals = 18) => Number(v) / 10 ** decimals;

const round = (n, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;
const sameAddr = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

/**
 * Splits a Uniswap V2 pair's reserves into `{ mine, other }` given which token is "mine".
 * `reserves` is the getReserves tuple `[r0, r1, ts]`.
 */
function sides(reserves, token0, mine) {
  const [r0, r1] = reserves;
  return sameAddr(token0, mine) ? { mine: r0, other: r1 } : { mine: r1, other: r0 };
}

/**
 * Builds one snapshot from the read results.
 *
 * @param {Record<string, unknown>} r  key → result (bigint, address, or reserves tuple). A key
 *        that is missing or `null` (a failed read) counts as zero and is listed in `partial`.
 * @param {{ block: number, timestamp: number }} at
 */
export function computeSnapshot(r, at) {
  const partial = [];
  const miss = (key) => {
    if (!isOptional(key)) partial.push(key);
  };
  const big = (key) => {
    const v = r[key];
    if (typeof v === 'bigint') return v;
    miss(key);
    return 0n;
  };
  const tuple = (key) => {
    const v = r[key];
    if (Array.isArray(v) && typeof v[0] === 'bigint') return v;
    miss(key);
    return [0n, 0n, 0];
  };
  const addr = (key) => {
    const v = r[key];
    if (typeof v === 'string') return v;
    miss(key);
    return '0x0000000000000000000000000000000000000000';
  };

  // ---- prices -------------------------------------------------------------------------
  const sUSDSRate = toNum(big('sUSDS.rate')); // USDS per sUSDS, USDS = $1
  const pricePoolToken = (name) => {
    const p = PHOENIX_POOLS[name];
    const { mine, other } = sides(tuple(`pool.${name}.reserves`), addr(`pool.${name}.token0`), TOKENS[p.token].address);
    const mineN = toNum(mine);
    return { mine: mineN, sUSDS: toNum(other), price: mineN > 0 ? (toNum(other) * sUSDSRate) / mineN : 0 };
  };
  const uniPhUSD = pricePoolToken('phUSD_sUSDS');
  const amPool = pricePoolToken('Antimatter_sUSDS');
  // The earlier 50/50 pool: getCurrentLiveBalances() is [sUSDS, phUSD], raw, both 18 dp.
  const eb = r['earlier.balances'];
  const earlier =
    Array.isArray(eb) && eb.length >= 2 && typeof eb[0] === 'bigint'
      ? { sUSDS: toNum(eb[0]), mine: toNum(eb[1]) }
      : { sUSDS: 0, mine: 0 };
  earlier.price = earlier.mine > 0 ? (earlier.sUSDS * sUSDSRate) / earlier.mine : 0;
  // phUSD is priced where most of its liquidity sits that day.
  const phUSDPrice = (earlier.sUSDS > uniPhUSD.sUSDS ? earlier : uniPhUSD).price;
  const [ethUsdc, ethWeth] = tuple('eth.reserves'); // token0 USDC, token1 WETH
  const ethPrice = ethWeth > 0n ? toNum(ethUsdc, 6) / toNum(ethWeth) : 0;
  const prices = {
    phUSD: round(phUSDPrice, 6),
    antimatter: round(amPool.price, 6),
    sUSDS: round(sUSDSRate, 6),
    eth: round(ethPrice, 2),
  };

  // ---- minting + stableStaker (vault deposits) ---------------------------------------
  const minting = { usd: 0, tokens: {} };
  const stableStaker = { usd: 0, tokens: {} };
  for (const sym of STABLES) {
    minting.tokens[sym] = 0;
    stableStaker.tokens[sym] = 0;
  }
  for (const [id, s] of Object.entries(STRATEGIES)) {
    const dec = TOKENS[s.token].decimals;
    const vaultTotal = s.vault ? toNum(big(`vault.${id}.shares`)) * toNum(big(`vault.${id}.rate`), dec) : 0;
    const sumClients = (group) =>
      Object.keys(CLIENTS[group]).reduce((acc, name) => acc + toNum(big(`strategy.${id}.${name}`), dec), 0);
    const staker = sumClients('stableStaker');
    // The minting row takes the vault total less the staker's share, so unharvested yield in the
    // strategy (which the Yield Funnel sells) is counted once, here. A strategy with no vault
    // read is counted through its clients only.
    const mint = Math.max(vaultTotal - staker, sumClients('minting'));
    minting.tokens[s.token] += mint;
    stableStaker.tokens[s.token] += staker;
  }
  for (const sym of STABLES) {
    const dec = TOKENS[sym].decimals;
    stableStaker.tokens[sym] += Object.keys(CLIENTS.stableStaker).reduce((acc, name) => acc + toNum(big(`idle.${sym}.${name}`), dec), 0);
    minting.usd += minting.tokens[sym];
    stableStaker.usd += stableStaker.tokens[sym];
    minting.tokens[sym] = round(minting.tokens[sym], 4);
    stableStaker.tokens[sym] = round(stableStaker.tokens[sym], 4);
  }

  // ---- staking ------------------------------------------------------------------------
  const stakedPhUSD = Object.keys(PHLIMBOS).reduce((acc, name) => acc + toNum(big(`staking.${name}`)), 0);
  const staking = { usd: stakedPhUSD * prices.phUSD, tokens: { phUSD: round(stakedPhUSD, 4) } };

  // ---- Phoenix pools --------------------------------------------------------------------
  const phoenixPools = { usd: 0, protocolOwnedUsd: 0, pools: {} };
  const addPool = (name, pool, token, share) => {
    const usd = 2 * pool.sUSDS * sUSDSRate; // both sides are worth the same at the pool price
    phoenixPools.pools[name] = {
      usd: round(usd),
      protocolOwnedShare: round(share, 4),
      tokens: { [token]: round(pool.mine, 4), sUSDS: round(pool.sUSDS, 4) },
    };
    phoenixPools.usd += usd;
    phoenixPools.protocolOwnedUsd += usd * share;
  };
  const shareOf = (owned, supply) => (supply > 0n ? Number((owned * 1_000_000n) / supply) / 1_000_000 : 0);
  for (const [name, pool] of [['phUSD_sUSDS', uniPhUSD], ['Antimatter_sUSDS', amPool]]) {
    addPool(name, pool, PHOENIX_POOLS[name].token, shareOf(big(`pool.${name}.pol`), big(`pool.${name}.supply`)));
  }
  if (earlier.sUSDS >= 0.5) { // the drained pool keeps a few wei of minimum supply
    const owned = BALANCER_PHUSD_POOL.poolers.reduce((acc, _, i) => acc + big(`earlier.pol${i}`), 0n);
    addPool(EARLIER_POOL, earlier, 'phUSD', Math.min(1, shareOf(owned, big('earlier.supply'))));
  }

  // ---- Uniboost protocol-owned liquidity ------------------------------------------------
  const tokenPol = { usd: 0, protocolOwnedUsd: 0, pools: {} };
  for (const name of Object.keys(UNIBOOST)) {
    const [r0, r1] = tuple(`uniboost.${name}.reserves`);
    const wethReserve = sameAddr(addr(`uniboost.${name}.token0`), TOKENS.WETH.address) ? r0 : r1;
    const supply = big(`uniboost.${name}.supply`);
    const share = supply > 0n ? Number((big(`uniboost.${name}.lp`) * 1_000_000n) / supply) / 1_000_000 : 0;
    const lpUsd = 2 * toNum(wethReserve) * share * ethPrice;
    const pending = toNum(big(`uniboost.${name}.usdc`), 6);
    tokenPol.pools[name] = { usd: round(lpUsd + pending), protocolOwnedShare: round(share, 4), weth: round(toNum(wethReserve) * share, 6) };
    tokenPol.usd += lpUsd + pending;
  }
  tokenPol.protocolOwnedUsd = tokenPol.usd;

  const categories = {
    minting: { ...minting, usd: round(minting.usd) },
    stableStaker: { ...stableStaker, usd: round(stableStaker.usd) },
    staking: { ...staking, usd: round(staking.usd) },
    phoenixPools: { ...phoenixPools, usd: round(phoenixPools.usd), protocolOwnedUsd: round(phoenixPools.protocolOwnedUsd) },
    tokenPol: { ...tokenPol, usd: round(tokenPol.usd), protocolOwnedUsd: round(tokenPol.protocolOwnedUsd) },
  };
  const totals = {
    headline: round(Object.values(categories).reduce((a, c) => a + c.usd, 0)),
    defillamaComparable: round(categories.minting.usd + categories.stableStaker.usd),
    protocolOwned: round(categories.phoenixPools.protocolOwnedUsd + categories.tokenPol.protocolOwnedUsd),
  };

  const snap = {
    date: new Date(at.timestamp * 1000).toISOString().slice(0, 10),
    block: at.block,
    timestamp: at.timestamp,
    prices,
    categories,
    totals,
  };
  if (partial.length) snap.partial = [...new Set(partial)].sort();
  return snap;
}
