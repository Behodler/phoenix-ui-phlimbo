import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import WhaleMockPanel from './WhaleMockPanel';
import type { DiscountBatchMinterState } from '../../../hooks/useDiscountBatchMinter';
import type { DiscountBonusTokensResult } from '../../../hooks/useDiscountBonusTokens';
import type { NudgeStream } from '../../../hooks/useNudgeStreams';

// ---------------------------------------------------------------------------
// The panel's only data seam is useDiscountBatchMinter; the hook's own reads,
// guards and mint orchestration are covered in useDiscountBatchMinter.test.tsx.
// ---------------------------------------------------------------------------
const hook = vi.hoisted(() => ({ value: null as unknown as DiscountBatchMinterState }));
const mint = vi.hoisted(() => vi.fn());

const NO_BONUS: DiscountBonusTokensResult = { tokens: [], all: [], usdTotal: 0, isPartial: false };
const bonus = vi.hoisted(() => ({ value: null as unknown as DiscountBonusTokensResult }));
vi.mock('../../../hooks/useDiscountBatchMinter', () => ({
  useDiscountBatchMinter: () => ({ ...hook.value, bonus: bonus.value }),
}));

const ONE = 10n ** 18n;
const USDC_UNIT = 10n ** 6n;
const WAD = 10n ** 18n;
const DISCOUNT_TOKEN = '0x00000000000000000000000000000000000000C6';

// The next-discount-NFT strip reads the stream through useNudgeStreams; the
// real useNextDiscountNft hook (and its maths) runs on top of this seam.
const streams = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock('../../../hooks/useNudgeStreams', () => ({
  useNudgeStreams: () => ({
    streams: streams.value,
    minterAddress: undefined,
    streamerAddress: undefined,
    isLoading: false,
    refetch: () => {},
  }),
}));

/** 100 USDC per NFT over 12 h. Lower-case address: selection must be case-insensitive. */
const RATE = (100n * USDC_UNIT * WAD) / 43_200n;
function usdcStream(over: Partial<NudgeStream> = {}): NudgeStream {
  return {
    address: DISCOUNT_TOKEN.toLowerCase() as `0x${string}`,
    symbol: 'USDC',
    decimals: 6,
    pendingRaw: 2n * USDC_UNIT,
    durationSeconds: 30n * 86_400n,
    bufferRaw: 1_000n * USDC_UNIT,
    rewardPerSecondRaw: RATE,
    isStreaming: true,
    ...over,
  };
}
const BONUS_STREAM = usdcStream({ address: '0x00000000000000000000000000000000000000b1', rewardPerSecondRaw: RATE * 1000n });

/** 40 % into the next NFT at P0 = 100: 60 USDC to go → 7.2 h = 25,920 s at RATE. */
const FUND = { potUsdRaw: 12n * 100n * ONE + 40n * ONE, nextStepUsdcRaw: 60n * USDC_UNIT, reservedUsdcRaw: 0n };

/** Flat 100 USDS price makes every figure exact. */
function live(overrides: {
  free?: number;
  total?: number;
  paid?: number;
  boost?: number;
  effectivePercent?: number;
  maxBoost?: number;
  cap?: number;
  paused?: boolean;
} & Partial<Pick<DiscountBatchMinterState, 'status' | 'blocker' | 'phase' | 'mode' | 'lock'>> = {}): DiscountBatchMinterState {
  const { free = 12, total = 24, paid = 12, boost = 0, effectivePercent = 50, maxBoost = 0, cap = 50, paused = false } = overrides;
  const paidCostRaw = BigInt(paid) * 100n * ONE;
  return {
    status: overrides.status ?? (total > 0 ? 'ready' : 'no-discount'),
    minter: '0x4914000000000000000000000000000000089c1a',
    lockable: true,
    lock: overrides.lock,
    mode: overrides.mode ?? 'public',
    quote: {
      totalRaw: BigInt(total),
      freeRaw: BigInt(free),
      paidRaw: BigInt(paid),
      paidCostRaw,
      boost,
      effectivePercent,
      total,
      free,
      paid,
    },
    config: {
      discountPercent: 50,
      maxFreePerBatch: cap,
      overflowNFTsPerBoostPoint: 3,
      maxBoost,
      dispatcherIndex: 4,
      paused,
      bonusTokens: [],
      discountToken: DISCOUNT_TOKEN,
    },
    fund: undefined,
    fundReadAtMs: 0,
    bonus: NO_BONUS,
    payment: {
      address: '0x00000000000000000000000000000000000000d5',
      symbol: 'USDS',
      decimals: 18,
      priceRaw: 100n * ONE,
      growthBps: 0,
    },
    maxPaymentRaw: (paidCostRaw * 10_200n) / 10_000n,
    balanceRaw: 10n ** 30n,
    blocker: overrides.blocker !== undefined ? overrides.blocker : paused ? 'paused' : total > 0 ? null : 'no-discount',
    phase: overrides.phase ?? 'idle',
    mint,
  };
}

