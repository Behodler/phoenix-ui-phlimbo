import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import seedRaw from '../../docs/faq-data.seed.json?raw';
import type { Tab } from '../types/vault';
import { PATH_TO_TAB, TAB_TO_PATH, DEFAULT_PATH } from '../lib/tabRoutes';
import { getFaqKeyForTab } from '../lib/faqKeys';
import TabNavigation from '../components/ui/TabNavigation';
import FAQ from '../components/vault/FAQ';

// ---------------------------------------------------------------------------
// FAQ ↔ route wiring (story 113).
//
// VaultPage pulls in wagmi, contexts and on-chain hooks, none of which matter here. This stub
// mirrors exactly the VaultPage pieces the FAQ depends on: `activeTab` initialised from
// PATH_TO_TAB, the location.pathname → activeTab sync effect, the tab-click handler that
// navigates, and `faqComponent = getFaqKeyForTab(activeTab)`. It renders the real
// TabNavigation and the real FAQ panel (fed the seed through a mocked fetch).
// ---------------------------------------------------------------------------

const TABS: readonly Tab[] = ['Mint', 'Yield Funnel', 'Stake', 'Market', 'NFT', 'Forge', 'Stats', 'Admin'];

function VaultPageFaqStub() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<Tab>(() => PATH_TO_TAB[location.pathname] ?? 'Mint');

  useEffect(() => {
    const tabFromUrl = PATH_TO_TAB[location.pathname];
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const faqComponent = getFaqKeyForTab(activeTab);

  return (
    <div>
      <TabNavigation
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          const targetPath = TAB_TO_PATH[tab] ?? DEFAULT_PATH;
          if (targetPath !== location.pathname) navigate(targetPath, { replace: false });
        }}
      />
      <button onClick={() => navigate(-1)}>Browser Back</button>
      <button onClick={() => navigate(1)}>Browser Forward</button>
      <div data-testid="pathname">{location.pathname}</div>
      <FAQ componentName={faqComponent} />
    </div>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {['/', '/stake', '/staking', '/nft', '/forge', '/stats'].map((p) => (
          <Route key={p} path={p} element={<VaultPageFaqStub />} />
        ))}
      </Routes>
    </MemoryRouter>
  );
}

/** The FAQ subtitle, once the (mocked) fetch has resolved. */
const subtitle = (label: string) => screen.findByText(`Common questions about ${label}`);

describe('FAQ follows the active tab (story 113)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => JSON.parse(seedRaw) }))
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['/', 'Mint'],
    ['/nft', 'NFT'],
    ['/forge', 'Forge'],
    ['/staking', 'Stake'],
    ['/stats', 'Stats'],
  ])('initial load / deep link on %s shows the %s FAQ', async (path, label) => {
    renderAt(path);
    expect(await subtitle(label)).toBeInTheDocument();
    expect(screen.queryAllByText(/^Common questions about /)).toHaveLength(1);
  });

  it('tab clicks switch the FAQ, including Stake, Stats and Yield Funnel', async () => {
    const user = userEvent.setup();
    renderAt('/');
    expect(await subtitle('Mint')).toBeInTheDocument();

    for (const label of ['Yield Funnel', 'Stake', 'Market', 'NFT', 'Forge', 'Stats'] as const) {
      await user.click(screen.getByRole('button', { name: label }));
      expect(await subtitle(label)).toBeInTheDocument();
    }
  });

  it('a tab with no FAQ group (Admin) hides the panel', async () => {
    const user = userEvent.setup();
    renderAt('/');
    expect(await subtitle('Mint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Admin' }));
    expect(screen.queryByText(/^Common questions about /)).not.toBeInTheDocument();
  });

  it('browser back/forward moves the FAQ with the route', async () => {
    const user = userEvent.setup();
    renderAt('/nft');
    expect(await subtitle('NFT')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stats' }));
    expect(await subtitle('Stats')).toBeInTheDocument();
    expect(screen.getByTestId('pathname').textContent).toBe('/stats');

    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Browser Back' }));
    });
    expect(screen.getByTestId('pathname').textContent).toBe('/nft');
    expect(await subtitle('NFT')).toBeInTheDocument();

    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Browser Forward' }));
    });
    expect(screen.getByTestId('pathname').textContent).toBe('/stats');
    expect(await subtitle('Stats')).toBeInTheDocument();
  });
});
