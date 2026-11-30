import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import type { Tab } from '../types/vault';
import { PATH_TO_TAB, TAB_TO_PATH, DEFAULT_PATH } from '../lib/tabRoutes';
import { getVaultTabs } from '../lib/vaultTabs';

// ---------------------------------------------------------------------------
// Mock VaultPage with a lightweight stand-in.
//
// VaultPage depends on wagmi, multiple React contexts, and on-chain hooks —
// none of which are relevant to verifying the routing wiring. This stand-in
// mirrors VaultPage's URL ↔ tab contract:
//   - initial `activeTab` is derived from `location.pathname` via PATH_TO_TAB
//   - a `location.pathname` effect syncs the URL back into `activeTab`
//   - tab clicks call `navigate(TAB_TO_PATH[tab] ?? DEFAULT_PATH)`
//
// It renders the active tab name as a heading so route → tab can be asserted
// via screen.getByRole('heading'). The actual VaultPage tab-content switch
// is unchanged by this story; what we are testing is the routing layer.
// ---------------------------------------------------------------------------

const TAB_HEADING: Record<Tab, string> = {
  Mint: 'Mint Tab',
  'Yield Funnel': 'Yield Funnel Tab',
  Stake: 'Stake Tab',
  'Testnet Faucet': 'Faucet Tab',
  Market: 'Market Tab',
  NFT: 'NFT Tab',
  Forge: 'Forge',
  Stats: 'Stats',
  Admin: 'Admin Tab',
};

