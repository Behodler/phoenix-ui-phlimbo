import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useAccount, useCapabilities, useChainId, useConfig, usePublicClient, useReadContract } from 'wagmi';
import { getAccount, sendCalls, sendTransaction, waitForCallsStatus } from 'wagmi/actions';
import { keepPreviousData } from '@tanstack/react-query';
import { WaitForCallsStatusTimeoutError, erc20Abi, type Address, type Hash, type PublicClient, type TransactionReceipt } from 'viem';
import { phlimboV3Abi, uniswapHelperAbi } from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { useToast } from '../components/ui/ToastProvider';
import { useWalletBalances } from '../contexts/WalletBalancesContext';
import { usePolling } from '../contexts/PollingContext';
import { usePhusdPool } from './usePhusdPool';
import { deadlineFromNow } from './useUniMarket';
import { decodeContractError } from '../lib/decodeContractError';
import { liveAddress } from '../lib/liveAddress';
import { fmtUnits, minOut, swapQuote, type SwapQuote } from '../lib/uniV2Math';
import { MAX_PRICE_IMPACT, explorerTxUrl } from '../data/uniMarketConfig';
import {
  BUY_SLIPPAGE_PCT,
  bundleSupport,
  encodeStep,
  isBundleRefusal,
  planSteps,
  receivedIn,
  type BundleSupport,
  type BuyAndStakeContext,
  type BuyAndStakeKind,
  type BuyAndStakePlan,
  type EncodedCall,
  type StepKey,
} from '../lib/buyAndStake';
import { log } from '../utils/logger';

const REFRESH_MS = 12_000;
const QUOTE_DEBOUNCE_MS = 300;
const TX_TIMEOUT_MS = 10 * 60_000;
/** The dry run is a safety extra: give up on it rather than hold the user up. */
const DRY_RUN_TIMEOUT_MS = 8_000;

/**
 * The run in progress. Kept outside React so that leaving the Stake tab and
 * coming back neither loses the progress list nor allows a second run on top.
 */
interface RunState {
  kind: BuyAndStakeKind | null;
  mode: 'bundle' | 'steps';
  steps: StepKey[];
  stepIdx: number;
  /** Raised once a wallet has refused to bundle, so the UI falls back to steps. */
  bundleRefused: boolean;
}
const IDLE = { kind: null, mode: 'steps', steps: [], stepIdx: 0 } as const;
export const useBuyAndStakeRun = create<RunState>(() => ({ ...IDLE, steps: [], bundleRefused: false }));

/** A stop we explain to the user: nothing went wrong on chain. */
class RunStopped extends Error {}

const usd = (raw: bigint) => fmtUnits(raw, 6, 2);
const ph = (raw: bigint) => fmtUnits(raw, 18, 2);

export interface BuyAndStake {
  /** False while a contract this needs is missing on the network. */
  available: boolean;
  connected: boolean;
  usdcBalance: bigint | undefined;
  /** Live quote for `usdcIn`. */
  quote: SwapQuote;
  /** Too much price impact: the purchase is refused outright. */
  impactTooHigh: boolean;
  bundle: BundleSupport;
  /** What this wallet would be walked through, for display before starting. */
  previewSteps: StepKey[];
  busy: boolean;
  run: (opts: { bundle: boolean }) => Promise<void>;
}

export interface BuyAndStakeInput {
  kind: BuyAndStakeKind;
  /** USDC to spend (6 dp): the typed amount, or the claimable reward. */
  usdcIn: bigint;
  minimumStake: bigint;
  onDone: () => void;
}