const FORBIDDEN = [/\bpot\b/i, /claim/i, /reward/i, /you receive/i, /winner/i, /\bUSDC\b/, /\bKENDU\b/i];

/** Rendered copy, without the inline <style> block's keyframe numbers. */
function visibleText(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('style').forEach((el) => el.remove());
  return clone.textContent ?? '';
}

function expectNoForbiddenCopy(container: HTMLElement) {
  for (const re of FORBIDDEN) expect(visibleText(container)).not.toMatch(re);
}

const BOOSTED = { free: 50, total: 84, paid: 34, boost: 10, effectivePercent: 60, maxBoost: 10 };

beforeEach(() => {
  vi.clearAllMocks();
  hook.value = live();
  bonus.value = NO_BONUS;
  streams.value = [BONUS_STREAM, usdcStream()];
});

describe('WhaleMockPanel — live figures', () => {
  it('renders the unboosted batch from the live quote', () => {
    const { container } = render(<WhaleMockPanel />);

    expect(screen.getByTestId('whale-mock-headline')).toHaveTextContent('24 NFTs at 50% off');
    expect(screen.getByTestId('whale-mock-discount')).toHaveTextContent('50% discount');
    expect(screen.queryByTestId('whale-mock-boost-badge')).toBeNull();
    expect(screen.queryByTestId('whale-mock-boost-compare')).toBeNull();
    expect(screen.queryByTestId('whale-mock-cap-sentence')).toBeNull();

    // 24 × 100 usual; live paidCost 12 × 100; 1,200 saved.
    expect(screen.getByTestId('whale-mock-usual-cost')).toHaveTextContent('2,400.00');
    expect(screen.getByTestId('whale-mock-discount-cost')).toHaveTextContent('1,200.00');
    expect(screen.getByTestId('whale-mock-saving')).toHaveTextContent('1,200.00');
    expect(screen.getByTestId('whale-mock-saving')).toHaveTextContent('50.0%');
    expect(screen.getByTestId('whale-mock-quantity')).toHaveTextContent('24 × Liquid Sky Phoenix');
    expect(screen.getByTestId('whale-mock-quantity')).toHaveTextContent(
      '12 covered by the discount fund · 12 paid'
    );
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Mint 24 NFTs for 1,200.00 USDS');
    expect(screen.getByTestId('whale-mock-cta')).not.toBeDisabled();
    expect(screen.getByTestId('whale-mock-budget-note')).toHaveTextContent('1,224.00 USDS');
    expect(screen.getByTestId('whale-mock-explainer')).toHaveTextContent('discount fund');
    expectNoForbiddenCopy(container);
  });

  it('shows the boost badge and comparison when previewBoost().boost > 0', () => {
    hook.value = live(BOOSTED);
    const { container } = render(<WhaleMockPanel />);

    expect(screen.getByTestId('whale-mock-headline')).toHaveTextContent('84 NFTs at 60% off');
    expect(screen.getByTestId('whale-mock-boost-badge')).toHaveTextContent('10% boost');
    expect(screen.getByTestId('whale-mock-discount')).toHaveTextContent('60% discount');
    // Unboosted: 50 free at 50% → 50 paid. 50 vs 34 at a flat 100 → another 1,600 saved.
    const compare = screen.getByTestId('whale-mock-boost-compare');
    expect(compare).toHaveTextContent('you pay for 34 instead of 50');
    expect(compare).toHaveTextContent('1,600.00 USDS');
    expectNoForbiddenCopy(container);
  });

  it('cap sentence with the boost clause when maxBoost > 0', () => {
    hook.value = live(BOOSTED);
    render(<WhaleMockPanel />);
    const sentence = screen.getByTestId('whale-mock-cap-sentence');
    expect(sentence).toHaveTextContent('This batch has hit the 50-NFT limit.');
    expect(sentence).toHaveTextContent("raises the discount by 1 point for every 3 NFTs' worth, up to +10%.");
  });

  it('plain cap sentence (no boost clause) when maxBoost == 0', () => {
    hook.value = live({ free: 50, total: 100, paid: 50, maxBoost: 0 });
    const { container } = render(<WhaleMockPanel />);
    const sentence = screen.getByTestId('whale-mock-cap-sentence');
    expect(sentence).toHaveTextContent('This batch has hit the 50-NFT limit. Extra funding carries over to the next batch.');
    expect(sentence.textContent).not.toMatch(/raises the discount|up to \+/);
    expect(screen.queryByTestId('whale-mock-boost-badge')).toBeNull();
    expect(screen.queryByTestId('whale-mock-boost-compare')).toBeNull();
    expectNoForbiddenCopy(container);
  });

  it('no cap sentence below the cap', () => {
    hook.value = live({ free: 49, total: 98, paid: 49 });
    render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-mock-cap-sentence')).toBeNull();
  });

  it('has no debug switch', () => {
    render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-mock-debug-strip')).toBeNull();
    expect(screen.queryByTestId('whale-mock-debug-boost')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(/Simulate cap reached/)).toBeNull();
    expect(screen.queryByText(/Admin debug/)).toBeNull();
  });

  it('CTA calls the hook mint', () => {
    render(<WhaleMockPanel />);
    fireEvent.click(screen.getByTestId('whale-mock-cta'));
    expect(mint).toHaveBeenCalledTimes(1);
  });
});

