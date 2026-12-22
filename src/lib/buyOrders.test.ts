import { describe, it, expect } from 'vitest';
import { decodeFunctionData, erc20Abi, maxUint256, type Address } from 'viem';
import { phlimboV3Abi } from '@behodler/phase2-wagmi-hooks';
import { earningBuyOrdersAbi } from './earningBuyOrdersAbi';
import {
  cancelCall, collectAndStakeCalls, creditedAmount, dropTo, farmYieldAt, ladderRows, orderStatus, placeCalls,
  suggestedTick, triggerPrice, type BuyOrder,
} from './buyOrders';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const ONE = 10n ** 18n;
const order: BuyOrder = { coin: 'usdc', tick: 85, generation: 2, stableLeft: 0n, phUsd: 100n * ONE, antimatter: ONE };

describe('prices', () => {
  it('starts buying a little under the limit, because the limit includes the fees', () => {
    expect(triggerPrice(85, 50, 0)).toBeCloseTo(0.8432, 4);
    expect(triggerPrice(85, 50, 5)).toBeLessThan(triggerPrice(85, 50, 0));
    expect(dropTo(0.888, 0.8436)).toBeCloseTo(0.05, 3);
    expect(dropTo(0.8, 0.85)).toBeLessThan(0);
  });
  it('raises the farm yield as the price falls, and has none without stakers', () => {
    const farm = { perSecond: 1912 / 31_536_000, totalStaked: 19_144 };
    expect(farmYieldAt(farm, 0.5)).toBeCloseTo(0.1997, 3);
    expect(farmYieldAt(farm, 0.85)).toBeCloseTo(0.1175, 3);
    expect(farmYieldAt({ ...farm, totalStaked: 0 }, 0.85)).toBeUndefined();
  });
  it('keeps the suggested limit inside the range the contract accepts', () => {
    expect([suggestedTick(0.888), suggestedTick(1.2), suggestedTick(0.3), suggestedTick(0.02)]).toEqual([85, 99, 27, 1]);
  });
  it('counts a deposit haircut', () => expect(creditedAmount(1000, 30)).toBeCloseTo(997));
});

describe('orderStatus', () => {
  it('treats a crumb the contract will never spend as filled', () => {
    expect(orderStatus({ stableLeft: 999_999n, phUsd: ONE }, 6)).toBe('Filled');
    expect(orderStatus({ stableLeft: 5_000_000n, phUsd: ONE }, 6)).toBe('Partly filled');
    expect(orderStatus({ stableLeft: 5_000_000n, phUsd: 0n }, 6)).toBe('Waiting');
  });
});

describe('ladderRows', () => {
  it('covers the prices near the market, and further out only those in use', () => {
    const rows = ladderRows({ price: 0.888, tick: 85, total: new Map([[3, 500], [85, 300], [52, 0], [97, 40]]), mine: new Map([[85, 100]]) });
    expect(rows.map((r) => r.tick)).toEqual([97, 90, 89, 88, 87, 86, 85, 84, 83, 82, 81, 80, 79, 78, 77, 76, 3]);
    expect(rows.at(-1)).toEqual({ tick: 3, mine: 0, others: 500 });
    expect(rows.find((r) => r.tick === 85)).toEqual({ tick: 85, mine: 100, others: 200 });
  });
});

describe('calls', () => {
  const place = { coin: addr(1), symbol: 'USDC', orders: addr(2), tick: 85, amount: 1_000_000_000n, allowance: 0n };
  it('approves exactly what is spent, only when needed', () => {
    const [approval, order] = placeCalls(place);
    expect(approval.to).toBe(addr(1));
    expect(decodeFunctionData({ abi: erc20Abi, data: approval.data }).args).toEqual([addr(2), place.amount]);
    expect(order.to).toBe(addr(2));
    expect(decodeFunctionData({ abi: earningBuyOrdersAbi, data: order.data })).toEqual({ functionName: 'place', args: [85, place.amount] });
    expect(placeCalls({ ...place, allowance: place.amount })).toHaveLength(1);
  });
  it('stakes the phUSD it collects for the same wallet', () => {
    const calls = collectAndStakeCalls({ orders: addr(2), order, phUsd: addr(3), farm: addr(4), wallet: addr(5), allowance: 0n });
    expect(calls.map((c) => c.to)).toEqual([addr(2), addr(3), addr(4)]);
    expect(decodeFunctionData({ abi: earningBuyOrdersAbi, data: calls[0].data }).args).toEqual([85, 2]);
    expect(decodeFunctionData({ abi: erc20Abi, data: calls[1].data }).args).toEqual([addr(4), order.phUsd]);
    expect(decodeFunctionData({ abi: phlimboV3Abi, data: calls[2].data })).toEqual({ functionName: 'stake', args: [order.phUsd, addr(5)] });
  });
  it('cancels everything that is left', () => {
    expect(decodeFunctionData({ abi: earningBuyOrdersAbi, data: cancelCall(addr(2), order).data }).args).toEqual([85, 2, maxUint256]);
  });
});
