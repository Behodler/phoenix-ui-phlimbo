import { useMemo } from 'react';
import { useAccount, useReadContracts } from 'wagmi';
import { erc20Abi, parseAbi, zeroAddress, type Address } from 'viem';
import { phlimboV3Abi, stableStakerV2Abi } from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { usePolling } from '../contexts/PollingContext';
import { STABLE_POOLS, type StablePoolConfig } from '../data/stableStakerPools';
import { BUY_ORDER_KEYS, MIN_TICK, type BuyOrder } from '../lib/buyOrders';
import { earningBuyOrdersAbi } from '../lib/earningBuyOrdersAbi';
import type { RewardStream } from '../lib/earnings';
import { liveAddress } from '../lib/liveAddress';
import { poolPrice, toNum } from '../lib/uniV2Math';
import { usePhusdPool } from './usePhusdPool';

const REFRESH_MS = 12_000;
const strategyAbi = parseAbi(['function slippageToleranceBps() view returns (uint256)']);

export interface BuyOrderMarket {
  config: StablePoolConfig;
  /** The coin's EarningBuyOrders contract. */
  orders: Address;
  token: Address;
  strategy: Address | undefined;
}

/** The coins whose buy-order contract is live on this network. Empty hides the whole feature. */
export function useBuyOrderMarkets(): BuyOrderMarket[] {
  const { addresses } = useContractAddresses();
  return useMemo(() => {
    if (!addresses || !liveAddress(addresses.StableStakerV2)) return [];
    return STABLE_POOLS.flatMap((config) => {
      const orders = liveAddress(addresses[BUY_ORDER_KEYS[config.id]]);
      const token = liveAddress(addresses[config.addressKey]);
      const strategy = config.marketStrategyKey && liveAddress(addresses[config.marketStrategyKey]);
      return orders && token ? [{ config, orders, token, strategy }] : [];
    });
  }, [addresses]);
}

/** Live state of one coin's contract. Every figure is undefined until it is known. */
export interface BuyOrderCoin extends BuyOrderMarket {
  /** Unspent stablecoin by limit, in whole coins. */
  depth: ReadonlyMap<number, number> | undefined;
  totalPrincipal: bigint | undefined;
  totalCap: bigint | undefined;
  minOrder: bigint | undefined;
  keeperFeeBps: number | undefined;
  conversionCostBps: number | undefined;
  paused: boolean | undefined;
  closed: boolean | undefined;
  /** The coin's Stable Staker pool, which pays the Antimatter. */
  staker: RewardStream | undefined;
  /** Stable Staker refuses withdrawals while its vault is below par. */
  withdrawDisabled: boolean | undefined;
  /** Share of a deposit the pool's strategy keeps back (USDe), 0 for the others. */
  haircutBps: number | undefined;
  balance: bigint | undefined;
}

export interface BuyOrders {
  coins: BuyOrderCoin[];
  connected: boolean;
  price: number | undefined;
  farm: RewardStream | undefined;
  stakerPaused: boolean | undefined;
  claimEnabled: boolean | undefined;
  /** Undefined while loading, or when the orders of any coin could not be read. */
  mine: BuyOrder[] | undefined;
  refetch: () => void;
}

const COIN_READS = 11;
const WALLET_READS = 2;

