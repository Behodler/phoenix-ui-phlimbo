import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import StepLockPanel from './StepLockPanel';
import type { StepLockState } from '../../../hooks/useStepLock';
import type { KindCounts } from '../../../data/stepLockData';

// The panel's data seams: useStepLock (gate + lockable minter), and the whale
// hook + useNextDiscountNft for step ETAs. Both are covered by their own tests.
const sl = vi.hoisted(() => ({ value: null as unknown as StepLockState }));
const lock = vi.hoisted(() => vi.fn());
const withdraw = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/useStepLock', () => ({ useStepLock: () => sl.value }));
vi.mock('../../../hooks/useDiscountBatchMinter', () => ({
  useDiscountBatchMinter: () => ({ quote: undefined, config: undefined, payment: undefined, fund: undefined, fundReadAtMs: 0 }),
}));
const next = vi.hoisted(() => ({
  value: { visible: true, fillPct: 50, secondsLeft: 18_000, paused: false, stepIntervalSecs: 36_000 } as {
    visible: boolean;
    fillPct: number;
    secondsLeft: number | null;
    paused: boolean;
    stepIntervalSecs: number | null;
  },
}));
vi.mock('../../../hooks/useNextDiscountNft', () => ({ useNextDiscountNft: () => next.value }));

const USDC = 10n ** 6n;
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const OTHER = '0x7a3e000000000000000000000000000000091cf0';
const ZERO: KindCounts = { EYE: 0, SCX: 0, FLX: 0 };

function state(over: Partial<StepLockState> = {}): StepLockState {
  return {
    status: 'unlocked',
    gate: '0xA4aE77554847958aC0854f06601267c9F9C75dfD',
    wallet: WALLET,
    holder: undefined,
    reserved: 0,
    stepsArrived: 3,
    maxReserved: 10,
    cooldownHours: 1,
    cooldownSecsLeft: 0,
    relockAllowedAt: 0,
    enabled: true,
    paused: false,
    kinds: [
      { id: 'EYE', dispatcherIndex: 1, priceRaw: 10_960_000n, priceDecimals: 6, balance: 4 },
      { id: 'SCX', dispatcherIndex: 2, priceRaw: 10_720_000n, priceDecimals: 6, balance: 3 },
      { id: 'FLX', dispatcherIndex: 3, priceRaw: 10_040_000n, priceDecimals: 6, balance: 2 },
    ],
    held: ZERO,
    owed: ZERO,
    phase: 'idle',
    lock,
    withdraw,
    ...over,
  };
}

const click = (el: HTMLElement) => fireEvent.click(el);
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const pick = (name: string, n: number) => {
  for (let i = 0; i < n; i++) click(btn(`One more ${name}`));
};

beforeEach(() => {
  vi.clearAllMocks();
  sl.value = state();
  next.value = { visible: true, fillPct: 50, secondsLeft: 18_000, paused: false, stepIntervalSecs: 36_000 };
});

describe('StepLockPanel — no mock controls', () => {
  it('has no scenario tabs, no collect toggle, no next-step button and no Mock pill', () => {
    render(<StepLockPanel />);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/Mock/)).toBeNull();
    expect(screen.getByText('● Step lock')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lock the discount batch for yourself' })).toBeInTheDocument();
  });
});

