// Static configuration for the gross-yield indexer.
//
// The Lambda cannot import the UI's ContractAddresses (each zip is
// self-contained), so the three live yield strategies and the SYA are pinned
// here. Addresses cross-checked against lambda-tvl/lib/config.mjs STRATEGIES.
//
// Provenance (verified 2026-12-09, story 110): every deploy block below was
// read from the CREATE receipt in the cited phase-2-staging broadcast file;
// in each case the receipt's contractAddress matches the pinned address and
// its status is 0x1.
import { parseAbiItem } from 'viem';

export const CHAIN_ID = 1;
export const SCHEMA_VERSION = 1;

// phase-2-staging/lib/vault/src/AYieldStrategy.sol L127-129. Emitted by the
// concrete strategies' _accrueSurplusShares, once per surplus-bearing client
// per skim. `amount` is the client's gross surplus snapshot in the token's
// native decimals (before buffer, slippage, discount or split).
export const EVENTS = {
  surplusSkimmed: parseAbiItem(
    'event SurplusSkimmed(address indexed token, address indexed client, address indexed withdrawer, uint256 amount, address recipient)',
  ),
};
export const SURPLUS_SKIMMED_TOPIC0 = '0xeee91b028207b902635421169b1a1e639a458be9f3491016e74126e27be517ee';

// stable-yield-accumulator/src/StableYieldAccumulator.sol L353 (getYieldStrategies)
// and L870-880 (getYield: sum over authorised clients of max(0, balance − principal),
// native decimals; reverts StrategyNotRegistered for an unregistered strategy).
export const SYA_ABI = [
  {
    type: 'function',
    name: 'getYield',
    stateMutability: 'view',
    inputs: [{ name: 'strategy', type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'getYieldStrategies',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address[]' }],
  },
  { type: 'error', name: 'StrategyNotRegistered', inputs: [] },
];
// keccak256('StrategyNotRegistered()')[0:4]
export const STRATEGY_NOT_REGISTERED_SELECTOR = '0x4f343756';

// The current StableYieldAccumulator.
//   block — phase-2-staging broadcast/ReplaceSYAGateOffMainnet.s.sol/1/
//           run-1794268598402.json, CREATE receipt tx 0x8066a1d3…8ceb8,
//           blockNumber 0x19289b4 = 26380724.
export const SYA = {
  address: '0x9d69c68F354575B95c1ebf7E87DB85BF3BFF2cE8',
  deployBlock: 26380724,
};

// The three strategies registered on SYA 0x9d69 (getYieldStrategies order:
// USDC, USDe, DOLA). All valued at $1 per token unit, matching the SYA's
// TokenConfigSet rate of 1e18 for each and lambda-tvl.
export const STRATEGIES = [
  {
    key: 'USDC',
    // ERC4626YieldStrategy over autoUSD.
    //   block — broadcast/MigrateSaga2Deploy.s.sol/1/run-1781578308606.json,
    //           tx 0xb9252695…f76ca, blockNumber 0x1827641 = 25327169.
    address: '0xaFDf8DeA96a0F37Aae4869f813901bf73a3eAB83',
    token: 'USDC',
    decimals: 6,
    label: 'USDC (autoUSD)',
    deployBlock: 25327169,
  },
  {
    key: 'USDe',
    // ERC4626MarketYieldStrategy over sUSDe.
    //   block — broadcast/MigrateStableStakerMainnet.s.sol/1/run-1781054353654.json,
    //           tx 0x71ce385c…9780c, blockNumber 0x181cc6d = 25283693.
    address: '0xaC2e5936Eca286eC364d4D5Bcca33145fBe57f95',
    token: 'USDe',
    decimals: 18,
    label: 'USDe (sUSDe)',
    deployBlock: 25283693,
  },
  {
    key: 'DOLA',
    // ERC4626YieldStrategy over sDOLA.
    //   block — broadcast/CutoverStableStakerV2Mainnet.s.sol/1/run-1790200204638.json,
    //           tx 0x5f9c752e…a2db3, blockNumber 0x18d622a = 26042922.
    address: '0x981c7BE1460c7C8Cb40B8EB5908B29510Ae0B7EE',
    token: 'DOLA',
    decimals: 18,
    label: 'DOLA (sDOLA)',
    deployBlock: 26042922,
  },
];

// SSM Parameter Store SecureString holding the human's own RPC URL (it embeds
// an API key: never log, throw or store it). Created by hand at deploy time.
export const DEFAULT_RPC_URL_PARAM = '/phoenix/phusd-yield/rpc-url';

// Public fallbacks, used after the SSM URL (or alone if it cannot be read).
// Order matters: tenderly is the only public RPC that answered a large
// historical getLogs; drpc's free plan caps getLogs at 100 blocks;
// publicnode refuses archive getLogs.
export const FALLBACK_RPC_URLS = [
  'https://mainnet.gateway.tenderly.co',
  'https://eth.drpc.org',
  'https://ethereum-rpc.publicnode.com',
];

export const SCAN = {
  initialChunk: 50_000,
  // Deliberately lower than lambda-history's 500 floor: drpc's free plan caps
  // getLogs at 100 blocks, so a 100-block floor lets the drpc fallback still
  // make progress when it is the only RPC answering.
  minChunk: 100,
  // Larger than lambda-history's 50k ceiling: SurplusSkimmed is sparse (~170
  // events in 1.3M blocks), so the private RPC / tenderly can take big ranges.
  maxChunk: 200_000,
  // Stop starting new work once fewer than this many ms remain.
  reserveMs: 30_000,
};