function VaultPageStub() {
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<Tab>(
    () => PATH_TO_TAB[location.pathname] ?? 'Mint'
  );

  useEffect(() => {
    const tabFromUrl = PATH_TO_TAB[location.pathname];
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleTabClick = (tab: Tab) => {
    setActiveTab(tab);
    const targetPath = TAB_TO_PATH[tab] ?? DEFAULT_PATH;
    if (targetPath !== location.pathname) {
      navigate(targetPath, { replace: false });
    }
  };

  return (
    <div>
      <h1>{TAB_HEADING[activeTab]}</h1>
      <div data-testid="current-pathname">{location.pathname}</div>
      <nav>
        <button onClick={() => handleTabClick('Mint')}>Mint Nav</button>
        <button onClick={() => handleTabClick('Stake')}>Stake Nav</button>
        <button onClick={() => handleTabClick('NFT')}>NFT Nav</button>
        <button onClick={() => handleTabClick('Forge')}>Forge Nav</button>
        <button onClick={() => handleTabClick('Stats')}>Stats Nav</button>
      </nav>
    </div>
  );
}

vi.mock('./VaultPage', () => ({
  default: VaultPageStub,
}));

// Subtree mirroring the App.tsx <Routes> block. We deliberately do NOT render
// the full <App /> because App wraps in BrowserRouter which can't be nested
// inside MemoryRouter, and because App also pulls in providers (ToastProvider,
// DisclaimerModal, etc.) that are unrelated to the routing assertion.
function AppRoutesSubtree() {
  return (
    <Routes>
      <Route path="/" element={<VaultPageStub />} />
      <Route path="/stake" element={<VaultPageStub />} />
      <Route path="/staking" element={<VaultPageStub />} />
      <Route path="/nft" element={<VaultPageStub />} />
      <Route path="/forge" element={<VaultPageStub />} />
      <Route path="/stats" element={<VaultPageStub />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

describe('VaultPage routing (Story 066)', () => {
  it('renders Mint tab at /', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Mint Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/');
  });

  it('renders Stake tab at /staking (repointed from Deposit, DeFi Llama link target)', () => {
    render(
      <MemoryRouter initialEntries={['/staking']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Stake Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/staking');
  });

  it('renders Stake tab at /stake (canonical path)', () => {
    render(
      <MemoryRouter initialEntries={['/stake']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Stake Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/stake');
  });

  it('clicking the Stake tab navigates to the canonical /staking path (story 069)', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Stake Nav' }));

    expect(screen.getByRole('heading', { name: 'Stake Tab' })).toBeInTheDocument();
    // Canonical flipped from /stake → /staking (DeFi Llama deep-link target).
    expect(screen.getByTestId('current-pathname').textContent).toBe('/staking');
  });

  it('renders NFT tab at /nft', () => {
    render(
      <MemoryRouter initialEntries={['/nft']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'NFT Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/nft');
  });

  it('redirects /bogus to / and renders Mint', () => {
    render(
      <MemoryRouter initialEntries={['/bogus']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Mint Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/');
  });

  it('clicking the NFT tab from /staking updates location.pathname to /nft', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/staking']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    // Start on Stake at /staking (repointed)
    expect(screen.getByRole('heading', { name: 'Stake Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/staking');

    await user.click(screen.getByRole('button', { name: 'NFT Nav' }));

    expect(screen.getByRole('heading', { name: 'NFT Tab' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/nft');
  });
});

describe('Market tab visibility and routing (Uniswap V2 market)', () => {
  const ANVIL = { isMounted: true, isMainnet: false, isLocal: true, isSepolia: false } as const;
  const SEPOLIA = { isMounted: true, isMainnet: false, isLocal: false, isSepolia: true } as const;
  const MAINNET = { isMounted: true, isMainnet: true, isLocal: false, isSepolia: false } as const;

  it.each([
    ['Anvil', ANVIL, false],
    ['Anvil', ANVIL, true],
    ['Sepolia', SEPOLIA, false],
    ['Sepolia', SEPOLIA, true],
    ['mainnet', MAINNET, false],
    ['mainnet', MAINNET, true],
  ])('is shown once on %s (admin: %s), right before NFT', (_name, flags, hasAdminAccess) => {
    const tabs = getVaultTabs({ ...flags, hasAdminAccess });
    expect(tabs.filter((t) => t === 'Market')).toHaveLength(1);
    expect(tabs.indexOf('Market')).toBe(tabs.indexOf('NFT') - 1);
  });

  it('is excluded from the pre-mount tab list', () => {
    expect(getVaultTabs({ isMounted: false, isMainnet: false, isLocal: true, isSepolia: false, hasAdminAccess: true })).toEqual(['Mint', 'Stake', 'Yield Funnel']);
  });

  it('has no URL route of its own (falls back to /)', () => {
    expect(TAB_TO_PATH['Market']).toBeUndefined();
    expect(Object.values(PATH_TO_TAB)).not.toContain('Market');
    expect(TAB_TO_PATH['Market'] ?? DEFAULT_PATH).toBe('/');
  });
});

describe('Forge tab visibility and routing (story 088)', () => {
  const ANVIL = { isMounted: true, isMainnet: false, isLocal: true, isSepolia: false } as const;
  const SEPOLIA = { isMounted: true, isMainnet: false, isLocal: false, isSepolia: true } as const;
  const MAINNET = { isMounted: true, isMainnet: true, isLocal: false, isSepolia: false } as const;

  it('deep-links /forge to the Forge tab', () => {
    render(
      <MemoryRouter initialEntries={['/forge']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Forge' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/forge');
  });

  it('clicking the Forge tab navigates to /forge', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Forge Nav' }));

    expect(screen.getByRole('heading', { name: 'Forge' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/forge');
  });

  it('maps /forge <-> Forge in both route tables', () => {
    expect(PATH_TO_TAB['/forge']).toBe('Forge');
    expect(TAB_TO_PATH['Forge']).toBe('/forge');
  });

  it.each([
    ['Anvil', ANVIL, false],
    ['Anvil', ANVIL, true],
    ['Sepolia', SEPOLIA, false],
    ['Sepolia', SEPOLIA, true],
    ['mainnet', MAINNET, false],
    ['mainnet', MAINNET, true],
  ])('is shown once on %s (admin: %s), directly after NFT and before Admin', (_name, flags, hasAdminAccess) => {
    const tabs = getVaultTabs({ ...flags, hasAdminAccess });
    expect(tabs.filter((t) => t === 'Forge')).toHaveLength(1);
    expect(tabs.indexOf('Forge')).toBe(tabs.indexOf('NFT') + 1);
    if (hasAdminAccess) {
      expect(tabs.indexOf('Forge')).toBeLessThan(tabs.indexOf('Admin'));
    } else {
      expect(tabs).not.toContain('Admin');
    }
  });

  it('is excluded from the pre-mount tab list', () => {
    expect(getVaultTabs({ isMounted: false, isMainnet: false, isLocal: true, isSepolia: false, hasAdminAccess: true })).not.toContain('Forge');
  });
});

describe('Stats tab visibility and routing (TVL tracker)', () => {
  const ANVIL = { isMounted: true, isMainnet: false, isLocal: true, isSepolia: false } as const;
  const MAINNET = { isMounted: true, isMainnet: true, isLocal: false, isSepolia: false } as const;

  it('deep-links /stats to the Stats tab', () => {
    render(
      <MemoryRouter initialEntries={['/stats']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Stats' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/stats');
  });

  it('clicking the Stats tab navigates to /stats', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutesSubtree />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Stats Nav' }));

    expect(screen.getByRole('heading', { name: 'Stats' })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname').textContent).toBe('/stats');
  });

  it('maps /stats <-> Stats in both route tables', () => {
    expect(PATH_TO_TAB['/stats']).toBe('Stats');
    expect(TAB_TO_PATH['Stats']).toBe('/stats');
  });

  it.each([
    ['Anvil', ANVIL, false],
    ['Anvil', ANVIL, true],
    ['mainnet', MAINNET, false],
    ['mainnet', MAINNET, true],
  ])('is shown once on %s (admin: %s), directly after Forge, with Admin last', (_name, flags, hasAdminAccess) => {
    const tabs = getVaultTabs({ ...flags, hasAdminAccess });
    expect(tabs.filter((t) => t === 'Stats')).toHaveLength(1);
    expect(tabs.indexOf('Stats')).toBe(tabs.indexOf('Forge') + 1);
    if (hasAdminAccess) expect(tabs.at(-1)).toBe('Admin');
  });

  it('is excluded from the pre-mount tab list', () => {
    expect(getVaultTabs({ isMounted: false, isMainnet: true, isLocal: false, isSepolia: false, hasAdminAccess: false })).not.toContain('Stats');
  });
});
