/**
 * Pure building blocks for "Stake from USDC" and "Reinvest" on the phUSD farm.
 *
 * Both run the same tail: buy phUSD with USDC through UniswapHelper, then stake
 * it in PhlimboV3. Reinvest claims the farm's USDC first. `useBuyAndStake`
 * sends the calls, either as one atomic wallet bundle or one at a time.
 *
 * Two rules keep the user's money bounded:
 * - every approval is for the exact amount the next call spends, never unlimited;
 * - a bundle stakes only the swap's guaranteed minimum, because the real output
 *   is unknown when the bundle is signed. Anything above it stays in the wallet.
 */
import {
  encodeFunctionData,
  erc20Abi,
  isAddressEqual,
  parseEventLogs,
  type Address,
  type Hex,
  type Log,
  type TransactionReceipt,
} from 'viem';
import { phlimboV3Abi, uniswapHelperAbi } from '@behodler/phase2-wagmi-hooks';

/** Slippage allowed on the USDC → phUSD swap, percent. Same as the Market tab default. */
export const BUY_SLIPPAGE_PCT = 0.5;
/** Above this price impact the user must tick a box before the button unlocks. */
export const IMPACT_CONFIRM_ABOVE = 0.05;
/** Reinvesting is suggested only when gas is at most this share of the reward. */
export const REINVEST_MAX_GAS_SHARE = 0.05;
/**
 * Gas for claim + approve + swap (Sky PSM, sUSDS deposit, Uniswap V2) + approve +
 * stake. A deliberately round, slightly high figure: it only drives the "is it
 * worth it" hint, never a transaction's gas limit.
 */
export const REINVEST_GAS_UNITS = 1_000_000n;

export type BuyAndStakeKind = 'stake' | 'reinvest';
export type StepKey = 'claim' | 'approve-usdc' | 'swap' | 'approve-phusd' | 'stake';

export const STEP_LABELS: Record<StepKey, string> = {
  claim: 'Claim your rewards',
  'approve-usdc': 'Approve USDC',
  swap: 'Buy phUSD on Uniswap',
  'approve-phusd': 'Approve phUSD',
  stake: 'Stake phUSD',
};

export interface BuyAndStakeContext {
  wallet: Address;
  usdc: Address;
  phUsd: Address;
  helper: Address;
  farm: Address;
}

export interface BuyAndStakePlan {
  kind: BuyAndStakeKind;
  /** USDC to spend (6 dp). */
  usdcIn: bigint;
  /** Least phUSD the swap may return (18 dp); also what a bundle stakes. */
  minPhUsd: bigint;
  /** Unix seconds after which the swap reverts. */
  deadline: bigint;
  usdcAllowance: bigint;
  phUsdAllowance: bigint;
}

/** The ordered steps for a plan. An approval already large enough is left out. */
export function planSteps(
  p: Pick<BuyAndStakePlan, 'kind' | 'usdcIn' | 'minPhUsd' | 'usdcAllowance' | 'phUsdAllowance'>,
): StepKey[] {
  const steps: StepKey[] = [];
  if (p.kind === 'reinvest') steps.push('claim');
  if (p.usdcAllowance < p.usdcIn) steps.push('approve-usdc');
  steps.push('swap');
  if (p.phUsdAllowance < p.minPhUsd) steps.push('approve-phusd');
  steps.push('stake');
  return steps;
}

export interface EncodedCall {
  to: Address;
  data: Hex;
}

/** `stakeAmount` is the minimum in a bundle, and the amount really received one step at a time. */
export function encodeStep(
  step: StepKey,
  ctx: BuyAndStakeContext,
  plan: BuyAndStakePlan,
  stakeAmount: bigint = plan.minPhUsd,
): EncodedCall {
  switch (step) {
    case 'claim':
      return { to: ctx.farm, data: encodeFunctionData({ abi: phlimboV3Abi, functionName: 'claim', args: [ctx.wallet] }) };
    case 'approve-usdc':
      return { to: ctx.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [ctx.helper, plan.usdcIn] }) };
    case 'swap':
      return {
        to: ctx.helper,
        data: encodeFunctionData({
          abi: uniswapHelperAbi,
          functionName: 'swapToPhUSD',
          args: [ctx.usdc, plan.usdcIn, plan.minPhUsd, ctx.wallet, plan.deadline],
        }),
      };
    case 'approve-phusd':
      return { to: ctx.phUsd, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [ctx.farm, stakeAmount] }) };
    case 'stake':
      return { to: ctx.farm, data: encodeFunctionData({ abi: phlimboV3Abi, functionName: 'stake', args: [stakeAmount, ctx.wallet] }) };
  }
}

/** Total of `token` transferred to `wallet` in a mined transaction. */
export function receivedIn(receipt: Pick<TransactionReceipt, 'logs'>, token: Address, wallet: Address): bigint {
  return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs as Log[] })
    .filter((l) => isAddressEqual(l.address, token) && isAddressEqual(l.args.to, wallet))
    .reduce((sum, l) => sum + l.args.value, 0n);
}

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

export type ReinvestVerdict = 'worth-it' | 'wait' | 'unknown';

export interface ReinvestAdvice {
  verdict: ReinvestVerdict;
  /** Gas as a fraction of the reward, or null when either is unknown. */
  gasShare: number | null;
  /** Reward (USD) at which gas falls to `REINVEST_MAX_GAS_SHARE`. */
  waitForUsd: number | null;
}

/** An unknown gas cost yields no verdict: never call a reinvest worthwhile on a missing figure. */
export function reinvestAdvice(rewardUsd: number, gasUsd: number | null): ReinvestAdvice {
  if (gasUsd === null || !(gasUsd >= 0) || !(rewardUsd > 0)) return { verdict: 'unknown', gasShare: null, waitForUsd: null };
  const gasShare = gasUsd / rewardUsd;
  return {
    verdict: gasShare <= REINVEST_MAX_GAS_SHARE ? 'worth-it' : 'wait',
    gasShare,
    waitForUsd: gasUsd / REINVEST_MAX_GAS_SHARE,
  };
}
