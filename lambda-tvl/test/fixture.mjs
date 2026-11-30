// Raw on-chain reads taken on 2026-11-30 (Ethereum mainnet, ~block 26.5M), keyed as
// buildCalls() keys them. Every key buildCalls() produces is present, so a snapshot built from
// this fixture has no `partial` list. Values not worth pinning precisely (dust, the non-WETH
// side of the Uniboost pairs, the ETH price pair) are rounded but realistic.
import { BALANCER_PHUSD_POOL, CLIENTS, STRATEGIES, TOKENS } from '../lib/config.mjs';

const EYE = '0x155ff1A85F440EE0A382eA949f24CE4E0b751c65';
const SCX = '0x1B8568FbB47708E9E9D31Ff303254f748805bF21';
const FLAX = '0x0cf758D4303295C43CD95e1232f0101ADb3DA9E8';

/** Zero reads for every retired strategy (they were all drained into the current ones). */
function retiredReads() {
  const out = {};
  for (const [id, s] of Object.entries(STRATEGIES)) {
    if (!s.retired) continue;
    if (s.vault) {
      out[`vault.${id}.shares`] = 0n;
      out[`vault.${id}.rate`] = 10n ** 18n;
    }
    for (const group of Object.values(CLIENTS)) for (const name of Object.keys(group)) out[`strategy.${id}.${name}`] = 0n;
  }
  return out;
}

export const FIXTURE = {
  // ---- vaults held by each strategy, and their share price ------------------------------
  'vault.USDC.shares': 16176864594691502623340n,
  'vault.USDC.rate': 1115290n, // autoUSD: USDC (6 dp) per 1e18 shares
  'vault.DOLA.shares': 11822676589181174822463n,
  'vault.DOLA.rate': 1433516377298441975n,
  'vault.USDe.shares': 6052308147531031395594n,
  'vault.USDe.rate': 1260926894080386425n,
  // ---- per-client balances inside each strategy ------------------------------------------
  'strategy.USDC.PhusdStableMinter': 14632211305n,
  'strategy.USDC.LegacyPhusdStableMinter': 0n,
  'strategy.USDC.StableStakerV2': 3409689129n,
  'strategy.USDC.StableStakerV1': 0n,
  'strategy.DOLA.PhusdStableMinter': 14658233116821782301870n,
  'strategy.DOLA.LegacyPhusdStableMinter': 0n,
  'strategy.DOLA.StableStakerV2': 2289767397272315782270n,
  'strategy.DOLA.StableStakerV1': 0n,
  'strategy.USDe.PhusdStableMinter': 189751430324343707313n,
  'strategy.USDe.LegacyPhusdStableMinter': 3751524582149508111064n,
  'strategy.USDe.StableStakerV2': 3690242379405756666974n,
  'strategy.USDe.StableStakerV1': 0n,
  // ---- idle balances on the stakers -------------------------------------------------------
  'idle.USDC.StableStakerV2': 2687263n,
  'idle.USDC.StableStakerV1': 10735355n,
  'idle.DOLA.StableStakerV2': 0n,
  'idle.DOLA.StableStakerV1': 7236470580201473092n,
  'idle.USDe.StableStakerV2': 7696189901505925788n,
  'idle.USDe.StableStakerV1': 50815810653285321924n,
  // ---- phUSD farm + sUSDS ------------------------------------------------------------------
  'staking.PhlimboV3': 17252614462752605249341n,
  'staking.PhlimboV2': 0n,
  'staking.PhlimboV1': 0n,
  'sUSDS.rate': 1118135387226004724n,
  // ---- Phoenix Uniswap V2 pools ------------------------------------------------------------
  'pool.phUSD_sUSDS.reserves': [27973430201173085391536n, 36072709429688048004439n, 1764500000],
  'pool.phUSD_sUSDS.token0': TOKENS.sUSDS.address,
  'pool.phUSD_sUSDS.supply': 31749257668617261687031n,
  'pool.phUSD_sUSDS.pol': 20274588928965789756834n,
  'pool.Antimatter_sUSDS.reserves': [2449505856500994267893n, 2162823948888903773580n, 1764500000],
  'pool.Antimatter_sUSDS.token0': TOKENS.Antimatter.address,
  'pool.Antimatter_sUSDS.supply': 2259432789466222880574n,
  'pool.Antimatter_sUSDS.pol': 2259432789466222879574n,
  // ---- the earlier 50/50 phUSD/sUSDS pool: empty since the move to Uniswap -----------------
  'earlier.balances': [0n, 0n],
  'earlier.supply': 0n,
  ...Object.fromEntries(BALANCER_PHUSD_POOL.poolers.map((_, i) => [`earlier.pol${i}`, 0n])),
  // ---- retired strategies: emptied by their migrations ------------------------------------
  ...retiredReads(),
  // ---- ETH price (USDC/WETH, token0 USDC): 1,651.79 USDC per WETH ----------------------------
  'eth.reserves': [16517900000000n, 10000000000000000000000n, 1764500000],
  // ---- Uniboost pairs (target token vs WETH; WETH is token1 in all three) -------------------
  'uniboost.EYE.reserves': [862224362175757008018513n, 5367203323111281405n, 1764500000],
  'uniboost.EYE.token0': EYE,
  'uniboost.EYE.supply': 1278994649787895788859n,
  'uniboost.EYE.lp': 129431603374945092514n,
  'uniboost.EYE.usdc': 0n,
  'uniboost.SCX.reserves': [125000000000000000000n, 1550311543597150873n, 1764500000],
  'uniboost.SCX.token0': SCX,
  'uniboost.SCX.supply': 12388819748795105243n,
  'uniboost.SCX.lp': 3103909309245173635n,
  'uniboost.SCX.usdc': 0n,
  'uniboost.Flax.reserves': [168000000000000000000000n, 209269834592009518n, 1764500000],
  'uniboost.Flax.token0': FLAX,
  'uniboost.Flax.supply': 187856222377749377884n,
  'uniboost.Flax.lp': 26937183881657729161n,
  'uniboost.Flax.usdc': 15066126n,
};

export const AT = { block: 26_500_000, timestamp: 1796040000 }; // 2026-11-30T12:00Z
