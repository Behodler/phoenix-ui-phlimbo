import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const POOLER = '0x00000000000000000000000000000000000000a4';
const SUSDS = '0x00000000000000000000000000000000000000c1';
const USDS = '0x00000000000000000000000000000000000000c2';
const PAIR = '0x00000000000000000000000000000000000000c3';
const ZERO = '0x0000000000000000000000000000000000000000';
const E18 = 10n ** 18n;

type Call = { address?: string; functionName?: string; contracts?: unknown[]; query?: { enabled?: boolean; refetchInterval?: unknown } };

const state = vi.hoisted(() => ({
  addresses: {} as Record<string, string>,
  multi: undefined as unknown,
  lp: undefined as unknown,
  quote: undefined as unknown,
  calls: [] as Call[],
}));

vi.mock('wagmi', () => ({
  useReadContracts: (config: Call) => {
    state.calls.push(config);
    if (config.query?.enabled === false) return { data: undefined, isLoading: false, isError: false, refetch: vi.fn() };
    return { data: state.multi, isLoading: false, isError: false, refetch: vi.fn() };
  },
  useReadContract: (config: Call) => {
    state.calls.push(config);
    if (config.query?.enabled === false) return { data: undefined, isError: false, refetch: vi.fn() };
    return { data: config.functionName === 'quotePool' ? state.quote : state.lp, isError: false, refetch: vi.fn() };
  },
  // A write hook here would be a regression: the panel is read-only.
  useWriteContract: () => {
    throw new Error('UniPoolerPendingPanel must not write');
  },
}));
vi.mock('../../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: state.addresses }),
}));
vi.mock('../../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: true }) }));

import UniPoolerPendingPanel from './UniPoolerPendingPanel';

beforeEach(() => {
  state.addresses = { UniPooler: POOLER, SUSDS, USDS };
  state.multi = [0n, 0n, false, 5n, PAIR];
  state.lp = 3n * E18;
  state.quote = [400n * E18, 395n * E18, 2n * E18];
  state.calls = [];
});

describe('UniPoolerPendingPanel', () => {
  it('shows "not deployed" and issues no reads on a zero UniPooler', () => {
    state.addresses = { UniPooler: ZERO, SUSDS, USDS };
    render(<UniPoolerPendingPanel />);
    expect(screen.getByText('UniPoolerV2 not deployed on this chain.')).toBeInTheDocument();
    expect(state.calls.every((c) => c.query?.enabled === false)).toBe(true);
  });

  it('shows "Nothing waiting" with no quote when the dispatcher holds no sUSDS', () => {
    render(<UniPoolerPendingPanel />);
    expect(screen.getByTestId('unipooler-waiting-summary')).toHaveTextContent('Nothing waiting to be pooled');
    expect(screen.getByText('Nothing to pool')).toBeInTheDocument();
    expect(state.calls.find((c) => c.functionName === 'quotePool')!.query?.enabled).toBe(false);
  });

  it('flags waiting sUSDS and parked USDS, with the quotePool preview', () => {
    state.multi = [1234n * E18 + 56n * 10n ** 16n, 7n * E18, false, 5n, PAIR];
    render(<UniPoolerPendingPanel />);
    const summary = screen.getByTestId('unipooler-waiting-summary');
    expect(summary).toHaveTextContent('1,234.56 sUSDS waiting to be pooled');
    expect(summary).toHaveTextContent('unipooler:pool:quoted:broadcast');
    expect(screen.getByText('7.00 USDS')).toBeInTheDocument();
    expect(screen.getByText('400.00 → 395.00')).toBeInTheDocument();
    expect(screen.getByText('2 LP')).toBeInTheDocument();
    expect(screen.getByText('5%')).toBeInTheDocument();
  });

  it('has no inputs and no pool button; only Refresh', () => {
    state.multi = [10n * E18, 0n, false, 0n, PAIR];
    render(<UniPoolerPendingPanel />);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Refresh Dispatcher Stats']);
    expect(screen.queryByText(/Authorised pooler/)).toBeNull();
  });

  it('batches the dispatcher stats into one multicall on the 12 s heartbeat', () => {
    render(<UniPoolerPendingPanel />);
    const multi = state.calls.find((c) => c.contracts)!;
    expect(multi.contracts).toHaveLength(5);
    expect(multi.query?.refetchInterval).toBe(12_000);
  });
});
