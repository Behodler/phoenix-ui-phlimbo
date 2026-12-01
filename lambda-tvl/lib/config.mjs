// Static configuration for the TVL snapshotter.
//
// The Lambda cannot import the UI's ContractAddresses, so every mainnet address it reads is
// pinned here. Provenance (verified 2026-11-30 against Behodler/phoenix-phase-2-staging
// d17fe0d server/deployments/mainnet-addresses.ts unless noted):
//   - the strategies' client lists come from AYieldStrategy.getAuthorizedClients() on-chain;
//   - LEGACY_PHUSD_MINTER is the earlier PhusdStableMinter (phase-2-staging README, and
//     broadcast/ActivateERC4626YieldStrategyUSDC.s.sol) and is still a client of the USDe
//     strategy, holding USDe collateral;
//   - the Uniboost pool pairs come from Uniboost.targetPool() on-chain;
//   - UNIV2_USDC_WETH is the canonical Uniswap V2 USDC/WETH pair, used only to price ETH.
// See README.md for the counting rules these addresses feed.

export const CHAIN_ID = 1;
export const SCHEMA_VERSION = 1;

export const TOKENS = {
  USDC: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
  DOLA: { address: '0x865377367054516e17014CcdED1e7d814EDC9ce4', decimals: 18 },
  USDe: { address: '0x4c9EDD5852cd905f086C759E8383e09bff1E68B3', decimals: 18 },
  sUSDS: { address: '0xa3931d71877C0E7a3148CB7Eb4463524FEc27fbD', decimals: 18 },
  phUSD: { address: '0xf3B5B661b92B75C71fA5Aba8Fd95D7514A9CD605', decimals: 18 },
  Antimatter: { address: '0x9CA92B527012DfC6Fdca7B7493C722D5901FF151', decimals: 18 },
  WETH: { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', decimals: 18 },
};

/**
 * Every yield strategy that has held Phoenix deposits since May 2026, current ones first. A
 * strategy that is retired, or not yet deployed at a backfilled block, simply reads 0. `vault`
 * is the ERC4626 it holds (its `vault()` getter); the oldest strategies staked their vault
 * shares elsewhere, so they have none and are read through their clients only.
 * Provenance: phase-2-staging mainnet-addresses.ts and its history (stories 049, 055, 092),
 * with each strategy's `vault()` and clients read on-chain on 2026-11-30. The two `_jun`
 * strategies held the DOLA and USDC deposits for a week during the June migration (traced from
 * the old strategies' Transfer logs); they hold vault shares directly, so their clients read 0.
 */
export const STRATEGIES = {
  USDC: { token: 'USDC', strategy: '0xaFDf8DeA96a0F37Aae4869f813901bf73a3eAB83', vault: '0xa7569A44f348d3D70d8ad5889e50F78E33d80D35' }, // autoUSD
  DOLA: { token: 'DOLA', strategy: '0x981c7BE1460c7C8Cb40B8EB5908B29510Ae0B7EE', vault: '0xb45ad160634c528Cc3D2926d9807104FA3157305' }, // sDOLA
  USDe: { token: 'USDe', strategy: '0xaC2e5936Eca286eC364d4D5Bcca33145fBe57f95', vault: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497' }, // sUSDe
  // ---- retired ----
  DOLA_autoDOLA: { token: 'DOLA', strategy: '0x1760E05356Ec1FBBA159C730781dCfB9920524e2', vault: '0x79eB84B5E30Ef2481c8f00fD0Aa7aAd6Ac0AA54d', retired: true }, // 2026-06-10 .. 09-24
  DOLA_v2: { token: 'DOLA', strategy: '0xE7aEC21BF6420FF483107adCB9360C4b31d69D78', vault: '0x79eB84B5E30Ef2481c8f00fD0Aa7aAd6Ac0AA54d', retired: true }, // .. 2026-06-10
  DOLA_jun: { token: 'DOLA', strategy: '0x90ce274b20A2aF4265152B369d09ce6E6Dc177F9', vault: '0x79eB84B5E30Ef2481c8f00fD0Aa7aAd6Ac0AA54d', retired: true }, // 2026-06-09 .. 06-16, migration staging
  DOLA_v1: { token: 'DOLA', strategy: '0x5cBAd8c3a18F37BC829e319533927a57d2BC99a4', retired: true },
  DOLA_v0: { token: 'DOLA', strategy: '0x01d34d7EF3988C5b981ee06bF0Ba4485Bd8eA20C', retired: true },
  USDC_v1: { token: 'USDC', strategy: '0x8b4A75290A1C4935eC1dfd990374AC4BD4D33952', vault: '0xa7569A44f348d3D70d8ad5889e50F78E33d80D35', retired: true }, // .. 2026-06-10
  USDC_jun: { token: 'USDC', strategy: '0x90af002Ee537Ad5C2c9817Ebd4EF22B2e8952470', vault: '0xa7569A44f348d3D70d8ad5889e50F78E33d80D35', retired: true }, // 2026-06-09 .. 06-16, migration staging
  USDC_v0: { token: 'USDC', strategy: '0xf5F91E8240a0320CAC40b799B25F944a61090E5B', retired: true },
  USDe_v0: { token: 'USDe', strategy: '0xFc629bC5F6339F77635f4F656FBb114A31F7bCB3', vault: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497', retired: true }, // .. 2026-06-10
};

/**
 * Strategy clients, grouped by the category their deposits belong to.
 * A client that is not authorised on a strategy simply reads 0.
 */
export const CLIENTS = {
  minting: {
    PhusdStableMinter: '0x94855ACA13952D81507C92D3CdBb2e25D3bbE60C',
    LegacyPhusdStableMinter: '0x435B0A1884bd0fb5667677C9eb0e59425b1477E5',
  },
  stableStaker: {
    StableStakerV2: '0xA6d3fc83C91B8319D219cEB12B46e3dfF064B58F',
    StableStakerV1: '0xbce8ABC09BaEDCabE93419bF875f6186e182079A', // retired, dust only
  },
};

/** The phUSD farm, every generation (V1 until 2026-05-22, V2 until the V3 cutover, V3 now). */
export const PHLIMBOS = {
  PhlimboV3: '0x8D3A8E3ba43DEb8C7e2110DF437a92243523b6ca',
  PhlimboV2: '0x6084a02C2Ac0127ddF1e617De257c61480A2AeE0',
  PhlimboV1: '0x3984eBC84d45a889dDAc595d13dc0aC2E54819F4',
};

/**
 * The phUSD/sUSDS 50/50 Balancer V3 weighted pool that held phUSD liquidity from 2026-05-02
 * until the move to Uniswap (2026-10-23 .. 10-30). Read for backfill; it is empty now.
 * `getCurrentLiveBalances()` returns raw balances [sUSDS, phUSD] (no rate provider; both 18 dp).
 * `poolers` are every index-4 BalancerPooler that held its BPT (protocol-owned share).
 */
export const BALANCER_PHUSD_POOL = {
  pool: '0x642BB6860b4776CC10b26B8f361Fd139E7f0db04',
  poolers: [
    '0x7f6874332c4629429d70D15f685A8230323F11F1',
    '0x26f89f4b46eb164303985795ee20b15bb1edb38a',
    '0x4da153dc02bb084528d10335759f2c4447e6f73d',
    '0x6e957842afbcd01ce9db296d173f39134b362771',
    '0x7f74388bc970de5e2822036a1ad06fccd156786b',
    '0xC2d1a82C66Fd535ae218b59F77a1B716919a46C3',
  ],
};

/** The protocol's LP holder for the two Phoenix Uniswap V2 pools (UniPoolerV2, NFT index 4). */
export const UNI_POOLER = '0x56997ea45091CBc01DB8a09E60DEDB8b3706a3D2';

/** Phoenix Uniswap V2 pools: each pairs a Phoenix token with sUSDS. */
export const PHOENIX_POOLS = {
  phUSD_sUSDS: { pair: '0x0b96b8ab66d40ba3C7501aa8C28Cdc37688F6F7f', token: 'phUSD' },
  Antimatter_sUSDS: { pair: '0xb6da5138C761Eb7a3Ef7030212bfc9e2EAB8a4DA', token: 'Antimatter' },
};

/**
 * Uniboost dispatchers (NFT indices 1-3): NFT mint USDC buys the target token and adds it to
 * the target's Uniswap V2 pool against WETH. The LP stays on the dispatcher as protocol-owned
 * liquidity. It is NOT locked: the dispatcher owner can move it with rescueERC20.
 */
export const UNIBOOST = {
  EYE: { dispatcher: '0x9cd4E3EB3B519C925a0000239990E27F9019f3B3', pair: '0x54965801946d768b395864019903aEF8B5b63BB3' },
  SCX: { dispatcher: '0x665919d494b4294C643e4f3FA96EaC729b943585', pair: '0x319eAd06eb01E808C80c7eb9bd77C5d8d163AddB' },
  Flax: { dispatcher: '0xBda3314052Ae46b912F22B6202F2c66641eEd183', pair: '0x6dF6B57FB7c35D7C71395F77cb08b82A62635e19' },
};

/** Uniswap V2 USDC/WETH, used only to price ETH (token0 USDC, token1 WETH). */
export const UNIV2_USDC_WETH = '0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc';

export const DEFAULT_RPC_URLS = [
  'https://eth.drpc.org',
  'https://mainnet.gateway.tenderly.co',
  'https://ethereum-rpc.publicnode.com',
];

/**
 * Earliest day a backfill may write: the day after the phUSD liquidity moved into the 50/50
 * Balancer pool (2026-05-02). Before that it sat in a Gyro E-CLP pool whose phUSD price cannot
 * be read as simply, so those days are left out rather than guessed.
 */
export const BACKFILL_FLOOR = '2026-05-03';

export const RESERVE_MS = 30_000;

export const ABI = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'totalSupply', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'convertToAssets', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'token0', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  {
    type: 'function',
    name: 'getReserves',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint112' }, { type: 'uint112' }, { type: 'uint32' }],
  },
  { type: 'function', name: 'getCurrentLiveBalances', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256[]' }] },
  {
    type: 'function',
    name: 'totalBalanceOf',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
];