describe('WhaleMockPanel — states', () => {
  it('unavailable (zero address) → the same pulsing loading card', () => {
    hook.value = { ...live(), status: 'unavailable', quote: undefined, config: undefined, payment: undefined };
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-skeleton')).toHaveTextContent('Loading Whale Discount…');
    expect(screen.queryByText(/Not available/)).toBeNull();
    // The keyframes ship with the card, so the dot actually pulses.
    expect(container.querySelector('style')?.textContent).toContain('@keyframes whale-mock-pulse');
    expect(screen.queryByTestId('whale-mock-cta')).toBeNull();
    expectNoForbiddenCopy(container);
  });

  it('loading → skeleton, no figures, no mock fallback', () => {
    hook.value = { ...live(), status: 'loading', quote: undefined, config: undefined, payment: undefined };
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('whale-mock-headline')).toBeNull();
    expect(visibleText(container)).not.toMatch(/\d+\.\d\d/);
    expectNoForbiddenCopy(container);
  });

  it('no discount → message, disabled CTA, and no amounts', () => {
    hook.value = live({ free: 0, total: 0, paid: 0, effectivePercent: 0 });
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-no-discount')).toHaveTextContent('No discount batch available right now');
    expect(screen.getByTestId('whale-mock-cta')).toBeDisabled();
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent(/^Mint$/);
    expect(screen.queryByTestId('whale-mock-usual-cost')).toBeNull();
    expect(screen.queryByTestId('whale-mock-discount-cost')).toBeNull();
    expect(screen.queryByTestId('whale-mock-saving')).toBeNull();
    expect(screen.queryByTestId('whale-mock-budget-note')).toBeNull();
    expect(visibleText(container)).not.toMatch(/USDS/);
    expect(visibleText(container)).not.toMatch(/\d+\.\d\d/);
    expectNoForbiddenCopy(container);
  });

  it('paused → CTA disabled with a paused label', () => {
    hook.value = live({ paused: true });
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toBeDisabled();
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Minting paused');
    expect(screen.getByTestId('whale-mock-paused')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('whale-mock-cta'));
    expect(mint).not.toHaveBeenCalled();
    expectNoForbiddenCopy(container);
  });

  it('insufficient balance → "Insufficient USDS", disabled', () => {
    hook.value = live({ blocker: 'insufficient-balance' });
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toBeDisabled();
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Insufficient USDS');
    expectNoForbiddenCopy(container);
  });

  it('disconnected → connect prompt, disabled', () => {
    hook.value = live({ blocker: 'disconnected' });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toBeDisabled();
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Connect wallet to mint');
  });

  it.each([
    ['checking', 'Checking batch…'],
    ['approving', 'Approving USDS…'],
    ['minting', 'Minting…'],
  ] as const)('busy (%s) → disabled with progress label', (phase, label) => {
    hook.value = live({ blocker: 'busy', phase });
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toBeDisabled();
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent(label);
    expectNoForbiddenCopy(container);
  });
});