export function useBuyAndStake({ kind, usdcIn, minimumStake, onDone }: BuyAndStakeInput): BuyAndStake {
  const config = useConfig();
  const { address: wallet, connector } = useAccount();
  const chainId = useChainId();
  const publicClient = usePublicClient() as PublicClient | undefined;
  const { addresses } = useContractAddresses();
  const { addToast } = useToast();
  const { refreshWalletBalances } = useWalletBalances();
  const { isPollingEnabled } = usePolling();
  const pool = usePhusdPool();
  const active = useBuyAndStakeRun((s) => s.kind);
  const bundleRefused = useBuyAndStakeRun((s) => s.bundleRefused);

  const usdc = liveAddress(addresses?.USDC);
  const phUsd = liveAddress(addresses?.PhUSD);
  const helper = liveAddress(addresses?.UniswapHelper);
  const farm = liveAddress(addresses?.PhlimboV3);
  const pair = liveAddress(addresses?.PhusdSusdsPair);
  const available = !!usdc && !!phUsd && !!helper && !!farm && !!pair;
  const refetchInterval = isPollingEnabled ? REFRESH_MS : false;

  // A wallet that refused to bundle may be swapped for one that will.
  useEffect(() => useBuyAndStakeRun.setState({ bundleRefused: false }), [wallet, connector, chainId]);

  // ---- Reads --------------------------------------------------------------
  const ownerReads = available && !!wallet;
  const { data: usdcBalance, refetch: refetchBalance } = useReadContract({
    address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: wallet ? [wallet] : undefined,
    query: { enabled: ownerReads, refetchInterval },
  });
  const { data: usdcAllowance, refetch: refetchUsdcAllowance } = useReadContract({
    address: usdc, abi: erc20Abi, functionName: 'allowance', args: wallet && helper ? [wallet, helper] : undefined,
    query: { enabled: ownerReads },
  });
  const { data: phUsdAllowance, refetch: refetchPhUsdAllowance } = useReadContract({
    address: phUsd, abi: erc20Abi, functionName: 'allowance', args: wallet && farm ? [wallet, farm] : undefined,
    query: { enabled: ownerReads },
  });
  // Wallets without EIP-5792 answer with an error, which simply means "no bundling".
  const { data: capabilities } = useCapabilities({
    account: wallet, chainId, query: { enabled: !!wallet, retry: false, staleTime: 60_000 },
  });

  const quoteIn = useDebounced(usdcIn);
  const quoteRead = useReadContract({
    address: helper, abi: uniswapHelperAbi, functionName: 'quoteToPhUSD', args: usdc ? [usdc, quoteIn] : undefined,
    query: {
      enabled: available && quoteIn > 0n,
      refetchInterval,
      // A reward grows between reads. Keeping the last quote (for slightly less USDC, so a
      // slightly lower minimum, tightened again before signing) stops the panel flickering.
      placeholderData: kind === 'reinvest' ? keepPreviousData : undefined,
    },
  });
  const settled = kind === 'reinvest' ? usdcIn > 0n : quoteIn === usdcIn;
  const quote = swapQuote({
    tok: 'USDC', dir: 'buy', inWei: usdcIn,
    quoteOut: settled ? quoteRead.data : undefined,
    quoteLoading: !settled || quoteRead.isLoading,
    quoteError: settled && quoteRead.isError,
    slip: BUY_SLIPPAGE_PCT, pool, inBal: usdcBalance, allowance: usdcAllowance, ethUsd: 0,
  });

  const bundle: BundleSupport = bundleRefused ? 'none' : bundleSupport(capabilities);
  const previewSteps = planSteps({
    kind, usdcIn, minPhUsd: quote.minOutWei, usdcAllowance: usdcAllowance ?? 0n, phUsdAllowance: phUsdAllowance ?? 0n,
  });

  // ---- Run ----------------------------------------------------------------
  const run = async ({ bundle: asBundle }: { bundle: boolean }) => {
    if (useBuyAndStakeRun.getState().kind !== null) return;
    if (!usdc || !phUsd || !helper || !farm || !wallet || !publicClient || !quote.valid) return;
    if (quote.impact > MAX_PRICE_IMPACT) return;

    // Everything below works from these frozen values, never from later renders.
    const ctx: BuyAndStakeContext = { wallet, usdc, phUsd, helper, farm };
    const shownMin = quote.minOutWei;
    let boughtPhUsd = false;
    useBuyAndStakeRun.setState({ kind, mode: asBundle ? 'bundle' : 'steps', steps: previewSteps, stepIdx: 0 });

    /** The wallet or network can change between two prompts: never carry on with the wrong one. */
    const assertSameWallet = () => {
      const now = getAccount(config);
      if (now.address?.toLowerCase() !== wallet.toLowerCase() || now.chainId !== chainId) {
        throw new RunStopped('Your wallet account or network changed, so the remaining steps were stopped.');
      }
    };

    try {
      assertSameWallet();
      const plan = await freshPlan(publicClient, ctx, { kind, usdcIn, shownMin, minimumStake });
      const steps = planSteps(plan);
      const calls = steps.map((s) => encodeStep(s, ctx, plan));
      useBuyAndStakeRun.setState({ steps });
      await dryRun(publicClient, wallet, calls);
      assertSameWallet();

      let staked = plan.minPhUsd;
      let hash: Hash | undefined;
      if (asBundle) {
        addToast({ type: 'info', title: 'Confirm in Wallet', description: 'Your wallet will show every step in one confirmation.', duration: 30000 });
        // forceAtomic: all of it happens, or none of it does.
        const { id } = await sendCalls(config, {
          account: wallet, chainId, forceAtomic: true, calls: calls.map(({ to, data }) => ({ to, data, value: 0n })),
        });
        addToast({ type: 'info', title: 'Transaction Submitted', description: 'Waiting for blockchain confirmation...', duration: 30000 });
        const result = await waitForCallsStatus(config, { id, timeout: TX_TIMEOUT_MS });
        // The wallet's word is not enough (see WALLET_UNTRUSTED_METHODS in wagmiConfig):
        // check the transaction itself through the app's own RPC.
        hash = result.receipts?.at(-1)?.transactionHash;
        if (result.status !== 'success') throw new RunStopped('The bundle did not go through. Nothing was bought or staked.');
        if (!hash) throw new RunStopped('Your wallet gave no transaction to check. Look at its activity before trying again.');
        await waitForReceipt(publicClient, hash);
      } else {
        for (const [i, step] of steps.entries()) {
          useBuyAndStakeRun.setState({ stepIdx: i });
          assertSameWallet();
          // The user may take a while to confirm, so the swap's deadline starts when it is asked for.
          const call = encodeStep(step, ctx, step === 'swap' ? { ...plan, deadline: deadlineFromNow() } : plan, staked);
          addToast({ type: 'info', title: 'Confirm in Wallet', description: `Step ${i + 1} of ${steps.length}. Please confirm it in your wallet.`, duration: 30000 });
          hash = await sendTransaction(config, { account: wallet, chainId, to: call.to, data: call.data });
          const receipt = await waitForReceipt(publicClient, hash);
          if (step === 'claim' && receivedIn(receipt, usdc, wallet) < plan.usdcIn) {
            throw new RunStopped('The claim paid less USDC than expected, so nothing was bought with it.');
          }
          if (step === 'swap') {
            boughtPhUsd = true;
            // One step at a time the real output is known, so all of it can be staked,
            // unless an existing approval only covers the minimum.
            const received = receivedIn(receipt, phUsd, wallet);
            if (steps.includes('approve-phusd') || plan.phUsdAllowance >= received) staked = received > staked ? received : staked;
          }
        }
      }

      addToast({
        type: 'success',
        title: kind === 'reinvest' ? 'Reinvested' : 'Staked',
        description: `${usd(plan.usdcIn)} USDC bought phUSD, and ${ph(staked)} phUSD was added to your stake.`,
        duration: 30000,
        ...viewTx(chainId, hash),
      });
    } catch (error) {
      log.error('Buy and stake failed:', error);
      const kept = boughtPhUsd ? ' The phUSD you bought is in your wallet. You can stake it by choosing phUSD in the Stake form.' : '';
      if (error instanceof WaitForCallsStatusTimeoutError || (error as Error)?.name === 'WaitForTransactionReceiptTimeoutError') {
        addToast({ type: 'warning', title: 'Still Waiting', description: 'This is taking longer than usual. Check your wallet before trying again, because it may still go through.', duration: 30000 });
      } else if (asBundle && isBundleRefusal(error)) {
        useBuyAndStakeRun.setState({ bundleRefused: true });
        addToast({ type: 'info', title: 'One Step at a Time', description: 'Your wallet did not combine the steps. Nothing was sent. Press the button again to confirm them one by one.', duration: 16000 });
      } else if (error instanceof RunStopped) {
        addToast({ type: 'warning', title: 'Stopped', description: error.message + kept, duration: 16000 });
      } else {
        const decoded = decodeContractError(error);
        addToast(
          decoded.userRejected
            ? { type: 'error', title: 'Transaction Cancelled', description: `You cancelled the transaction.${kept}`, duration: kept ? 16000 : 8000 }
            : { type: 'error', title: kind === 'reinvest' ? 'Reinvest Failed' : 'Stake Failed', description: decoded.message + kept, duration: 16000 },
        );
      }
    } finally {
      useBuyAndStakeRun.setState({ ...IDLE, steps: [] });
      void refetchBalance();
      void refetchUsdcAllowance();
      void refetchPhUsdAllowance();
      void quoteRead.refetch();
      refreshWalletBalances();
      onDone();
    }
  };

  return {
    available,
    connected: !!wallet,
    usdcBalance,
    quote,
    impactTooHigh: quote.impact > MAX_PRICE_IMPACT,
    bundle,
    previewSteps,
    busy: active !== null,
    run,
  };
}