/** Everything the buy-orders panel shows, in one multicall per refresh. */
export function useBuyOrders(): BuyOrders {
  const { address: wallet } = useAccount();
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();
  const markets = useBuyOrderMarkets();
  const pool = usePhusdPool();
  const staker = liveAddress(addresses?.StableStakerV2);
  const farm = liveAddress(addresses?.PhlimboV3);
  const refetchInterval = isPollingEnabled ? REFRESH_MS : false;

  const shared = useReadContracts({
    contracts: [
      { address: staker, abi: stableStakerV2Abi, functionName: 'paused' },
      { address: staker, abi: stableStakerV2Abi, functionName: 'claimEnabled' },
      { address: farm, abi: phlimboV3Abi, functionName: 'rewardPerSecond' },
      { address: farm, abi: phlimboV3Abi, functionName: 'PRECISION' },
      { address: farm, abi: phlimboV3Abi, functionName: 'totalStaked' },
    ],
    query: { enabled: markets.length > 0, refetchInterval },
  });

  const perCoin = useReadContracts({
    contracts: markets.flatMap(({ orders, token, strategy }) => {
      const book = { address: orders, abi: earningBuyOrdersAbi } as const;
      return [
        { ...book, functionName: 'depth' },
        { ...book, functionName: 'totalPrincipal' },
        { ...book, functionName: 'totalCap' },
        { ...book, functionName: 'MIN_ORDER' },
        { ...book, functionName: 'keeperFeeBps' },
        { ...book, functionName: 'conversionCostBps' },
        { ...book, functionName: 'paused' },
        { ...book, functionName: 'closed' },
        { address: staker, abi: stableStakerV2Abi, functionName: 'poolInfo', args: [token] },
        { address: staker, abi: stableStakerV2Abi, functionName: 'withdrawDisabled', args: [token] },
        // Only a pool that converts its deposits has this. The others are 0 below.
        { address: strategy ?? zeroAddress, abi: strategyAbi, functionName: 'slippageToleranceBps' },
      ] as const;
    }),
    query: { enabled: markets.length > 0, refetchInterval },
  });

  const owned = useReadContracts({
    contracts: markets.flatMap(({ orders, token }) => [
      { address: token, abi: erc20Abi, functionName: 'balanceOf', args: [wallet ?? zeroAddress] },
      { address: orders, abi: earningBuyOrdersAbi, functionName: 'ordersOf', args: [wallet ?? zeroAddress] },
    ] as const),
    query: { enabled: markets.length > 0 && !!wallet, refetchInterval },
  });

  const coins = markets.map((market, i): BuyOrderCoin => {
    const { decimals } = market.config;
    const at = <T,>(n: number) => perCoin.data?.[i * COIN_READS + n]?.result as T | undefined;
    const num = (n: number) => {
      const v = at<bigint>(n);
      return v === undefined ? undefined : Number(v);
    };
    const depth = at<readonly bigint[]>(0);
    const info = at<readonly bigint[]>(8);
    return {
      ...market,
      depth: depth && new Map(depth.map((v, k) => [MIN_TICK + k, toNum(v, decimals)])),
      totalPrincipal: at(1),
      totalCap: at(2),
      minOrder: at(3),
      keeperFeeBps: num(4),
      conversionCostBps: num(5),
      paused: at(6),
      closed: at(7),
      staker: info && { perSecond: toNum(info[0], 18), totalStaked: toNum(info[3], decimals) },
      withdrawDisabled: at(9),
      haircutBps: market.strategy ? num(10) : 0,
      balance: wallet ? (owned.data?.[i * WALLET_READS]?.result as bigint | undefined) : undefined,
    };
  });

  const lists = markets.map(({ config }, i) =>
    (owned.data?.[i * WALLET_READS + 1]?.result as
      | readonly { tick: number; generation: number; stableLeft: bigint; phUSD: bigint; antimatter: bigint }[]
      | undefined)
      ?.map(({ phUSD, ...o }): BuyOrder => ({ ...o, phUsd: phUSD, coin: config.id })),
  );
  const mine = wallet && lists.every((l) => l !== undefined) ? lists.flat().sort((a, b) => b.tick - a.tick) : undefined;

  const [stakerPaused, claimEnabled, rate, precision, farmStaked] = shared.data ?? [];
  const farmStream =
    rate?.result !== undefined && precision?.result && farmStaked?.result !== undefined
      ? { perSecond: Number(rate.result) / Number(precision.result) / 1e6, totalStaked: toNum(farmStaked.result, 18) }
      : undefined;

  return {
    coins,
    connected: !!wallet,
    price: poolPrice(pool) || undefined,
    farm: farmStream,
    stakerPaused: stakerPaused?.result,
    claimEnabled: claimEnabled?.result,
    mine,
    refetch: () => {
      void shared.refetch();
      void perCoin.refetch();
      void owned.refetch();
    },
  };
}
