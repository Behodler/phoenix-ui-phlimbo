// Pure TVL maths: the list of contract reads, and the snapshot built from their results.
// No I/O here, so the counting rules are unit-tested directly (test/snapshot.test.mjs).
//
// Counting rules (see README.md for the reasoning):
//   minting       stables deposited through the phUSD minters, read per client from each
//                 yield strategy (totalBalanceOf), plus any strategy remainder (unclaimed yield)
//   stableStaker  stables staked in Stable Staker, per client from each strategy, plus the
//                 stakers' idle balances
//   staking       phUSD in the phUSD farm (PhlimboV3), at the phUSD market price
//   phoenixPools  the phUSD/sUSDS and Antimatter/sUSDS Uniswap V2 pools, both sides at market
//   tokenPol      the Uniboost LP (EYE, SCX, Flax against WETH), valued as twice the WETH side,
//                 plus USDC on the dispatchers waiting to be pooled
// headline = all five; defillamaComparable = minting + stableStaker (DefiLlama's default TVL).
// Stablecoins (USDC, DOLA, USDe, USDS) are valued at $1. phUSD is NOT: it is priced from its pool.
import {
  CLIENTS,
  PHLIMBO_V3,
  PHOENIX_POOLS,
  STRATEGIES,
  TOKENS,
  UNI_POOLER,
  UNIBOOST,
  UNIV2_USDC_WETH,
} from './config.mjs';

const ONE = 10n ** 18n;

/** Every read a snapshot needs, as `{ key, address, functionName, args }`. One multicall. */
export function buildCalls() {
  const calls = [];
  const add = (key, address, functionName, args = []) => calls.push({ key, address, functionName, args });

  for (const [sym, s] of Object.entries(STRATEGIES)) {
    add(`vault.${sym}.shares`, s.vault, 'balanceOf', [s.strategy]);
    add(`vault.${sym}.rate`, s.vault, 'convertToAssets', [ONE]);
    for (const group of Object.values(CLIENTS)) {
      for (const [name, client] of Object.entries(group)) {
        add(`strategy.${sym}.${name}`, s.strategy, 'totalBalanceOf', [TOKENS[s.token].address, client]);
      }
    }
  }
  for (const [name, staker] of Object.entries(CLIENTS.stableStaker)) {
    for (const sym of Object.keys(STRATEGIES)) {
      add(`idle.${sym}.${name}`, TOKENS[STRATEGIES[sym].token].address, 'balanceOf', [staker]);
    }
  }

  add('staking.phUSD', TOKENS.phUSD.address, 'balanceOf', [PHLIMBO_V3]);
  add('sUSDS.rate', TOKENS.sUSDS.address, 'convertToAssets', [ONE]);

  for (const [name, p] of Object.entries(PHOENIX_POOLS)) {
    add(`pool.${name}.reserves`, p.pair, 'getReserves');
    add(`pool.${name}.token0`, p.pair, 'token0');
    add(`pool.${name}.supply`, p.pair, 'totalSupply');
    add(`pool.${name}.pol`, p.pair, 'balanceOf', [UNI_POOLER]);
  }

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
  const big = (key) => {
    const v = r[key];
    if (typeof v === 'bigint') return v;
    partial.push(key);
    return 0n;
  };
  const tuple = (key) => {
    const v = r[key];
    if (Array.isArray(v) && typeof v[0] === 'bigint') return v;
    partial.push(key);
    return [0n, 0n, 0];
  };
  const addr = (key) => {
    const v = r[key];
    if (typeof v === 'string') return v;
    partial.push(key);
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
  const phUSDPool = pricePoolToken('phUSD_sUSDS');
  const amPool = pricePoolToken('Antimatter_sUSDS');
  const [ethUsdc, ethWeth] = tuple('eth.reserves'); // token0 USDC, token1 WETH
  const ethPrice = ethWeth > 0n ? toNum(ethUsdc, 6) / toNum(ethWeth) : 0;
  const prices = {
    phUSD: round(phUSDPool.price, 6),
    antimatter: round(amPool.price, 6),
    sUSDS: round(sUSDSRate, 6),
    eth: round(ethPrice, 2),
  };

  // ---- minting + stableStaker (vault deposits) ---------------------------------------
  const minting = { usd: 0, tokens: {} };
  const stableStaker = { usd: 0, tokens: {} };
  for (const [sym, s] of Object.entries(STRATEGIES)) {
    const dec = TOKENS[s.token].decimals;
    const vaultTotal = toNum(big(`vault.${sym}.shares`)) * toNum(big(`vault.${sym}.rate`), dec);
    const sumClients = (group) =>
      Object.keys(CLIENTS[group]).reduce((acc, name) => acc + toNum(big(`strategy.${sym}.${name}`), dec), 0);
    const staker = sumClients('stableStaker');
    const idle = Object.keys(CLIENTS.stableStaker).reduce((acc, name) => acc + toNum(big(`idle.${sym}.${name}`), dec), 0);
    // The minting row takes the vault total less the staker's share, so unharvested yield in the
    // strategy (which the Yield Funnel sells) is counted once, here.
    const mint = Math.max(vaultTotal - staker, sumClients('minting'));
    minting.tokens[sym] = round(mint, 4);
    stableStaker.tokens[sym] = round(staker + idle, 4);
    minting.usd += mint;
    stableStaker.usd += staker + idle;
  }

  // ---- staking ------------------------------------------------------------------------
  const stakedPhUSD = toNum(big('staking.phUSD'));
  const staking = { usd: stakedPhUSD * prices.phUSD, tokens: { phUSD: round(stakedPhUSD, 4) } };

  // ---- Phoenix pools --------------------------------------------------------------------
  const phoenixPools = { usd: 0, protocolOwnedUsd: 0, pools: {} };
  for (const [name, pool] of [['phUSD_sUSDS', phUSDPool], ['Antimatter_sUSDS', amPool]]) {
    const usd = 2 * pool.sUSDS * sUSDSRate; // both sides are worth the same at the pool price
    const supply = big(`pool.${name}.supply`);
    const share = supply > 0n ? Number((big(`pool.${name}.pol`) * 1_000_000n) / supply) / 1_000_000 : 0;
    phoenixPools.pools[name] = {
      usd: round(usd),
      protocolOwnedShare: round(share, 4),
      tokens: { [PHOENIX_POOLS[name].token]: round(pool.mine, 4), sUSDS: round(pool.sUSDS, 4) },
    };
    phoenixPools.usd += usd;
    phoenixPools.protocolOwnedUsd += usd * share;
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