/** Re-read everything the calls depend on. Any change against the user stops the run before a prompt. */
async function freshPlan(
  client: PublicClient,
  { wallet, usdc, phUsd, helper, farm }: BuyAndStakeContext,
  { kind, usdcIn, shownMin, minimumStake }: { kind: BuyAndStakeKind; usdcIn: bigint; shownMin: bigint; minimumStake: bigint },
): Promise<BuyAndStakePlan> {
  const allowance = (token: Address, spender: Address) =>
    client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [wallet, spender] });
  const balanceOf = (owner: Address) =>
    client.readContract({ address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
  const [paused, funds, farmUsdc, usdcAllowance, phUsdAllowance, out] = await Promise.all([
    client.readContract({ address: farm, abi: phlimboV3Abi, functionName: 'paused' }),
    kind === 'reinvest'
      ? client.readContract({ address: farm, abi: phlimboV3Abi, functionName: 'pendingStable', args: [wallet] })
      : balanceOf(wallet),
    balanceOf(farm),
    allowance(usdc, helper),
    allowance(phUsd, farm),
    client.readContract({ address: helper, abi: uniswapHelperAbi, functionName: 'quoteToPhUSD', args: [usdc, usdcIn] }),
  ]);
  if (paused) throw new RunStopped('The farm is paused right now. Nothing was sent.');
  // For Reinvest this also guarantees that only the reward is spent, never other USDC in the wallet.
  if (funds < usdcIn) {
    throw new RunStopped(
      kind === 'reinvest' ? 'Your claimable USDC changed. Check the new amount and try again.' : 'You no longer have enough USDC.',
    );
  }
  // PhlimboV3 records a reward it cannot pay instead of reverting. The swap would then
  // spend the wallet's own USDC, so make sure the farm can pay before starting.
  if (kind === 'reinvest' && farmUsdc < usdcIn) throw new RunStopped('The farm cannot pay this reward right now. Nothing was sent.');
  if (out < shownMin) throw new RunStopped('The phUSD price moved. Check the new figures and try again.');
  // Never sign less than the user was shown, and tighten it if the price improved.
  const freshMin = minOut(out, BUY_SLIPPAGE_PCT);
  const minPhUsd = freshMin > shownMin ? freshMin : shownMin;
  if (minPhUsd < minimumStake) throw new RunStopped('That amount is below the smallest stake the farm accepts.');
  return { kind, usdcIn, minPhUsd, deadline: deadlineFromNow(), usdcAllowance, phUsdAllowance };
}

/**
 * Run the whole sequence as an `eth_simulateV1` before anything is signed, so a
 * step that would revert is caught while the user still holds their USDC. Not
 * every RPC offers the method: when it is missing the run carries on, still
 * protected by the on-chain minimum and deadline.
 */
async function dryRun(client: PublicClient, account: Address, calls: EncodedCall[]): Promise<void> {
  let results: readonly { status: string; error?: Error }[];
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Dry run timed out')), DRY_RUN_TIMEOUT_MS));
    const [block] = await Promise.race([
      client.simulateBlocks({ blocks: [{ calls: calls.map((c) => ({ account, to: c.to, data: c.data })) }] }),
      timeout,
    ]);
    results = block.calls;
  } catch (error) {
    log.warn('Buy and stake dry run unavailable:', error);
    return;
  }
  const failed = results.find((r) => r.status === 'failure');
  if (failed) {
    log.warn('Buy and stake dry run failed:', failed.error);
    throw new RunStopped('A test run shows this would fail right now, so nothing was sent. Try again in a minute, or try a smaller amount.');
  }
}

/** Mined and successful, or it throws. A cancelled or replaced transaction counts as a failure. */
async function waitForReceipt(client: PublicClient, hash: Hash): Promise<TransactionReceipt> {
  let replaced = false;
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: TX_TIMEOUT_MS,
    onReplaced: ({ reason }) => {
      replaced = reason !== 'repriced';
    },
  });
  if (replaced) throw new RunStopped('The transaction was cancelled or replaced in your wallet.');
  if (receipt.status !== 'success') throw new RunStopped('The transaction reverted, so that step did not happen.');
  return receipt;
}

function viewTx(chainId: number, hash: Hash | undefined) {
  const url = explorerTxUrl(chainId, hash);
  return url ? { action: { label: 'View Transaction', onClick: () => window.open(url, '_blank') } } : {};
}

function useDebounced(value: bigint): bigint {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [value]);
  return v;
}