describe('StepLockPanel — unlocked', () => {
  it('shows live balances, prices and steps arrived; starts with nothing selected', () => {
    render(<StepLockPanel />);
    expect(screen.getByTestId('steps-arrived')).toHaveTextContent('3');
    expect(screen.getByText('You hold 4')).toBeInTheDocument();
    expect(screen.getByText('$10.96')).toBeInTheDocument();
    expect(screen.getByText('$10.04')).toBeInTheDocument();
    expect(btn('Choose protocol NFTs')).toBeDisabled();
  });

  it('locks the selection through the hook, and the burn copy names the cheapest kind (helper ids[0])', async () => {
    render(<StepLockPanel />);
    pick('EYE Ignition', 2);
    pick('Smouldering Scarcity', 1);
    expect(screen.getByTestId('step-lock-burn-kind')).toHaveTextContent(
      'Burns 1 × Smouldering Scarcity on lock (the cheapest you picked).'
    );
    pick('Flax Wild Fire', 1);
    expect(screen.getByTestId('step-lock-burn-kind')).toHaveTextContent('Burns 1 × Flax Wild Fire on lock');
    await act(async () => {
      click(btn('Lock up to 4 steps'));
    });
    expect(lock).toHaveBeenCalledWith({ EYE: 2, SCX: 1, FLX: 1 });
  });

  it('equal prices: the burn copy follows the EYE → SCX → FLX tie-break', () => {
    sl.value = state({
      kinds: state().kinds.map((k) => ({ ...k, priceRaw: 10n * USDC })),
    });
    render(<StepLockPanel />);
    pick('Flax Wild Fire', 2);
    pick('Smouldering Scarcity', 1);
    expect(screen.getByTestId('step-lock-burn-kind')).toHaveTextContent('Burns 1 × Smouldering Scarcity on lock');
  });

  it('tile ETAs come from the live countdown and stream interval', () => {
    render(<StepLockPanel />);
    pick('EYE Ignition', 4);
    const tiles = within(screen.getByTestId('step-lock-tiles')).getAllByRole('listitem');
    expect(tiles.map((t) => t.getAttribute('data-kind'))).toEqual(['arrived', 'arrived', 'arrived', 'pending', 'lapses']);
    expect(tiles[3]).toHaveTextContent('≈5h'); // the next step: the countdown
    expect(tiles[4]).toHaveTextContent('≈15h'); // + one 10h interval
  });

  it('unknown stream: ETAs read "—"', () => {
    next.value = { visible: true, fillPct: 0, secondsLeft: null, paused: true, stepIntervalSecs: null };
    render(<StepLockPanel />);
    pick('EYE Ignition', 4);
    expect(screen.getByTestId('step-tile-4')).toHaveTextContent('—');
  });

  it('enforces the steps-arrived minimum and the live cap', () => {
    sl.value = state({ maxReserved: 5 });
    render(<StepLockPanel />);
    pick('EYE Ignition', 2);
    expect(btn('Lock up to 2 steps')).toBeDisabled();
    expect(screen.getByTestId('step-lock-total-hint')).toHaveTextContent('Lock at least 3: 3 steps have already arrived.');
    pick('Smouldering Scarcity', 3);
    expect(btn('Lock up to 5 steps')).toBeEnabled();
    expect(btn('One more Flax Wild Fire')).toBeDisabled();
  });

  it('disconnected: lock disabled with a connect prompt', () => {
    sl.value = state({ wallet: undefined });
    render(<StepLockPanel />);
    expect(btn('Connect wallet to lock')).toBeDisabled();
  });
});

describe('StepLockPanel — cooldown', () => {
  it('shows the countdown from relockAllowedAt and the live cooldown hours; lock disabled', () => {
    sl.value = state({ status: 'cooldown', cooldownSecsLeft: 42 * 60 + 5, cooldownHours: 2 });
    render(<StepLockPanel />);
    expect(screen.getByTestId('step-lock-cooldown')).toHaveTextContent('Locking reopens in 0h 42m');
    expect(screen.getByTestId('step-lock-cooldown')).toHaveTextContent('nobody can start a new one for 2 hours');
    pick('EYE Ignition', 3);
    expect(btn('Lock up to 3 steps')).toBeDisabled();
  });
});

