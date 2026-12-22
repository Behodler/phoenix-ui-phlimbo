import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RETIRED_MINTER_BATCH_MINTS } from '../../../data/history/retiredBatchMints';
import type { UseEventHistoryResult } from '../../../hooks/useEventHistory';
import { makeHistoryFixture, makeHistoryFixtureWithBoost } from '../history/historyFixture';
import ActivityCard from './ActivityCard';
import { buildActivity } from './activity';

const mockHistory = vi.fn<() => UseEventHistoryResult>();
vi.mock('../../../hooks/useEventHistory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useEventHistory')>();
  return { ...actual, useEventHistory: () => mockHistory() };
});

const ready = (history = makeHistoryFixture()): UseEventHistoryResult => ({ history, isLoading: false, isUnavailable: false });

describe('buildActivity', () => {
  it('merges the three kinds newest first and drops duplicated mints', () => {
    const history = makeHistoryFixture();
    const items = buildActivity(history, history.batchMints);
    expect(items).toHaveLength(8);
    const blocks = items.map((i) => i.row.blockNumber);
    expect(blocks).toEqual([...blocks].sort((a, b) => b - a));
    expect(items[0].kind).toBe('mint');
  });
});

describe('ActivityCard', () => {
  beforeEach(() => mockHistory.mockReset());

  it('shows totals that include the retired minter, and links rows to Etherscan', () => {
    mockHistory.mockReturnValue(ready());
    render(<ActivityCard />);
    const frozen = RETIRED_MINTER_BATCH_MINTS.reduce((n, r) => n + Number(r.free) + Number(r.paid), 0);
    expect(screen.getByText((frozen + 60).toLocaleString('en-US'))).toBeInTheDocument();
    expect(screen.getByText('1,087')).toBeInTheDocument();
    expect(screen.getAllByTestId('activity-row')).toHaveLength(6);
    expect(document.querySelector('a[href^="https://etherscan.io/tx/"]')).not.toBeNull();
  });

  it('filters by kind and pages through the rest', async () => {
    const user = userEvent.setup();
    mockHistory.mockReturnValue(ready());
    render(<ActivityCard />);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByTestId('activity-row')).toHaveLength(12);
    await user.click(screen.getByRole('tab', { name: 'Burns' }));
    const cards = screen.getAllByTestId('activity-row');
    expect(cards).toHaveLength(3);
    expect(cards[0].textContent).toMatch(/Burned NFT #99/);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('counts the boost bonus in the phUSD received', async () => {
    mockHistory.mockReturnValue(ready(makeHistoryFixtureWithBoost()));
    render(<ActivityCard />);
    await userEvent.click(screen.getByRole('tab', { name: 'Annihilations' }));
    expect(screen.getByText('230.00 phUSD')).toBeInTheDocument();
  });

  it('says so when history.json is unavailable', () => {
    mockHistory.mockReturnValue({ history: null, isLoading: false, isUnavailable: true });
    render(<ActivityCard />);
    expect(screen.getByText('Activity is not available right now.')).toBeInTheDocument();
  });
});
