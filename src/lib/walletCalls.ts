/**
 * Sending a list of contract calls, either as one atomic wallet bundle
 * (EIP-5792) or one at a time. Shared by "Stake from USDC", "Reinvest" and the
 * buy orders, so the safety rules live in one place: dry run first, never carry
 * on with another wallet or network, and only believe a receipt that the app's
 * own RPC confirms.
 */
import type { Config } from 'wagmi';
import { getAccount, sendCalls, waitForCallsStatus } from 'wagmi/actions';
import {
  WaitForCallsStatusTimeoutError,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem';
import { explorerTxUrl } from '../data/uniMarketConfig';
import { log } from '../utils/logger';

const TX_TIMEOUT_MS = 10 * 60_000;
/** The dry run is a safety extra: give up on it rather than hold the user up. */
const DRY_RUN_TIMEOUT_MS = 8_000;

export interface EncodedCall {
  to: Address;
  data: Hex;
}

/** A stop we explain to the user: nothing went wrong on chain. */
export class RunStopped extends Error {}

/** What the wallet says about bundling calls (EIP-5792 `atomic` capability). */
export type BundleSupport =
  /** Already a smart account: bundles straight away. */
  | 'supported'
  /** The wallet will first ask to upgrade this account to a smart account (EIP-7702). */
  | 'ready'
  | 'none';

export function bundleSupport(capabilities: unknown): BundleSupport {
  const status = (capabilities as { atomic?: { status?: unknown } } | undefined)?.atomic?.status;
  return status === 'supported' || status === 'ready' ? status : 'none';
}

/**
 * EIP-5792 codes for "this wallet won't bundle that": unsupported capability,
 * upgrade refused, atomicity unsupported. Plus the generic "no such method".
 */
const BUNDLE_REFUSED_CODES = new Set([5700, 5750, 5760, 4200, -32601]);

export function isBundleRefusal(error: unknown): boolean {
  for (let e = error as { code?: unknown; cause?: unknown } | undefined, i = 0; e && i < 8; e = e.cause as typeof e, i++) {
    if (typeof e.code === 'number' && BUNDLE_REFUSED_CODES.has(e.code)) return true;
  }
  return false;
}

/** The wallet or network can change between two prompts: never carry on with the wrong one. */
export function assertWallet(config: Config, wallet: Address, chainId: number): void {
  const now = getAccount(config);
  if (now.address?.toLowerCase() !== wallet.toLowerCase() || now.chainId !== chainId) {
    throw new RunStopped('Your wallet account or network changed, so the remaining steps were stopped.');
  }
}

/** Send every call in one confirmation and wait until the app's own RPC has seen it succeed. */
export async function sendBundle(
  config: Config,
  client: PublicClient,
  { wallet, chainId, calls, onSubmitted, failed }: {
    wallet: Address; chainId: number; calls: EncodedCall[]; onSubmitted: () => void;
    /** Shown when the wallet reports that the bundle failed. */
    failed: string;
  },
): Promise<Hash> {
  // forceAtomic: all of it happens, or none of it does.
  const { id } = await sendCalls(config, {
    account: wallet, chainId, forceAtomic: true, calls: calls.map(({ to, data }) => ({ to, data, value: 0n })),
  });
  onSubmitted();
  const result = await waitForCallsStatus(config, { id, timeout: TX_TIMEOUT_MS });
  // The wallet's word is not enough (see WALLET_UNTRUSTED_METHODS in wagmiConfig):
  // check the transaction itself through the app's own RPC.
  const hash = result.receipts?.at(-1)?.transactionHash;
  if (result.status !== 'success') throw new RunStopped(failed);
  if (!hash) throw new RunStopped('Your wallet gave no transaction to check. Look at its activity before trying again.');
  await waitForReceipt(client, hash);
  return hash;
}

/** Neither success nor failure: the transaction may still go through. */
export const isWaitTimeout = (error: unknown): boolean =>
  error instanceof WaitForCallsStatusTimeoutError || (error as Error)?.name === 'WaitForTransactionReceiptTimeoutError';

/**
 * Run the whole sequence as an `eth_simulateV1` before anything is signed, so a
 * step that would revert is caught while the user still holds their tokens. Not
 * every RPC offers the method: when it is missing the run carries on, still
 * protected by the checks in the contracts themselves.
 */
export async function dryRun(client: PublicClient, account: Address, calls: EncodedCall[]): Promise<void> {
  let results: readonly { status: string; error?: Error }[];
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Dry run timed out')), DRY_RUN_TIMEOUT_MS));
    const [block] = await Promise.race([
      client.simulateBlocks({ blocks: [{ calls: calls.map((c) => ({ account, to: c.to, data: c.data })) }] }),
      timeout,
    ]);
    results = block.calls;
  } catch (error) {
    log.warn('Dry run unavailable:', error);
    return;
  }
  const failed = results.find((r) => r.status === 'failure');
  if (failed) {
    log.warn('Dry run failed:', failed.error);
    throw new RunStopped('A test run shows this would fail right now, so nothing was sent. Try again in a minute, or try a smaller amount.');
  }
}

/** Mined and successful, or it throws. A cancelled or replaced transaction counts as a failure. */
export async function waitForReceipt(client: PublicClient, hash: Hash): Promise<TransactionReceipt> {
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

export function viewTx(chainId: number, hash: Hash | undefined) {
  const url = explorerTxUrl(chainId, hash);
  return url ? { action: { label: 'View Transaction', onClick: () => window.open(url, '_blank') } } : {};
}
