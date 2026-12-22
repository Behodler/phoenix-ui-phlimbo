import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import EarningsCalculator from './EarningsCalculator';

const YEAR = 31_536_000;
const inputs = {
  price: 0.87, pool: { usd: 29_500, phUsd: 29_500 / 0.87 },
  farm: { perSecond: 1000 / YEAR, totalStaked: 9000 }, staker: { perSecond: 1200 / YEAR, totalStaked: 9000 },
};
const hook = vi.hoisted(() => ({ useEarningsInputs: vi.fn() }));
vi.mock('../../../hooks/useEarningsInputs', () => hook);

beforeEach(() => {
  hook.useEarningsInputs.mockReset().mockReturnValue(inputs);
});
const open = () => fireEvent.click(screen.getByRole('button', { name: /What could I earn/ }));

describe('EarningsCalculator', () => {
  it('reads nothing until it is opened', () => {
    render(<EarningsCalculator />);
    expect(hook.useEarningsInputs).not.toHaveBeenCalled();
    open();
    expect(hook.useEarningsInputs).toHaveBeenCalled();
  });
  it('shows no figures while a rate or the price is unknown', () => {
    hook.useEarningsInputs.mockReturnValue(undefined);
    render(<EarningsCalculator />);
    open();
    expect(screen.getByText(/Waiting for live rates/)).toBeTruthy();
    expect(screen.queryByText(/overall/)).toBeNull();
  });
  it('starts at the live price and can return to it', () => {
    render(<EarningsCalculator />);
    open();
    const slider = screen.getByRole('slider') as HTMLInputElement;
    expect(slider.value).toBe('0.87');
    fireEvent.change(slider, { target: { value: '0.5' } });
    expect(screen.getByText(/Annihilating would lose money at this price/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Price now/ }));
    expect(slider.value).toBe('0.87');
  });
});