describe('WhaleMockPanel — discount fund and bonus tokens', () => {
  it('does not show the fund size, even when the hook reports one', () => {
    hook.value = {
      ...live(),
      fund: { potUsdRaw: 18_762_794n * 10n ** 12n, nextStepUsdcRaw: 1_681_857n, reservedUsdcRaw: 2_500_000n },
    };
    render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-mock-fund')).toBeNull();
    expect(screen.queryByText(/Discount fund:/)).toBeNull();
  });

  it('lists the bonus tokens with their USD total', () => {
    bonus.value = {
      tokens: [
        { address: '0x01', symbol: 'phUSD', canonical: 'PHUSD', decimals: 18, totalRaw: 109n * ONE, amountFormatted: '109.72', usd: 109.72 },
        { address: '0x02', symbol: 'KENDU', canonical: 'KENDU', decimals: 18, totalRaw: 1087n * ONE, amountFormatted: '1,088', usd: 0.05 },
      ],
      all: [],
      usdTotal: 109.77,
      isPartial: false,
    };
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-bonus')).toHaveTextContent('Plus bonus tokens');
    expect(screen.getByTestId('whale-mock-bonus-total')).toHaveTextContent('≈ $109.77');
    expect(screen.getByTestId('whale-mock-bonus-PHUSD')).toHaveTextContent('109.72phUSD');
    expect(screen.getByTestId('whale-mock-bonus-KENDU')).toHaveTextContent('1,088KENDU');
  });

  it('marks the total as a lower bound when a leg is unpriced', () => {
    bonus.value = {
      tokens: [{ address: '0x03', symbol: 'ODD', canonical: 'ODD', decimals: 18, totalRaw: ONE, amountFormatted: '1.00', usd: null }],
      all: [],
      usdTotal: 0,
      isPartial: true,
    };
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-bonus-ODD')).toBeInTheDocument();
    expect(screen.queryByTestId('whale-mock-bonus-total')).toBeNull();
  });

  it('hides the bonus section when there are no bonus tokens', () => {
    render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-mock-bonus')).toBeNull();
  });
});

