import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { WhatsNewProvider } from './WhatsNewProvider';
import WhatsNewCard from './WhatsNewCard';
import WhatsNewPill from './WhatsNewPill';
import { DISCLAIMER_ACKNOWLEDGED_KEY, WHATS_NEW_ACKED_KEY, WHATS_NEW_SNOOZED_KEY } from './whatsNewLogic';
import { WHATS_NEW_URL } from '../../hooks/useWhatsNew';

const NOW = Date.UTC(2026, 11, 14);
const SEED: unknown = JSON.parse(readFileSync(resolve(__dirname, '../../../docs/whats-new.seed.json'), 'utf8'));
const SEED_IDS = ['bitcoin-buildup-usdc', 'antimatter-boost'];

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: init.ok === false ? 'Error' : 'OK',
    json: async () => body,
  };
}

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

interface Opts {
  maintenance?: boolean;
  path?: string;
}

function renderWhatsNew({ maintenance = false, path = '/' }: Opts = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <WhatsNewProvider maintenance={maintenance} now={NOW}>
          <WhatsNewPill />
          <WhatsNewCard />
          <LocationProbe />
        </WhatsNewProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const card = () => screen.queryByRole('region', { name: "What's new in Phoenix" });
const pill = () => screen.queryByRole('button', { name: /What's new: \d+/ });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.setItem(DISCLAIMER_ACKNOWLEDGED_KEY, 'true');
  fetchMock = vi.fn().mockResolvedValue(jsonResponse(SEED));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe('WhatsNewCard', () => {
  it('renders the seed items in a non-modal section', async () => {
    renderWhatsNew();
    expect(await screen.findByText('Bitcoin Buildup NFT now sells for USDC')).toBeInTheDocument();
    expect(screen.getByText('Antimatter now has a boost')).toBeInTheDocument();
    const section = card()!;
    expect(section.tagName).toBe('SECTION');
    expect(section).not.toHaveAttribute('role', 'dialog');
    expect(section).not.toHaveAttribute('aria-modal');
    expect(fetchMock).toHaveBeenCalledWith(WHATS_NEW_URL, expect.anything());
    // Open card → no pill.
    expect(pill()).toBeNull();
  });

  it('Got it hides the item and persists to localStorage', async () => {
    const user = userEvent.setup();
    renderWhatsNew();
    const row = await screen.findByTestId('whats-new-item-bitcoin-buildup-usdc');
    await user.click(within(row).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByTestId('whats-new-item-bitcoin-buildup-usdc')).toBeNull();
    expect(screen.getByTestId('whats-new-item-antimatter-boost')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(WHATS_NEW_ACKED_KEY)!)).toEqual(['bitcoin-buildup-usdc']);
  });

  it('CTA acknowledges the item and navigates to its path', async () => {
    const user = userEvent.setup();
    renderWhatsNew();
    const row = await screen.findByTestId('whats-new-item-bitcoin-buildup-usdc');
    expect(screen.getByTestId('location')).toHaveTextContent('/');
    await user.click(within(row).getByRole('button', { name: 'Buy with USDC' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/nft');
    expect(JSON.parse(localStorage.getItem(WHATS_NEW_ACKED_KEY)!)).toEqual(['bitcoin-buildup-usdc']);
    expect(screen.queryByTestId('whats-new-item-bitcoin-buildup-usdc')).toBeNull();

    const antimatter = screen.getByTestId('whats-new-item-antimatter-boost');
    await user.click(within(antimatter).getByRole('button', { name: 'Open Stake' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/staking');
  });

  it('Dismiss all hides everything, including the pill', async () => {
    const user = userEvent.setup();
    renderWhatsNew();
    await screen.findByText('Antimatter now has a boost');
    await user.click(screen.getByRole('button', { name: 'Dismiss all' }));
    expect(card()).toBeNull();
    expect(pill()).toBeNull();
    expect(JSON.parse(localStorage.getItem(WHATS_NEW_ACKED_KEY)!).sort()).toEqual([...SEED_IDS].sort());
  });

  it('X hides the card and shows the pill; a new visit shows the card again', async () => {
    const user = userEvent.setup();
    const view = renderWhatsNew();
    await screen.findByText('Antimatter now has a boost');
    await user.click(screen.getByRole('button', { name: 'Hide until next visit' }));
    expect(card()).toBeNull();
    expect(pill()).toHaveTextContent('2');
    expect(sessionStorage.getItem(WHATS_NEW_SNOOZED_KEY)).toBe('1');

    // Same visit (sessionStorage kept): still snoozed after a remount.
    view.unmount();
    const sameVisit = renderWhatsNew();
    await waitFor(() => expect(pill()).not.toBeNull());
    expect(card()).toBeNull();

    // New visit: sessionStorage cleared → card is back.
    sameVisit.unmount();
    sessionStorage.clear();
    renderWhatsNew();
    expect(await screen.findByText('Antimatter now has a boost')).toBeInTheDocument();
    expect(pill()).toBeNull();
  });

  it('Remind me later snoozes, and the pill reopens the card and clears the snooze', async () => {
    const user = userEvent.setup();
    renderWhatsNew();
    await screen.findByText('Antimatter now has a boost');
    await user.click(screen.getByRole('button', { name: 'Remind me later' }));
    expect(card()).toBeNull();
    await user.click(pill()!);
    expect(card()).not.toBeNull();
    expect(pill()).toBeNull();
    expect(sessionStorage.getItem(WHATS_NEW_SNOOZED_KEY)).toBeNull();
  });

  it('renders nothing when every item is already acknowledged', async () => {
    localStorage.setItem(WHATS_NEW_ACKED_KEY, JSON.stringify(SEED_IDS));
    renderWhatsNew();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(card()).toBeNull();
    expect(pill()).toBeNull();
  });

  it('renders nothing when the fetch fails', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    renderWhatsNew();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(card()).toBeNull();
    expect(pill()).toBeNull();
  });

  it('renders nothing on a 404 or a non-array body', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, { ok: false, status: 404 }));
    const a = renderWhatsNew();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(card()).toBeNull();
    a.unmount();

    fetchMock.mockResolvedValue(jsonResponse({ items: SEED }));
    renderWhatsNew();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(card()).toBeNull();
  });

  it('renders an item with an external href without a CTA button', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse([
        {
          id: 'external',
          title: 'External link item',
          body: 'Body',
          cta: { label: 'Leave the site', href: 'https://evil.example' },
          publishedAt: '2026-12-01',
          maxAgeDays: 60,
        },
        {
          id: 'js',
          title: 'Script link item',
          body: 'Body',
          cta: { label: 'Run script', href: 'javascript:alert(1)' },
          publishedAt: '2026-12-01',
          maxAgeDays: 60,
        },
      ]),
    );
    renderWhatsNew();
    const row = await screen.findByTestId('whats-new-item-external');
    expect(within(row).queryByRole('button', { name: 'Leave the site' })).toBeNull();
    expect(within(row).getByRole('button', { name: 'Got it' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run script' })).toBeNull();
  });

  it('is suppressed during maintenance', async () => {
    renderWhatsNew({ maintenance: true });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(card()).toBeNull();
    expect(pill()).toBeNull();
  });

  it('waits for the disclaimer to be acknowledged before appearing', async () => {
    localStorage.removeItem(DISCLAIMER_ACKNOWLEDGED_KEY);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWhatsNew();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    expect(card()).toBeNull();
    expect(pill()).toBeNull();

    // DisclaimerModal writes its flag in the same tab (no storage event); the provider polls.
    localStorage.setItem(DISCLAIMER_ACKNOWLEDGED_KEY, 'true');
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    expect(await screen.findByText('Antimatter now has a boost')).toBeInTheDocument();
  });
});

describe('what\'s-new wallet isolation', () => {
  // Every module the card, pill and provider can reach. A CTA is navigation only, so none of
  // them may import wallet, chain or contract code.
  const files = [
    ...readdirSync(__dirname)
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => resolve(__dirname, f)),
    resolve(__dirname, '../../hooks/useWhatsNew.ts'),
  ];

  it('covers the expected modules', () => {
    const names = files.map((f) => f.split('/').pop()).sort();
    expect(names).toEqual(
      ['WhatsNewCard.tsx', 'WhatsNewPill.tsx', 'WhatsNewProvider.tsx', 'useWhatsNew.ts', 'whatsNewContext.ts', 'whatsNewLogic.ts'].sort(),
    );
  });

  it.each(files)('%s imports nothing from wagmi, viem, RainbowKit or contract hooks', (file) => {
    const src = readFileSync(file, 'utf8');
    const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g), ...src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map(
      (m) => m[1],
    );
    expect(imports.length).toBeGreaterThan(0);
    const allowed = [
      'react',
      'react-router-dom',
      '@tanstack/react-query',
      '../../config/maintenance',
      '../../utils/logger',
      '../utils/logger',
      '../../hooks/useWhatsNew',
      '../components/whatsNew/whatsNewLogic',
      './whatsNewLogic',
      './whatsNewContext',
    ];
    for (const spec of imports) {
      expect(spec).not.toMatch(/wagmi|viem|rainbow|contract|wallet|ethers/i);
      expect(allowed).toContain(spec);
    }
  });
});
