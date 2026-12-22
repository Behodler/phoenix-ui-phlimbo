import { describe, it, expect } from 'vitest';
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, erc20Abi, type Address, type Log } from 'viem';
import { phlimboV3Abi, uniswapHelperAbi } from '@behodler/phase2-wagmi-hooks';
import { encodeStep, planSteps, receivedIn, reinvestAdvice, type BuyAndStakePlan } from './buyAndStake';
import { bundleSupport, isBundleRefusal } from './walletCalls';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const ctx = { wallet: addr(1), usdc: addr(2), phUsd: addr(3), helper: addr(4), farm: addr(5) };
const plan: BuyAndStakePlan = {
  kind: 'stake', usdcIn: 100_000_000n, minPhUsd: 110n * 10n ** 18n, deadline: 1_800_000_000n, usdcAllowance: 0n, phUsdAllowance: 0n,
};

describe('planSteps', () => {
  it('claims first only when reinvesting', () => {
    expect(planSteps(plan)).toEqual(['approve-usdc', 'swap', 'approve-phusd', 'stake']);
    expect(planSteps({ ...plan, kind: 'reinvest' })[0]).toBe('claim');
  });
  it('leaves out an approval that already covers the amount, but not one that falls short', () => {
    expect(planSteps({ ...plan, usdcAllowance: plan.usdcIn, phUsdAllowance: plan.minPhUsd })).toEqual(['swap', 'stake']);
    expect(planSteps({ ...plan, usdcAllowance: plan.usdcIn - 1n })).toContain('approve-usdc');
  });
});

describe('encodeStep', () => {
  it('approves exact amounts to the right spender, never unlimited', () => {
    const usdc = encodeStep('approve-usdc', ctx, plan);
    expect(usdc.to).toBe(ctx.usdc);
    expect(decodeFunctionData({ abi: erc20Abi, data: usdc.data }).args).toEqual([ctx.helper, plan.usdcIn]);
    const ph = encodeStep('approve-phusd', ctx, plan);
    expect(ph.to).toBe(ctx.phUsd);
    expect(decodeFunctionData({ abi: erc20Abi, data: ph.data }).args).toEqual([ctx.farm, plan.minPhUsd]);
  });
  it('swaps to the user with the minimum and the deadline', () => {
    const { to, data } = encodeStep('swap', ctx, plan);
    expect(to).toBe(ctx.helper);
    expect(decodeFunctionData({ abi: uniswapHelperAbi, data })).toEqual({
      functionName: 'swapToPhUSD', args: [ctx.usdc, plan.usdcIn, plan.minPhUsd, ctx.wallet, plan.deadline],
    });
  });
  it('stakes the minimum by default and the received amount when given', () => {
    const args = (d: `0x${string}`) => decodeFunctionData({ abi: phlimboV3Abi, data: d }).args;
    expect(args(encodeStep('stake', ctx, plan).data)).toEqual([plan.minPhUsd, ctx.wallet]);
    expect(args(encodeStep('stake', ctx, plan, 7n).data)).toEqual([7n, ctx.wallet]);
    expect(args(encodeStep('claim', ctx, plan).data)).toEqual([ctx.wallet]);
  });
});

describe('receivedIn', () => {
  const transfer = (token: Address, to: Address, value: bigint) =>
    ({
      address: token, data: encodeAbiParameters([{ type: 'uint256' }], [value]),
      topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from: addr(9), to } }),
    }) as unknown as Log;
  it('sums only transfers of that token to that wallet', () => {
    const logs = [transfer(ctx.phUsd, ctx.wallet, 5n), transfer(ctx.phUsd, addr(8), 100n), transfer(ctx.usdc, ctx.wallet, 100n), transfer(ctx.phUsd, ctx.wallet, 2n)];
    expect(receivedIn({ logs } as never, ctx.phUsd, ctx.wallet)).toBe(7n);
  });
});

describe('bundle support', () => {
  it('reads the atomic capability and treats anything else as none', () => {
    expect(bundleSupport({ atomic: { status: 'supported' } })).toBe('supported');
    expect(bundleSupport({ atomic: { status: 'ready' } })).toBe('ready');
    for (const c of [undefined, {}, { atomic: { status: 'unsupported' } }, { atomicBatch: { supported: true } }]) {
      expect(bundleSupport(c)).toBe('none');
    }
  });
  it('recognises a refusal through wrapped errors, but not a user cancel', () => {
    expect(isBundleRefusal({ cause: { cause: { code: 5750 } } })).toBe(true);
    expect(isBundleRefusal({ code: -32601 })).toBe(true);
    expect(isBundleRefusal({ code: 4001 })).toBe(false);
    expect(isBundleRefusal(undefined)).toBe(false);
  });
});

describe('reinvestAdvice', () => {
  it('advises on the gas share, with 5% as the line', () => {
    expect(reinvestAdvice(20, 1).verdict).toBe('worth-it');
    expect(reinvestAdvice(19, 1)).toMatchObject({ verdict: 'wait', waitForUsd: 20 });
  });
  it('gives no verdict when gas is unknown or there is nothing to reinvest', () => {
    expect(reinvestAdvice(20, null).verdict).toBe('unknown');
    expect(reinvestAdvice(0, 1).verdict).toBe('unknown');
    expect(reinvestAdvice(20, NaN).verdict).toBe('unknown');
  });
});
