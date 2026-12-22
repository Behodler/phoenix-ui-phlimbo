import { useEffect } from 'react';
import { create } from 'zustand';
import { useAccount, useCapabilities, useChainId, useConfig, usePublicClient } from 'wagmi';
import { sendTransaction } from 'wagmi/actions';
import { erc20Abi, type Address, type Hash, type PublicClient } from 'viem';
import { phlimboV3Abi, stableStakerV2Abi } from '@behodler/phase2-wagmi-hooks';
import { useToast } from '../components/ui/ToastProvider';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { useWalletBalances } from '../contexts/WalletBalancesContext';
import {
  cancelCall,
  collectAndStakeCalls,
  collectCall,
  placeCalls,
  tickPrice,
  type BuyOrder,
  type LabelledCall,
} from '../lib/buyOrders';
import { decodeContractError } from '../lib/decodeContractError';
import { earningBuyOrdersAbi } from '../lib/earningBuyOrdersAbi';
import { liveAddress } from '../lib/liveAddress';
import { fmtUnits } from '../lib/uniV2Math';
import {
  RunStopped,
  assertWallet,
  bundleSupport,
  dryRun,
  isBundleRefusal,
  isWaitTimeout,
  sendBundle,
  viewTx,
  waitForReceipt,
  type BundleSupport,
} from '../lib/walletCalls';
import { log } from '../utils/logger';
import type { BuyOrderMarket } from './useBuyOrders';

/**
 * The action in progress, kept outside React so that leaving the panel and coming
 * back neither loses it nor allows a second one on top. `id` says which button it
 * belongs to.
 */
interface RunState {
  id: string | null;
  label: string;
  bundleRefused: boolean;
}
export const useBuyOrderRun = create<RunState>(() => ({ id: null, label: '', bundleRefused: false }));

export const PLACE_ID = 'place';
export const orderId = (o: Pick<BuyOrder, 'coin' | 'tick' | 'generation'>, action: 'collect' | 'stake' | 'cancel') =>
  `${action}:${o.coin}:${o.tick}:${o.generation}`;

interface Action {
  id: string;
  /** Re-reads the chain and builds the calls. Throws `RunStopped` when something changed against the user. */
  prepare: (client: PublicClient, wallet: Address) => Promise<{ calls: LabelledCall[]; done: { title: string; description: string } }>;
  onDone?: () => void;
}

export interface BuyOrderActions {
  bundle: BundleSupport;
  /** True when the order went through. */
  place: (market: BuyOrderMarket, tick: number, amount: bigint) => Promise<boolean>;
  collect: (market: BuyOrderMarket, order: BuyOrder) => Promise<boolean>;
  collectAndStake: (market: BuyOrderMarket, order: BuyOrder) => Promise<boolean>;
  cancel: (market: BuyOrderMarket, order: BuyOrder) => Promise<boolean>;
}

