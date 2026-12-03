import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import StepLockPanelMock from './StepLockPanelMock';
import { STEP_LOCK_MOCK_TOAST } from '../../../data/stepLockMockData';
import { eta } from './stepLockMath';

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock('../../ui/ToastProvider', () => ({
  useToast: () => ({ addToast }),
}));

const click = (el: HTMLElement) => fireEvent.click(el);
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const scenario = (label: string) => click(screen.getByRole('tab', { name: label }));

beforeEach(() => {
  addToast.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('StepLockPanelMock — unlocked (default)', () => {
  it('renders the header copy, the Mock pill and the steps-arrived figure', () => {
    render(<StepLockPanelMock />);
    expect(screen.getByText('● Step lock')).toBeInTheDocument();
    expect(screen.getByText('Mock')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lock the discount batch for yourself' })).toBeInTheDocument();
    expect(
      screen.getByText(/The discount batch gains free Liquid Sky Phoenix NFTs \(LSPs\) one at a time/)
    ).toBeInTheDocument();
    expect(
      screen.getByText('A lock only shuts others out. It does not add free LSPs: you mint whatever has arrived.')
    ).toBeInTheDocument();
    expect(screen.getByTestId('steps-arrived')).toHaveTextContent('3');
  });

  it('shows the three protocol NFT kinds with full names, balances and prices', () => {
    render(<StepLockPanelMock />);
    expect(screen.getByText('EYE Ignition')).toBeInTheDocument();
    expect(screen.getByText('Smouldering Scarcity')).toBeInTheDocument();
    expect(screen.getByText('Flax Wild Fire')).toBeInTheDocument();
    expect(screen.getByText('You hold 4')).toBeInTheDocument();
    expect(screen.getByText('$10.96')).toBeInTheDocument();
    expect(screen.getByText('$10.04')).toBeInTheDocument();
  });

  it('starts at the default selection with the lock button labelled for 5 steps', () => {
    render(<StepLockPanelMock />);
    expect(screen.getByText(/Total NFTs to lock:/)).toHaveTextContent('Total NFTs to lock: 5');
    expect(screen.getByTestId('step-lock-total-hint')).toHaveTextContent('Up to 10 steps per lock.');
    expect(btn('Lock up to 5 steps')).toBeEnabled();
    expect(screen.getByText('At least 1 is always burned, to prevent griefing.')).toBeInTheDocument();
    // Tiles 1..6: 3 arrived, 2 to lock, step 6 lapses.
    const tiles = within(screen.getByTestId('step-lock-tiles')).getAllByRole('listitem');
    expect(tiles.map((t) => t.getAttribute('data-kind'))).toEqual([
      'arrived', 'arrived', 'arrived', 'pending', 'pending', 'lapses',
    ]);
    expect(tiles[3]).toHaveTextContent('to lock');
    expect(tiles[5]).toHaveTextContent('lock lapses');
  });

  it('−/+ change the total and the lock label', () => {
    render(<StepLockPanelMock />);
    click(btn('One more EYE Ignition'));
    expect(screen.getByText(/Total NFTs to lock:/)).toHaveTextContent('Total NFTs to lock: 6');
    expect(btn('Lock up to 6 steps')).toBeEnabled();
    expect(screen.getByText(/^Total:/)).toHaveTextContent('Total: 6 steps');
  });

  it('caps each kind at the mocked wallet balance', () => {
    render(<StepLockPanelMock />);
    // Flax Wild Fire: balance 2, selected 1.
    click(btn('One more Flax Wild Fire'));
    expect(btn('One more Flax Wild Fire')).toBeDisabled();
  });

  it('disables the lock when fewer NFTs are selected than steps already arrived', () => {
    render(<StepLockPanelMock />);
    click(btn('One fewer EYE Ignition'));
    click(btn('One fewer EYE Ignition'));
    // 0 + 2 + 1 = 3 still OK (3 arrived); one more removal drops below.
    expect(btn('Lock up to 3 steps')).toBeEnabled();
    click(btn('One fewer Flax Wild Fire'));
    expect(btn('Lock up to 2 steps')).toBeDisabled();
    expect(screen.getByTestId('step-lock-total-hint')).toHaveTextContent(
      'Lock at least 3: 3 steps have already arrived.'
    );
  });

  it('reads "Choose protocol NFTs" and is disabled with nothing selected', () => {
    render(<StepLockPanelMock />);
    click(btn('One fewer EYE Ignition'));
    click(btn('One fewer EYE Ignition'));
    click(btn('One fewer Smouldering Scarcity'));
    click(btn('One fewer Smouldering Scarcity'));
    click(btn('One fewer Flax Wild Fire'));
    expect(btn('Choose protocol NFTs')).toBeDisabled();
    expect(btn('One fewer EYE Ignition')).toBeDisabled();
  });

  it('has no lapsed footer and no owed strip by default', () => {
    render(<StepLockPanelMock />);
    expect(screen.queryByTestId('step-lock-lapsed-footer')).toBeNull();
    expect(screen.queryByTestId('step-lock-owed')).toBeNull();
  });
});

describe('StepLockPanelMock — locking (mock only)', () => {
  it('Lock switches to the mine view, burns one of the cheapest kind and fires the mock toast', () => {
    render(<StepLockPanelMock />);
    click(btn('Lock up to 5 steps'));

    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast.mock.calls[0][0].description).toBe(STEP_LOCK_MOCK_TOAST);

    expect(screen.getByText("You've locked 5 steps · 3 arrived")).toBeInTheDocument();
    // Flax Wild Fire ($10.04) is the cheapest selected kind, so its one is burned.
    expect(screen.getByText('Held for you: 2 EYE Ignition, 2 Smouldering Scarcity')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Your lock' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('StepLockPanelMock — your lock', () => {
  it('shows the mine copy and has no Mint button', () => {
    render(<StepLockPanelMock />);
    scenario('Your lock');

    expect(screen.getByText("You've locked 5 steps · 3 arrived")).toBeInTheDocument();
    expect(
      screen.getByText(
        'Mint now to take 3 free LSPs: 3 protocol NFTs burned in all (the first one included) and the other 2 come back to you. Or wait for step 5 to take all 5.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/If step 6 arrives \(.+\) before you mint, your lock lapses/)).toHaveTextContent(
      'all 4 protocol NFTs held for you are burned.'
    );
    expect(
      screen.getByText('Held for you: 1 EYE Ignition, 2 Smouldering Scarcity, 1 Flax Wild Fire')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Mint with the Whale mint button above. Only you can use it while your lock holds.')
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /mint/i })).toHaveLength(0);
    expect(screen.queryByTestId('step-lock-form')).toBeNull();
    const tiles = within(screen.getByTestId('step-lock-tiles')).getAllByRole('listitem');
    expect(tiles[3]).toHaveTextContent('locked');
  });

  it('Lock more steps opens extend mode, which burns nothing extra and grows the lock', () => {
    render(<StepLockPanelMock />);
    scenario('Your lock');
    click(btn('Lock more steps'));

    expect(screen.getByText('Protocol NFTs to add')).toBeInTheDocument();
    expect(screen.getByTestId('step-lock-sum')).toHaveTextContent('6 (+1)');
    expect(screen.getByTestId('step-lock-total-hint')).toHaveTextContent('Your lock grows from 5 to 6 steps.');
    expect(screen.getByText('Adding NFTs burns nothing extra.')).toBeInTheDocument();
    expect(btn('Cancel')).toBeInTheDocument();

    click(btn('Lock up to 6 steps'));
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(screen.getByText("You've locked 6 steps · 3 arrived")).toBeInTheDocument();
    expect(
      screen.getByText('Held for you: 2 EYE Ignition, 2 Smouldering Scarcity, 1 Flax Wild Fire')
    ).toBeInTheDocument();
  });

  it('extend mode stops + at the 10-step cap', () => {
    render(<StepLockPanelMock />);
    scenario('Your lock');
    click(btn('Lock more steps'));
    // Reserved 5, so at most 5 more. Start at EYE 1.
    click(btn('One more EYE Ignition'));
    click(btn('One more EYE Ignition'));
    click(btn('One more EYE Ignition'));
    click(btn('One more Smouldering Scarcity'));
    expect(btn('Lock up to 10 steps')).toBeEnabled();
    expect(btn('One more Smouldering Scarcity')).toBeDisabled();
    expect(btn('One more Flax Wild Fire')).toBeDisabled();
  });

  it('Cancel leaves extend mode', () => {
    render(<StepLockPanelMock />);
    scenario('Your lock');
    click(btn('Lock more steps'));
    click(btn('Cancel'));
    expect(screen.getByTestId('step-lock-mine')).toBeInTheDocument();
    expect(screen.queryByTestId('step-lock-form')).toBeNull();
  });
});

describe('StepLockPanelMock — cooldown', () => {
  it('shows the countdown banner and disables the lock until it runs out', () => {
    vi.useFakeTimers();
    render(<StepLockPanelMock />);
    scenario('Cooldown');

    expect(screen.getByTestId('step-lock-cooldown')).toHaveTextContent('Locking reopens in 0h 42m');
    expect(
      screen.getByText(
        'After a lock ends, nobody can start a new one for 1 hour. This stops one wallet from relocking the moment it mints. Anyone can still mint the batch.'
      )
    ).toBeInTheDocument();
    expect(btn('Lock up to 5 steps')).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByTestId('step-lock-cooldown')).toHaveTextContent('Locking reopens in 0h 41m');

    act(() => {
      vi.advanceTimersByTime(42 * 60_000);
    });
    expect(screen.queryByTestId('step-lock-cooldown')).toBeNull();
    expect(btn('Lock up to 5 steps')).toBeEnabled();
  });
});

describe('StepLockPanelMock — someone else\'s lock', () => {
  it('shows who holds the lock and when it lapses', () => {
    render(<StepLockPanelMock />);
    scenario("Someone else's lock");
    const other = screen.getByTestId('step-lock-other');
    expect(other).toHaveTextContent('0x7a3e…91cF has locked the next 5 steps');
    expect(other).toHaveTextContent(
      'Only they can mint the discount batch right now. If step 6 arrives (≈1d 1h) before they mint, their lock lapses and anyone can mint. Once a lock ends, nobody can start a new one for 1 hour.'
    );
    expect(screen.queryByTestId('step-lock-form')).toBeNull();
  });
});

describe('StepLockPanelMock — lapsed lock', () => {
  it('looks open, with the lock disabled until the next mint and a quiet footer', () => {
    render(<StepLockPanelMock />);
    scenario('Lapsed lock');

    expect(screen.getByTestId('step-lock-form')).toBeInTheDocument();
    expect(screen.getByTestId('steps-arrived')).toHaveTextContent('6');
    expect(btn('Locking reopens after the next mint')).toBeDisabled();
    expect(screen.getByTestId('step-lock-total-hint')).toHaveTextContent(
      'Pick now; locking reopens after the next mint and the cooldown.'
    );
    expect(screen.getByTestId('step-lock-lapsed-footer')).toHaveTextContent(
      "The previous lock by 0x7a3e…91cF lapsed: step 6 arrived before it was used. If that's your wallet, the 4 protocol NFTs it held are burned when the batch is next minted."
    );
  });

  it('drops the lapsed footer when another scenario is picked', () => {
    render(<StepLockPanelMock />);
    scenario('Lapsed lock');
    scenario('Unlocked');
    expect(screen.queryByTestId('step-lock-lapsed-footer')).toBeNull();
  });
});

describe('StepLockPanelMock — owed strip', () => {
  it('appears only when toggled, and Withdraw clears it with the mock toast', () => {
    render(<StepLockPanelMock />);
    expect(screen.queryByTestId('step-lock-owed')).toBeNull();

    click(screen.getByRole('checkbox', { name: 'Has NFTs to collect' }));
    const owed = screen.getByTestId('step-lock-owed');
    expect(owed).toHaveTextContent('You have 3 protocol NFTs to collect');
    expect(owed).toHaveTextContent(
      'Returned when you minted before your lock ran out: 2 Smouldering Scarcity, 1 Flax Wild Fire.'
    );

    click(btn('Withdraw 3'));
    expect(screen.queryByTestId('step-lock-owed')).toBeNull();
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast.mock.calls[0][0].description).toBe(STEP_LOCK_MOCK_TOAST);
  });
});

describe('StepLockPanelMock — mock next step', () => {
  it('advances steps arrived', () => {
    render(<StepLockPanelMock />);
    click(btn('Mock: next step arrives'));
    expect(screen.getByTestId('steps-arrived')).toHaveTextContent('4');
    // 5 selected still covers 4 arrived.
    expect(btn('Lock up to 5 steps')).toBeEnabled();
  });
});

describe('eta', () => {
  it('formats tile ETAs', () => {
    expect(eta(0)).toBe('arrived');
    expect(eta(1000)).toBe('<1h');
    expect(eta(18_000)).toBe('≈5h');
    expect(eta(97_200)).toBe('≈1d 3h');
    expect(eta(86_400)).toBe('≈1d');
  });
});