describe('StepLockPanel — your lock', () => {
  beforeEach(() => {
    sl.value = state({ status: 'mine', holder: WALLET, reserved: 5, held: { EYE: 1, SCX: 2, FLX: 1 } });
  });

  it('mine view: no Mint/claim button, side box points to the whale button, live escrow', () => {
    render(<StepLockPanel />);
    expect(screen.getByText("You've locked 5 steps · 3 arrived")).toBeInTheDocument();
    expect(
      screen.getByText(
        'Mint now to take 3 free LSPs: 3 protocol NFTs burned in all (the first one included) and the other 2 come back to you. Or wait for step 5 to take all 5.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Held for you: 1 EYE Ignition, 2 Smouldering Scarcity, 1 Flax Wild Fire')).toBeInTheDocument();
    expect(
      screen.getByText('Mint with the Whale mint button above. Only you can use it while your lock holds.')
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /mint|claim/i })).toHaveLength(0);
    expect(screen.getByText(/If step 6 arrives \(≈1d 1h\) before you mint/)).toHaveTextContent(
      'all 4 protocol NFTs held for you are burned.'
    );
  });

  it('Lock more steps → extend mode; the extension goes through the same lock call', async () => {
    render(<StepLockPanel />);
    click(btn('Lock more steps'));
    expect(screen.getByText('Adding NFTs burns nothing extra.')).toBeInTheDocument();
    expect(screen.queryByTestId('step-lock-burn-kind')).toBeNull();
    expect(screen.getByTestId('step-lock-sum')).toHaveTextContent('6 (+1)');
    await act(async () => {
      click(btn('Lock up to 6 steps'));
    });
    expect(lock).toHaveBeenCalledWith({ EYE: 1, SCX: 0, FLX: 0 });
  });

  it('Lock more steps is disabled at the cap', () => {
    sl.value = state({ status: 'mine', holder: WALLET, reserved: 10 });
    render(<StepLockPanel />);
    expect(btn('Lock more steps')).toBeDisabled();
  });
});

describe('StepLockPanel — other, lapsed, unavailable', () => {
  it('other: names the holder and the lapse step', () => {
    sl.value = state({ status: 'other', holder: OTHER, reserved: 5 });
    render(<StepLockPanel />);
    expect(screen.getByTestId('step-lock-other')).toHaveTextContent('0x7a3e…1cf0 has locked the next 5 steps');
    expect(screen.queryByTestId('step-lock-form')).toBeNull();
  });

  it('lapsed: open form, lock disabled, quiet footer with the real holder', () => {
    sl.value = state({ status: 'lapsed', holder: OTHER, reserved: 3, stepsArrived: 4 });
    render(<StepLockPanel />);
    expect(btn('Reopens after next mint')).toBeDisabled();
    expect(screen.getByTestId('step-lock-lapsed-footer')).toHaveTextContent(
      "The previous lock by 0x7a3e…1cf0 lapsed: step 4 arrived before it was used. If that's your wallet, the 2 protocol NFTs it held are burned when the batch is next minted."
    );
  });

  it('unavailable: a short note and no form', () => {
    sl.value = state({ status: 'unavailable', enabled: false });
    render(<StepLockPanel />);
    expect(screen.getByTestId('step-lock-unavailable')).toHaveTextContent('Locking is not available right now.');
    expect(screen.queryByTestId('step-lock-form')).toBeNull();
  });
});

describe('StepLockPanel — owed refunds', () => {
  it('shows the owed strip from owed(wallet, id) and withdraws', () => {
    sl.value = state({ status: 'cooldown', cooldownSecsLeft: 600, owed: { EYE: 0, SCX: 2, FLX: 1 } });
    render(<StepLockPanel />);
    const owed = screen.getByTestId('step-lock-owed');
    expect(owed).toHaveTextContent('You have 3 protocol NFTs to collect');
    expect(owed).toHaveTextContent('Returned when you minted before your lock ran out: 2 Smouldering Scarcity, 1 Flax Wild Fire.');
    click(btn('Withdraw 3'));
    expect(withdraw).toHaveBeenCalledTimes(1);
  });

  it('no owed strip when nothing is owed', () => {
    render(<StepLockPanel />);
    expect(screen.queryByTestId('step-lock-owed')).toBeNull();
  });
});
