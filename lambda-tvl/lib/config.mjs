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

/** The three ERC4626 yield strategies (the Yield Funnel's vaults) and the vault each holds. */
export const STRATEGIES = {
  USDC: {
    strategy: '0xaFDf8DeA96a0F37Aae4869f813901bf73a3eAB83',
    vault: '0xa7569A44f348d3D70d8ad5889e50F78E33d80D35', // autoUSD, asset USDC
    token: 'USDC',
  },
  DOLA: {
    strategy: '0x981c7BE1460c7C8Cb40B8EB5908B29510Ae0B7EE',
    vault: '0xb45ad160634c528Cc3D2926d9807104FA3157305', // sDOLA, asset DOLA
    token: 'DOLA',
  },
  USDe: {
    strategy: '0xaC2e5936Eca286eC364d4D5Bcca33145fBe57f95',
    vault: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497', // sUSDe, asset USDe
    token: 'USDe',
  },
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

/** phUSD staked in the phUSD farm. */
export const PHLIMBO_V3 = '0x8D3A8E3ba43DEb8C7e2110DF437a92243523b6ca';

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
  EYE: { dispatcher: '0x9cd4E3EB3B519C925a0000239990E27F9019f3B3', pair: '0x54965801946d768b395864019903AEF8b5b63bb3' },
  SCX: { dispatcher: '0x665919d494b4294C643e4f3FA96EaC729b943585', pair: '0x319EAD06eB01E808C80c7eB9bd77C5d8d163AddB' },
  Flax: { dispatcher: '0xBda3314052Ae46b912F22B6202F2c66641eEd183', pair: '0x6dF6B57FB7C35d7c71395F77cb08b82A62635E19' },
};

/** Uniswap V2 USDC/WETH, used only to price ETH (token0 USDC, token1 WETH). */
export const UNIV2_USDC_WETH = '0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc';

export const DEFAULT_RPC_URLS = [
  'https://eth.drpc.org',
  'https://mainnet.gateway.tenderly.co',
  'https://ethereum-rpc.publicnode.com',
];

/**
 * Earliest day a backfill may write. Before 2026-10-23 the phUSD pool was on Balancer and the
 * strategy set was different, so these addresses would under-count. History before this date
 * comes from DefiLlama in the UI.
 */
export const BACKFILL_FLOOR = '2026-10-23';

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
  {
    type: 'function',
    name: 'totalBalanceOf',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
];