export function useBuyOrderActions(refetch: () => void): BuyOrderActions {
  const config = useConfig();
  const { address: wallet, connector } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient() as PublicClient | undefined;
  const { addresses } = useContractAddresses();
  const { addToast } = useToast();
  const { refreshWalletBalances } = useWalletBalances();
  const bundleRefused = useBuyOrderRun((s) => s.bundleRefused);
  const staker = liveAddress(addresses?.StableStakerV2);
  const farm = liveAddress(addresses?.PhlimboV3);
  const phUsd = liveAddress(addresses?.PhUSD);

  // A wallet that refused to bundle may be swapped for one that will.
  useEffect(() => useBuyOrderRun.setState({ bundleRefused: false }), [wallet, connector, chainId]);

  // Wallets without EIP-5792 answer with an error, which simply means "no bundling".
  const { data: capabilities } = useCapabilities({
    account: wallet, chainId, query: { enabled: !!wallet, retry: false, staleTime: 60_000 },
  });
  const bundle: BundleSupport = bundleRefused ? 'none' : bundleSupport(capabilities);

  const run = async ({ id, prepare }: Action): Promise<boolean> => {
    if (!wallet || !publicClient || useBuyOrderRun.getState().id !== null) return false;
    useBuyOrderRun.setState({ id, label: 'Checking…' });
    // A smart-account upgrade is never forced on anyone: only a wallet that already bundles gets one confirmation.
    let asBundle = bundle === 'supported';
    let sent = 0;
    try {
      assertWallet(config, wallet, chainId);
      const { calls, done } = await prepare(publicClient, wallet);
      await dryRun(publicClient, wallet, calls);
      assertWallet(config, wallet, chainId);
      asBundle &&= calls.length > 1;

      let hash: Hash | undefined;
      if (asBundle) {
        useBuyOrderRun.setState({ label: 'Confirm in your wallet…' });
        hash = await sendBundle(config, publicClient, {
          wallet, chainId, calls,
          onSubmitted: () => useBuyOrderRun.setState({ label: 'Waiting for the transaction…' }),
          failed: 'The bundle did not go through. Nothing changed.',
        });
      } else {
        for (const [i, { label, to, data }] of calls.entries()) {
          useBuyOrderRun.setState({ label: calls.length > 1 ? `${label} (${i + 1} of ${calls.length})` : 'Confirm in your wallet…' });
          assertWallet(config, wallet, chainId);
          hash = await sendTransaction(config, { account: wallet, chainId, to, data });
          if (calls.length === 1) useBuyOrderRun.setState({ label: 'Waiting for the transaction…' });
          await waitForReceipt(publicClient, hash);
          sent = i + 1;
        }
      }
      addToast({ type: 'success', ...done, duration: 16000, ...viewTx(chainId, hash) });
      return true;
    } catch (error) {
      log.error('Buy order action failed:', error);
      const kept = id.startsWith('stake:') && sent > 0 ? ' Your phUSD was collected and is in your wallet. You can stake it on the Stake tab.' : '';
      if (isWaitTimeout(error)) {
        addToast({ type: 'warning', title: 'Still Waiting', description: 'This is taking longer than usual. Check your wallet before trying again, because it may still go through.', duration: 30000 });
      } else if (asBundle && isBundleRefusal(error)) {
        useBuyOrderRun.setState({ bundleRefused: true });
        addToast({ type: 'info', title: 'One Step at a Time', description: 'Your wallet did not combine the steps. Nothing was sent. Press the button again to confirm them one by one.', duration: 16000 });
      } else if (error instanceof RunStopped) {
        addToast({ type: 'warning', title: 'Stopped', description: error.message + kept, duration: 16000 });
      } else {
        const decoded = decodeContractError(error);
        addToast(
          decoded.userRejected
            ? { type: 'error', title: 'Transaction Cancelled', description: `You cancelled the transaction.${kept}`, duration: kept ? 16000 : 8000 }
            : { type: 'error', title: 'Transaction Failed', description: decoded.message + kept, duration: 16000 },
        );
      }
      return false;
    } finally {
      useBuyOrderRun.setState({ id: null, label: '' });
      refreshWalletBalances();
      refetch();
    }
  };

  const place: BuyOrderActions['place'] = (market, tick, amount) =>
    run({
      id: PLACE_ID,
      prepare: async (client, owner) => {
        const { config: coin, orders, token } = market;
        const read = { address: orders, abi: earningBuyOrdersAbi } as const;
        const [paused, closed, booked, cap, stakerPaused, balance, allowance] = await Promise.all([
          client.readContract({ ...read, functionName: 'paused' }),
          client.readContract({ ...read, functionName: 'closed' }),
          client.readContract({ ...read, functionName: 'totalPrincipal' }),
          client.readContract({ ...read, functionName: 'totalCap' }),
          stakerIsPaused(client, staker),
          client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] }),
          client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, orders] }),
        ]);
        if (paused || closed || stakerPaused) throw new RunStopped(`${coin.symbol} orders are paused right now. Nothing was sent.`);
        if (balance < amount) throw new RunStopped(`You no longer have enough ${coin.symbol}.`);
        if (booked + amount > cap) throw new RunStopped(`There is no longer room for this order. Try a smaller amount.`);
        return {
          calls: placeCalls({ coin: token, symbol: coin.symbol, orders, tick, amount, allowance }),
          done: {
            title: 'Order Placed',
            description: `${fmtUnits(amount, coin.decimals, 2)} ${coin.symbol} is waiting to buy phUSD at $${tickPrice(tick).toFixed(2)} or less, and earns Antimatter until then.`,
          },
        };
      },
    });

  const collect: BuyOrderActions['collect'] = (market, order) =>
    run({
      id: orderId(order, 'collect'),
      prepare: async () => ({
        calls: [collectCall(market.orders, order)],
        done: { title: 'Collected', description: 'What your order bought and earned is in your wallet.' },
      }),
    });

  const collectAndStake: BuyOrderActions['collectAndStake'] = (market, order) =>
    run({
      id: orderId(order, 'stake'),
      prepare: async (client, owner) => {
        if (!farm || !phUsd) throw new RunStopped('The phUSD farm is not available on this network.');
        const [list, farmPaused, minimum, allowance] = await Promise.all([
          client.readContract({ address: market.orders, abi: earningBuyOrdersAbi, functionName: 'ordersOf', args: [owner] }),
          client.readContract({ address: farm, abi: phlimboV3Abi, functionName: 'paused' }),
          client.readContract({ address: farm, abi: phlimboV3Abi, functionName: 'MINIMUM_STAKE' }),
          client.readContract({ address: phUsd, abi: erc20Abi, functionName: 'allowance', args: [owner, farm] }),
        ]);
        const amount = list.find((o) => o.tick === order.tick && o.generation === order.generation)?.phUSD ?? 0n;
        if (farmPaused) throw new RunStopped('The phUSD farm is paused right now. You can still collect to your wallet.');
        if (amount < minimum) throw new RunStopped('That is less phUSD than the farm accepts. You can still collect it to your wallet.');
        return {
          calls: collectAndStakeCalls({ orders: market.orders, order: { ...order, phUsd: amount }, phUsd, farm, wallet: owner, allowance }),
          done: { title: 'Collected and Staked', description: `${fmtUnits(amount, 18, 2)} phUSD was added to your stake in the farm. Any Antimatter is in your wallet.` },
        };
      },
    });

  const cancel: BuyOrderActions['cancel'] = (market, order) =>
    run({
      id: orderId(order, 'cancel'),
      prepare: async (client) => {
        const [closed, stakerPaused, blocked] = await Promise.all([
          client.readContract({ address: market.orders, abi: earningBuyOrdersAbi, functionName: 'closed' }),
          stakerIsPaused(client, staker),
          staker
            ? client.readContract({ address: staker, abi: stableStakerV2Abi, functionName: 'withdrawDisabled', args: [market.token] })
            : false,
        ]);
        // Once a contract is closed its coins no longer sit in the Stable Staker.
        if (!closed && (stakerPaused || blocked)) {
          throw new RunStopped('The Stable Staker is not allowing withdrawals right now. Your order is unchanged. Try again later.');
        }
        return {
          calls: [cancelCall(market.orders, order)],
          done: { title: 'Order Cancelled', description: `Your ${market.config.symbol} is back in your wallet, with anything the order bought or earned.` },
        };
      },
    });

  return { bundle, place, collect, collectAndStake, cancel };
}

const stakerIsPaused = async (client: PublicClient, staker: Address | undefined): Promise<boolean> =>
  staker ? client.readContract({ address: staker, abi: stableStakerV2Abi, functionName: 'paused' }) : false;