describe('WhaleMockPanel — next discount NFT strip', () => {
  const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const withFund = (over: Parameters<typeof live>[0] = {}, fund = FUND, fundReadAtMs = NOW) => ({
    ...live(over),
    fund,
    fundReadAtMs,
  });
  const bar = () => screen.getByRole('progressbar', { name: 'Progress to the next discount NFT' });

  it('shows in the ready state, below the CTA, with label, countdown and progressbar ARIA', () => {
    hook.value = withFund();
    const { container } = render(<WhaleMockPanel />);
    const strip = screen.getByTestId('whale-next-nft');
    expect(strip).toHaveTextContent('Next discount NFT');
    // 60 USDC at 100 USDC / 12 h = 25,920 s (+1 s for the floored rate).
    expect(screen.getByTestId('whale-next-nft-countdown').textContent).toMatch(/^07:12:0[01]$/);
    expect(bar()).toHaveAttribute('aria-valuemin', '0');
    expect(bar()).toHaveAttribute('aria-valuemax', '100');
    expect(bar()).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByTestId('whale-next-nft-countdown')).not.toHaveAttribute('aria-live');
    expect(strip.closest('[aria-live]')).toBeNull();
    // Mounted after the CTA.
    expect(screen.getByTestId('whale-mock-cta').compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Out of the left explainer column.
    expect(screen.getByTestId('whale-mock-explainer').contains(strip)).toBe(false);
    // The fund size itself is still not shown.
    expect(screen.queryByTestId('whale-mock-fund')).toBeNull();
    expectNoForbiddenCopy(container);
  });

  it('shows in the no-discount state without breaking its no-amounts rules', () => {
    hook.value = withFund({ free: 0, total: 0, paid: 0, effectivePercent: 0 });
    const { container } = render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-next-nft')).toBeInTheDocument();
    expect(visibleText(container)).not.toMatch(/USDS/);
    expect(visibleText(container)).not.toMatch(/\d+\.\d\d/);
    expectNoForbiddenCopy(container);
  });

  it('is absent at the batch cap', () => {
    hook.value = withFund({ free: 50, total: 100, paid: 50 });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cap-sentence')).toBeInTheDocument();
    expect(screen.queryByTestId('whale-next-nft')).toBeNull();
  });

  it('is absent with no fund, or nextStepUSDC == 0', () => {
    hook.value = { ...live(), fund: undefined };
    const { unmount } = render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-next-nft')).toBeNull();
    unmount();
    hook.value = withFund({}, { ...FUND, nextStepUsdcRaw: 0n });
    render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-next-nft')).toBeNull();
  });

  it('is absent while loading', () => {
    hook.value = { ...withFund(), status: 'loading', quote: undefined, config: undefined, payment: undefined };
    render(<WhaleMockPanel />);
    expect(screen.queryByTestId('whale-next-nft')).toBeNull();
  });

  it('stays visible when the minter is paused', () => {
    hook.value = withFund({ paused: true });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-next-nft')).toBeInTheDocument();
  });

  it.each([
    ['the buffer is short of the step', [usdcStream({ bufferRaw: 61n * USDC_UNIT, pendingRaw: 2n * USDC_UNIT })]],
    ['the rate is 0', [usdcStream({ rewardPerSecondRaw: 0n, isStreaming: false })]],
    ['there is no stream for the discount token', [BONUS_STREAM]],
  ])('"Paused" in amber when %s, and the bar holds', (_, legs) => {
    streams.value = legs;
    hook.value = withFund();
    render(<WhaleMockPanel />);
    const countdown = screen.getByTestId('whale-next-nft-countdown');
    expect(countdown).toHaveTextContent(/^Paused$/);
    expect(countdown).toHaveStyle({ color: '#f0a24a' });
    expect(screen.getByTestId('whale-next-nft-fill')).toHaveStyle({ background: '#b97a35' });
    expect(bar()).toHaveAttribute('aria-valuenow', '40');
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(bar()).toHaveAttribute('aria-valuenow', '40');
    expect(countdown).toHaveTextContent(/^Paused$/);
  });

  it('the countdown decrements every second and the bar fills between reads', () => {
    hook.value = withFund();
    render(<WhaleMockPanel />);
    const countdown = screen.getByTestId('whale-next-nft-countdown');
    const first = countdown.textContent;
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(countdown.textContent).not.toBe(first);
    expect(countdown.textContent).toMatch(/^07:1(1:59|2:00)$/);
    // An hour on: 1 h of 7.2 h of the remaining 60 % → 40 + 60/7.2 ≈ 48 %.
    act(() => {
      vi.advanceTimersByTime(3_600_000 - 1000);
    });
    expect(countdown.textContent).toMatch(/^06:12:0[01]$/);
    expect(bar()).toHaveAttribute('aria-valuenow', '48');
  });

  it('runs down to 00:00:00 with a full bar and holds there until the next read', () => {
    hook.value = withFund();
    render(<WhaleMockPanel />);
    act(() => {
      vi.advanceTimersByTime(8 * 3_600_000);
    });
    expect(screen.getByTestId('whale-next-nft-countdown')).toHaveTextContent('00:00:00');
    expect(bar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('after a mint the refetched fund (pot below P0) resets the bar toward 0 and re-anchors the clock', () => {
    hook.value = withFund();
    const { rerender } = render(<WhaleMockPanel />);
    act(() => {
      vi.advanceTimersByTime(3_600_000);
    });
    expect(bar()).toHaveAttribute('aria-valuenow', '48');

    // The mint reserved the whole pot, partial step included: a dust pot, a full step to go.
    const readAt = Date.now();
    hook.value = withFund({ free: 0, total: 0, paid: 0, effectivePercent: 0 }, {
      potUsdRaw: 10n ** 12n,
      nextStepUsdcRaw: 100n * USDC_UNIT,
      reservedUsdcRaw: 0n,
    }, readAt);
    rerender(<WhaleMockPanel />);
    expect(bar()).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByTestId('whale-next-nft-countdown').textContent).toMatch(/^12:00:0[01]$/);
  });
});

describe('WhaleMockPanel — step lock (story 107)', () => {
  const HOLDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
  const OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' as const;

  it('a. holder claim: banner, claim label, early-mint note, enabled button that mints', () => {
    hook.value = live({ free: 3, total: 6, paid: 3, mode: 'claim', lock: { holder: HOLDER, reserved: 5, live: true } });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-lock-banner')).toHaveTextContent(
      'Your lock holds 5 steps: only you can mint this batch.'
    );
    const cta = screen.getByTestId('whale-mock-cta');
    expect(cta).toHaveTextContent('Mint 3 free LSPs');
    expect(cta).toBeEnabled();
    expect(screen.getByTestId('whale-mint-note')).toHaveTextContent(
      'Minting now uses 3 of your 5 locked steps and ends your lock. 2 protocol NFTs come back to you to withdraw.'
    );
    fireEvent.click(cta);
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('a. holder claim with every locked step arrived: the "all arrived" note', () => {
    hook.value = live({ free: 5, total: 10, paid: 5, mode: 'claim', lock: { holder: HOLDER, reserved: 5, live: true } });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Mint 5 free LSPs');
    expect(screen.getByTestId('whale-mint-note')).toHaveTextContent(
      'All 5 locked steps have arrived. Minting ends your lock.'
    );
  });

  it('b. locked out: disabled "Locked" button, orange banner and the locked-by message', () => {
    hook.value = live({
      free: 0,
      total: 0,
      paid: 0,
      status: 'locked-out',
      blocker: 'locked-out',
      mode: 'locked-out',
      lock: { holder: OTHER, reserved: 4, live: true },
    });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-headline')).toHaveTextContent('The discount batch is locked right now');
    const cta = screen.getByTestId('whale-mock-cta');
    expect(cta).toHaveTextContent('Locked');
    expect(cta).toBeDisabled();
    expect(screen.getByTestId('whale-lock-banner')).toHaveTextContent(
      'Locked by 0x3C44…93BC for 4 steps. Opens to everyone if step 5 arrives before they mint.'
    );
    expect(screen.getByTestId('whale-mock-locked-out')).toHaveTextContent(
      'Free NFTs are locked by 0x3C44…93BC — available again when their lock ends.'
    );
    expect(screen.queryByTestId('whale-mint-note')).not.toBeInTheDocument();
  });

  it('c. no lock: the ordinary whale label, no banner, no note', () => {
    hook.value = live();
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Mint 24 NFTs for 1,200.00 USDS');
    expect(screen.queryByTestId('whale-lock-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('whale-mint-note')).not.toBeInTheDocument();
    expect(screen.queryByTestId('whale-mock-locked-out')).not.toBeInTheDocument();
  });

  it('c. lapsed lock (recorded, not live): public behaviour', () => {
    hook.value = live({ mode: 'public', lock: { holder: OTHER, reserved: 3, live: false } });
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Mint 24 NFTs for 1,200.00 USDS');
    expect(screen.getByTestId('whale-mock-cta')).toBeEnabled();
    expect(screen.queryByTestId('whale-lock-banner')).not.toBeInTheDocument();
  });

  it('c. fallback minter (not lockable): unchanged whale behaviour', () => {
    hook.value = { ...live(), lockable: false, lock: undefined, mode: 'public' };
    render(<WhaleMockPanel />);
    expect(screen.getByTestId('whale-mock-cta')).toHaveTextContent('Mint 24 NFTs for 1,200.00 USDS');
    expect(screen.queryByTestId('whale-lock-banner')).not.toBeInTheDocument();
  });
});
