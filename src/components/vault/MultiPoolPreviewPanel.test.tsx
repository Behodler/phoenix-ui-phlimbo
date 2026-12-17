import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { UseUniboostAutofillResult } from '../../hooks/useUniboostAutofill';
import type { WbtcAccumulatorPreview } from '../../hooks/useWbtcAccumulatorPreview';

const USDC = '0x00000000000000000000000000000000000000c6';
const EYE = '0x0000000000000000000000000000000000000e01';
const SCX = '0x0000000000000000000000000000000000000e02';
const FLX = '0x0000000000000000000000000000000000000e03';
const ZERO = '0x0000000000000000000000000000000000000000';

const state = vi.hoisted(() => ({
  addresses: {} as Record<string, string>,
  rows: {} as Record<string, Partial<UseUniboostAutofillResult>>,
  btc: {} as Partial<WbtcAccumulatorPreview>,
}));

vi.mock('../../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: state.addresses }),
}));
vi.mock('../../hooks/useUniboostAutofill', () => ({
  useUniboostAutofill: (dispatcher: string | undefined) => ({
    suggestion: null,
    decimals: { amountIn: 6, minPairOut: 18, minTargetOut: 18, minLP: 18 },
    lpOwned: 0n,
    primeBal: undefined,
    primeToken: USDC,
    primeSymbol: 'USDC',
    refetch: vi.fn(),
    ...(dispatcher ? state.rows[dispatcher] : {}),
  }),
}));
vi.mock('../../hooks/useWbtcAccumulatorPreview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useWbtcAccumulatorPreview')>();
  return {
    ...actual,
    useWbtcAccumulatorPreview: (): WbtcAccumulatorPreview => ({
      active: true,
      quoterLive: true,
      isLoading: false,
      isError: false,
      quoteError: false,
      belowThreshold: false,
      refetch: vi.fn(),
      ...state.btc,
    }),
  };
});

import MultiPoolPreviewPanel from './MultiPoolPreviewPanel';

beforeEach(() => {
  state.addresses = { USDC, UniboostEYE: EYE, UniboostSCX: SCX, UniboostFLX: FLX };
  state.rows = { [EYE]: { primeBal: 0n }, [SCX]: { primeBal: 0n }, [FLX]: { primeBal: 0n } };
  state.btc = { usdcBalance: 0n, wbtcAccumulated: 0n };
});

const row = (label: string) => screen.getByTestId(`multipool-row-${label}`);

describe('MultiPoolPreviewPanel', () => {
  it('shows "Nothing waiting" everywhere when every balance is zero', () => {
    render(<MultiPoolPreviewPanel />);
    expect(screen.getByTestId('multipool-waiting-summary')).toHaveTextContent('Nothing waiting to be pooled');
    for (const l of ['EYE', 'SCX', 'FLX']) expect(row(l)).toHaveTextContent('Nothing waiting');
    expect(row('BTC')).toHaveTextContent('Nothing waiting');
  });

  it('flags a Uniboost row with USDC waiting and shows its 0.5% floors', () => {
    state.rows[SCX] = {
      primeBal: 25_500_000n,
      suggestion: { amountIn: '25.5', minPairOut: '0.0100', minTargetOut: '123.45', minLP: '0.5' },
    };
    render(<MultiPoolPreviewPanel />);
    expect(row('SCX')).toHaveTextContent('25.50 USDC');
    expect(row('SCX')).toHaveTextContent('0.01');
    expect(row('SCX')).toHaveTextContent('123.45');
    expect(row('EYE')).toHaveTextContent('Nothing waiting');
    const summary = screen.getByTestId('multipool-waiting-summary');
    expect(summary).toHaveTextContent('25.50 USDC waiting');
    expect(summary).toHaveTextContent('uniboost:multipool:broadcast');
    expect(screen.getByText(/previews at 0.5%/)).toBeInTheDocument();
  });

  it('sums USDC across Uniboost rows and the Bitcoin Buildup row in the summary', () => {
    state.rows[EYE] = { primeBal: 1_000_000n };
    state.rows[FLX] = { primeBal: 2_000_000n };
    state.btc = { usdcBalance: 30_000_000n, wbtcAccumulated: 0n, quotedWbtc: 30_000n, minWbtcOut: 29_850n };
    render(<MultiPoolPreviewPanel />);
    expect(screen.getByTestId('multipool-waiting-summary')).toHaveTextContent('33.00 USDC waiting');
  });

  it('Bitcoin Buildup row: balance, quote, 50 bp floor and WBTC accumulated', () => {
    state.btc = { usdcBalance: 50_000_000n, wbtcAccumulated: 12_345_678n, quotedWbtc: 60_000n, minWbtcOut: 59_700n };
    render(<MultiPoolPreviewPanel />);
    const btc = within(row('BTC'));
    expect(btc.getByText('50.00 USDC')).toBeInTheDocument();
    expect(btc.getByTestId('btc-quote')).toHaveTextContent('0.0006 WBTC');
    expect(btc.getByText('0.000597 WBTC')).toBeInTheDocument();
    expect(btc.getByText('0.12345678 WBTC')).toBeInTheDocument();
    expect(btc.getByText(/0.5%, script default/)).toBeInTheDocument();
    expect(btc.queryByTestId('btc-below-threshold')).toBeNull();
  });

  it('Bitcoin Buildup below the 10 USDC threshold: flagged as skipped, and not actionable alone', () => {
    state.btc = { usdcBalance: 4_000_000n, wbtcAccumulated: 0n, belowThreshold: true, quotedWbtc: 5_000n, minWbtcOut: 4_975n };
    render(<MultiPoolPreviewPanel />);
    expect(screen.getByTestId('btc-below-threshold')).toHaveTextContent(
      'Below the 10.00 USDC threshold — the script will skip it.',
    );
    const summary = screen.getByTestId('multipool-waiting-summary');
    expect(summary).toHaveTextContent('4.00 USDC waiting');
    expect(summary).toHaveTextContent('the script would skip it');
    expect(summary).not.toHaveTextContent('uniboost:multipool:broadcast');
  });

  it('quote shows "Unavailable" when the QuoterV2 book entry is zero', () => {
    state.btc = { usdcBalance: 50_000_000n, wbtcAccumulated: 0n, quoterLive: false };
    render(<MultiPoolPreviewPanel />);
    expect(screen.getByTestId('btc-quote')).toHaveTextContent('Unavailable');
  });

  it('quote shows "Unavailable" when the quote call fails', () => {
    state.btc = { usdcBalance: 50_000_000n, wbtcAccumulated: 0n, quoteError: true };
    render(<MultiPoolPreviewPanel />);
    expect(screen.getByTestId('btc-quote')).toHaveTextContent('Unavailable');
  });

  it('whole Bitcoin Buildup row is "Unavailable" when the accumulator book entry is zero', () => {
    state.btc = { active: false };
    render(<MultiPoolPreviewPanel />);
    expect(row('BTC')).toHaveTextContent('Unavailable — UsdcToWbtcAccumulator is not deployed on this chain.');
  });

  it('flags a missing Uniboost address on its row', () => {
    state.addresses = { ...state.addresses, UniboostFLX: ZERO };
    render(<MultiPoolPreviewPanel />);
    expect(row('FLX')).toHaveTextContent('address missing');
  });

  it('is read-only: no inputs, no pool button, no authorisation badge', () => {
    state.rows[EYE] = { primeBal: 1_000_000n };
    render(<MultiPoolPreviewPanel />);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Refresh']);
    expect(screen.queryByText(/authorised/i)).toBeNull();
  });
});
