import { useState, useMemo, useEffect } from 'react';
import { useToast } from '../ui/ToastProvider';
import SegmentedControl from '../ui/SegmentedControl';
import { nftStaticConfig, resolveNftPaymentToken, resolveNftStaticConfig } from '../../data/nftMockData';
import type { NFTData } from '../../data/nftMockData';
import { useNFTPrices } from '../../hooks/useNFTPrices';
import { useMinterPageView, type TokenMintData } from '../../hooks/useMinterPageView';
import NFTListItem from './NFTListItem';
import NFTListMintModal from './NFTListMintModal';
import StakingSurfaceMock from './stakeMock/StakingSurfaceMock';
import WhaleMockPanel from './whaleMock/WhaleMockPanel';
import StepLockPanel from './stepLock/StepLockPanel';
import { useContractAddresses } from '../../contexts/ContractAddressContext';
import { liveAddress } from '../../lib/liveAddress';
import RecentBatchMints from './history/RecentBatchMints';
import FeaturedProjectBanner from './featuredProject/FeaturedProjectBanner';

export type NFTSubTab = 'mint' | 'stake' | 'whale-discount';

interface NFTListTabProps {
  subTab: NFTSubTab;
  onSubTabChange: (subTab: NFTSubTab) => void;
  /** Owner of PhlimboV3 or an allowlisted admin; unlocks the Reservoir Ratchet staking row. */
  hasAdminAccess?: boolean;
}

