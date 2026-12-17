import { erc20Abi } from 'viem';
import { useReadContract, useReadContracts } from 'wagmi';
import { usdcToWbtcAccumulatorAbi } from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { usePolling } from '../contexts/PollingContext';
import { liveAddress } from '../lib/liveAddress';
import { uniswapV3QuoterV2Abi } from '../lib/uniswapV3QuoterV2Abi';

/** Same 12 s heartbeat as the other admin read-only panels, gated on real-time updates. */
const WBTC_ACCUMULATOR_REFRESH_INTERVAL_MS = 12_000;

/**
 * Mirrors phStaging2 `script/UniboostMultiPool.s.sol` DEFAULT_TOLERANCE_BPS (50 bp):
 * the Bitcoin Buildup row's minWbtcOut = quote * (10000 - 50) / 10000.
 * If the script default changes, change this with it.
 */
export const WBTC_BUY_TOLERANCE_BPS = 50n;

/**
 * Mirrors phStaging2 `script/UniboostMultiPool.s.sol` DEFAULT_BTC_MIN_USDC (10 USDC, 6 dp).
 * An accumulator balance below this is SKIPPED by `uniboost:multipool:*` (dust guard).
 * If the human changes the script default (UNIBOOST_POOL_BTC_MIN_USDC), change this with it.
 */
export const WBTC_BUY_MIN_USDC = 10_000_000n;

/** `quote * (10000 - bps) / 10000`, floored — the floor the script sends. */
export const applyBpsFloor = (quote: bigint, bps: bigint = WBTC_BUY_TOLERANCE_BPS): bigint =>
  (quote * (10_000n - bps)) / 10_000n;

export interface WbtcAccumulatorPreview {
  /** False when the UsdcToWbtcAccumulator book entry (or USDC/WBTC) is zero or absent. */
  active: boolean;
  /** False when the UniswapV3QuoterV2 book entry is zero or absent — the quote is unavailable. */
  quoterLive: boolean;
  isLoading: boolean;
  isError: boolean;
  /** USDC (6 dp) waiting on the accumulator for the next buy. */
  usdcBalance?: bigint;
  /** WBTC (8 dp) already accumulated — the swap recipient is the accumulator itself. */
  wbtcAccumulated?: bigint;
  /** The accumulator's Uniswap V3 fee tier. */
  poolFee?: number;
  /** QuoterV2 quote of the whole USDC balance -> WBTC (8 dp). Undefined while not quotable. */
  quotedWbtc?: bigint;
  /** quotedWbtc floored at the script's 50 bp tolerance. */
  minWbtcOut?: bigint;
  /** True when the quote read failed (e.g. no V3 pool for the fee tier). */
  quoteError: boolean;
  /** True when 0 < usdcBalance < WBTC_BUY_MIN_USDC: the script will skip the row. */
  belowThreshold: boolean;
  refetch: () => void;
}

/**
 * Read-only preview of the Bitcoin Buildup buy row of the phStaging2
 * `uniboost:multipool:*` batch: the accumulator's USDC and WBTC balances and its
 * `poolFee` in one multicall, then one QuoterV2 `quoteExactInputSingle` eth_call
 * for the whole USDC balance. Nothing here writes.
 */
export function useWbtcAccumulatorPreview(): WbtcAccumulatorPreview {
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();

  const accumulator = liveAddress(addresses?.UsdcToWbtcAccumulator);
  const quoter = liveAddress(addresses?.UniswapV3QuoterV2);
  const usdc = liveAddress(addresses?.USDC);
  const wbtc = liveAddress(addresses?.WBTC);

  const active = !!accumulator && !!usdc && !!wbtc;
  const quoterLive = !!quoter;
  const refetchInterval = isPollingEnabled ? WBTC_ACCUMULATOR_REFRESH_INTERVAL_MS : false;

  const { data, isLoading, isError, refetch } = useReadContracts({
    contracts: [
      { address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: accumulator ? [accumulator] : undefined },
      { address: wbtc, abi: erc20Abi, functionName: 'balanceOf', args: accumulator ? [accumulator] : undefined },
      { address: accumulator, abi: usdcToWbtcAccumulatorAbi, functionName: 'poolFee' },
    ],
    allowFailure: false,
    query: { enabled: active, refetchInterval },
  });

  const [usdcBalance, wbtcAccumulated, poolFee] = (data ?? []) as readonly [
    bigint | undefined,
    bigint | undefined,
    number | undefined,
  ];

  const quoteEnabled =
    active && quoterLive && typeof usdcBalance === 'bigint' && usdcBalance > 0n && typeof poolFee === 'number';

  const quoteRead = useReadContract({
    address: quoter,
    abi: uniswapV3QuoterV2Abi,
    functionName: 'quoteExactInputSingle',
    args:
      quoteEnabled && usdc && wbtc && typeof usdcBalance === 'bigint' && typeof poolFee === 'number'
        ? [{ tokenIn: usdc, tokenOut: wbtc, amountIn: usdcBalance, fee: poolFee, sqrtPriceLimitX96: 0n }]
        : undefined,
    query: { enabled: quoteEnabled, refetchInterval },
  });

  const quotedWbtc = quoteEnabled && quoteRead.data ? (quoteRead.data as readonly bigint[])[0] : undefined;
  const minWbtcOut = quotedWbtc !== undefined ? applyBpsFloor(quotedWbtc) : undefined;
  const belowThreshold =
    typeof usdcBalance === 'bigint' && usdcBalance > 0n && usdcBalance < WBTC_BUY_MIN_USDC;

  return {
    active,
    quoterLive,
    isLoading,
    isError,
    usdcBalance,
    wbtcAccumulated,
    poolFee,
    quotedWbtc,
    minWbtcOut,
    quoteError: quoteEnabled && quoteRead.isError,
    belowThreshold,
    refetch: () => {
      void refetch();
      if (quoteEnabled) void quoteRead.refetch();
    },
  };
}