export default function NFTListTab({
  subTab,
  onSubTabChange,
  hasAdminAccess = false,
}: NFTListTabProps) {
  const { addToast } = useToast();
  // The Step Lock panel shows for every user wherever StepLockGate is deployed.
  // Mainnet and Sepolia carry the zero address until the human's manual address
  // swap after the step-lock cutover, so that swap is what turns it on.
  const { addresses } = useContractAddresses();
  const stepLockLive = !!liveAddress(addresses?.StepLockGate);
  const [selectedNft, setSelectedNft] = useState<NFTData | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { prices } = useNFTPrices();
  const { data: minterData, isLoading, refetch: refetchMinterData } = useMinterPageView();

  // Merge static config with live contract data
  const nftDataList: NFTData[] = useMemo(() => {
    return nftStaticConfig.filter((c) => !c.hideFromMint).map((staticConfig) => {
      // Bitcoin Buildup's payment token depends on the address book (USDC once
      // the UsdcToWbtcAccumulator is live, WBTC before), so resolve it first.
      const config = resolveNftStaticConfig(staticConfig, addresses);
      // Index by prefix tolerantly: mock-only NFTs (e.g. USDC / Reservoir
      // Ratchet) have no on-chain MinterPageView field, so this resolves to
      // undefined and the defaults below apply.
      const tokenData = (minterData as unknown as Record<string, TokenMintData | undefined> | null | undefined)
        ?.[config.tokenPrefix];

      return {
        ...config,
        price: tokenData?.price ?? '0',
        balance: tokenData?.balance ?? '0',
        nftBalance: tokenData?.nftBalance ?? 0,
        allowanceRaw: tokenData?.allowanceRaw ?? 0n,
        priceRaw: tokenData?.priceRaw ?? 0n,
        balanceRaw: tokenData?.balanceRaw ?? 0n,
        decimals: config.decimals,
        growthBasisPoints: tokenData?.growthBasisPoints ?? 0,
        dispatcherIndex: tokenData?.dispatcherIndex ?? 0,
      };
    });
  }, [minterData, addresses]);

  // useNFTPrices key for a row's payment token (USDC for Bitcoin Buildup once
  // the accumulator is live, BTC before).
  const priceKeyOf = (prefix: string) => resolveNftPaymentToken(prefix, addresses).priceKey;

  // Sort by total dollar value ascending: price * USD price
  const sortedNfts = useMemo(() => {
    return [...nftDataList].sort((a, b) => {
      const priceKeyA = resolveNftPaymentToken(a.tokenPrefix, addresses).priceKey;
      const priceKeyB = resolveNftPaymentToken(b.tokenPrefix, addresses).priceKey;
      const aValue = parseFloat(a.price) * (prices[priceKeyA] ?? 0);
      const bValue = parseFloat(b.price) * (prices[priceKeyB] ?? 0);
      return aValue - bValue;
    });
  }, [nftDataList, prices, addresses]);

  // Keep selectedNft in sync with fresh minterData after refetch.
  // Without this, the modal holds a stale snapshot with old allowanceRaw/balanceRaw,
  // so the button never updates from "Approve" to "Mint" or reflects balance changes.
  useEffect(() => {
    if (selectedNft) {
      const updated = nftDataList.find((n) => n.id === selectedNft.id);
      if (updated && (updated.allowanceRaw !== selectedNft.allowanceRaw || updated.balanceRaw !== selectedNft.balanceRaw)) {
        setSelectedNft(updated);
      }
    }
  }, [nftDataList, selectedNft]);

  const handleMintClick = (nft: NFTData) => {
    // Mock-only NFTs (e.g. Reservoir Ratchet) are not deployed on-chain yet —
    // surface a "coming soon" toast rather than opening the mint modal.
    if (nft.comingSoon) {
      addToast({
        type: 'info',
        title: 'Coming soon',
        description: <><em>{nft.name}</em> minting goes live soon.</>,
      });
      return;
    }
    setSelectedNft(nft);
    setIsModalOpen(true);
  };

  const handleMintSuccess = (nft: NFTData) => {
    const actionVerb = nft.action.toLowerCase().includes('burnt')
      ? 'burnt'
      : nft.action.toLowerCase().includes('stockpiled')
        ? 'stockpiled'
        : 'contributed';

    addToast({
      type: 'success',
      title: 'NFT Minted!',
      description: <><em>{nft.name}</em> minted! {nft.tokenDisplayName} {actionVerb}!</>,
    });

    setIsModalOpen(false);
    setSelectedNft(null);
    // Refetch data to update balances
    refetchMinterData();
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedNft(null);
  };

  // Loading state
  if (isLoading) {
    return (
      <div className="p-6">
        <div className="bg-pxusd-teal-700 border border-pxusd-teal-500 rounded-lg p-4 mb-6">
          <h3 className="text-lg font-semibold text-pxusd-teal-300 mb-1">Mint an NFT to gain access to the yield funnel</h3>
          <p className="text-sm text-muted-foreground">Loading NFT data from contract...</p>
        </div>
        <div className="flex flex-col gap-2 max-w-4xl mx-auto">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-pxusd-teal-700 border border-pxusd-teal-600 rounded-lg px-4 h-14 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      {/* Sub-toggle header: Mint / Stake switch */}
      <div className="max-w-4xl mx-auto mb-4 flex flex-wrap items-center gap-3">
        <SegmentedControl
          ariaLabel="NFT surface"
          value={subTab}
          onChange={onSubTabChange}
          options={[
            { value: 'mint', label: 'Mint' },
            { value: 'stake', label: 'Stake' },
            { value: 'whale-discount', label: 'Whale Discount' },
          ]}
        />
      </div>

      {subTab === 'mint' ? (
        <>
          {/* Header */}
          <div className="bg-pxusd-teal-700 border border-pxusd-teal-500 rounded-lg p-4 mb-6">
            <h3 className="text-lg font-semibold text-pxusd-teal-300 mb-1">Mint an NFT to gain access to the yield funnel</h3>
            <p className="text-sm text-muted-foreground">
              Each NFT strengthens the ecosystem in a different way
            </p>
          </div>

          {/* Column Headings */}
          <div className="flex items-center px-4 py-2 text-[0.75rem] text-muted-foreground uppercase tracking-wider max-w-4xl mx-auto">
            <span className="w-10 flex-shrink-0" /> {/* image spacer */}
            <span className="flex-1 pl-3">Name</span>
            <span className="hidden sm:inline flex-1 pl-3">Action</span>
            <span className="w-[5rem] sm:w-[12rem] text-right pr-4">Price</span>
            <span className="flex-shrink-0 w-[4.5rem] text-center">Mint</span>
          </div>

          {/* NFT List */}
          <div className="flex flex-col gap-2 max-w-4xl mx-auto">
            {sortedNfts.map((nft) => {
              const priceKey = priceKeyOf(nft.tokenPrefix);
              return (
                <NFTListItem
                  key={nft.id}
                  nft={nft}
                  price={prices[priceKey] ?? null}
                  onMintClick={handleMintClick}
                />
              );
            })}
          </div>

          {/* Mint Modal */}
          <NFTListMintModal
            isOpen={isModalOpen}
            onClose={handleCloseModal}
            nft={selectedNft}
            price={selectedNft ? (prices[priceKeyOf(selectedNft.tokenPrefix)] ?? null) : null}
            onMintSuccess={handleMintSuccess}
            refetchMinterData={refetchMinterData}
          />
        </>
      ) : subTab === 'whale-discount' ? (
        // Open to every user. `lg:max-w-none` lets the panel fill the widened
        // desktop column instead of being re-capped at 4xl.
        <div className="max-w-4xl lg:max-w-none mx-auto">
          <WhaleMockPanel />
          {/* Step Lock (story 107). A sibling of the whale panel, not inside it, so it
              renders even while that panel shows its loading card. */}
          {stepLockLive && <StepLockPanel />}
          {/* Mainnet batch-mint history. Mounted beside the panel, not inside it, so it
              renders even while the panel shows its loading card. */}
          <div className="mt-3 rounded-lg border border-pxusd-teal-600 bg-pxusd-teal-800 px-4 pb-4 sm:px-5">
            <RecentBatchMints divider={false} />
          </div>
          {/* Promo for a project whose token is part of the nudge reward. */}
          <FeaturedProjectBanner />
        </div>
      ) : (
        <div className="max-w-4xl mx-auto">
          <StakingSurfaceMock addToast={addToast} hasAdminAccess={hasAdminAccess} />
        </div>
      )}
    </div>
  );
}
