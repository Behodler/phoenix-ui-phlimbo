import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NFTListMintModal from './NFTListMintModal';
import { nftStaticConfig, resolveNftStaticConfig, type NFTData } from '../../data/nftMockData';

const ACCUMULATOR = '0x7a2088a1bFc9d81c55368AE168C2C02570cB814F';
const ZERO = '0x0000000000000000000000000000000000000000';
const USDC = '0x00000000000000000000000000000000000000c6';
const WBTC = '0x00000000000000000000000000000000000000b7';
const NFT_MINTER = '0x00000000000000000000000000000000000000d1';
const WALLET = '0x00000000000000000000000000000000000000a1';

const WBTC_BATCH = '0x00000000000000000000000000000000000000e5';

const state = vi.hoisted(() => ({
  addresses: {} as Record<string, string>,
  batchAllowance: undefined as bigint | undefined,
  allowanceCalls: [] as unknown[][],
}));
const fns = vi.hoisted(() => ({ approve: vi.fn(), writeContractAsync: vi.fn(), addToast: vi.fn() }));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: WALLET }),
  useReadContract: () => ({ data: undefined }),
  useWriteContract: () => ({ writeContractAsync: fns.writeContractAsync }),
  useWaitForTransactionReceipt: () => ({ isSuccess: false }),
}));

vi.mock('../../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: state.addresses, nftPrimary: { NFTMinter: NFT_MINTER } }),
}));

vi.mock('../../hooks/useContractInteractions', () => ({
  useTokenAllowance: (...args: unknown[]) => {
    state.allowanceCalls.push(args);
    return { allowance: state.batchAllowance, refetch: vi.fn() };
  },
  useTokenApproval: () => ({ approve: fns.approve }),
}));

vi.mock('../ui/ToastProvider', () => ({
  useToast: () => ({ addToast: fns.addToast }),
}));

vi.mock('./NFTCard', () => ({
  default: ({ tokenAddress }: { tokenAddress?: string }) => <div data-testid="nft-card" data-token={tokenAddress} />,
}));

/** Bitcoin Buildup as NFTListTab merges it for the given address book. */
function bitcoinBuildup(addresses: Record<string, string>, overrides: Partial<NFTData> = {}): NFTData {
  const config = resolveNftStaticConfig(nftStaticConfig.find((c) => c.id === 4)!, addresses);
  return {
    ...config,
    price: '10',
    balance: '100',
    nftBalance: 0,
    allowanceRaw: 0n,
    priceRaw: 10_000_000n,
    balanceRaw: 100_000_000n,
    growthBasisPoints: 2,
    dispatcherIndex: 5,
    ...overrides,
  };
}

function renderModal(nft: NFTData) {
  return render(
    <NFTListMintModal
      isOpen
      onClose={vi.fn()}
      nft={nft}
      price={1}
      onMintSuccess={vi.fn()}
      refetchMinterData={vi.fn()}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.batchAllowance = undefined;
  state.allowanceCalls = [];
  fns.approve.mockResolvedValue('0xabc');
  fns.writeContractAsync.mockResolvedValue('0xdef');
});

describe('NFTListMintModal — Bitcoin Buildup payment token', () => {
  it('approves USDC to the NFTMinter when UsdcToWbtcAccumulator is live', async () => {
    state.addresses = { USDC, WBTC, UsdcToWbtcAccumulator: ACCUMULATOR };
    renderModal(bitcoinBuildup(state.addresses));

    expect(screen.getByTestId('nft-card').dataset.token).toBe(USDC);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fns.approve).toHaveBeenCalledWith(USDC, NFT_MINTER));
  });

  it('keeps approving WBTC while UsdcToWbtcAccumulator is the zero address', async () => {
    state.addresses = { USDC, WBTC, UsdcToWbtcAccumulator: ZERO };
    renderModal(bitcoinBuildup(state.addresses));

    expect(screen.getByTestId('nft-card').dataset.token).toBe(WBTC);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fns.approve).toHaveBeenCalledWith(WBTC, NFT_MINTER));
  });

  it('single-mints dispatcher index 5 once approved, with a USDC balance guard', async () => {
    state.addresses = { USDC, WBTC, UsdcToWbtcAccumulator: ACCUMULATOR };
    const nft = bitcoinBuildup(state.addresses, { allowanceRaw: 10_000_000n });
    renderModal(nft);

    fireEvent.click(screen.getByRole('button', { name: 'Mint' }));
    await waitFor(() => expect(fns.writeContractAsync).toHaveBeenCalledTimes(1));
    const call = fns.writeContractAsync.mock.calls[0][0];
    expect(call.address).toBe(NFT_MINTER);
    expect(call.functionName).toBe('mint');
    expect(call.args).toEqual([5n, WALLET]);
  });

  it('labels an insufficient balance as USDC on the live path', () => {
    state.addresses = { USDC, WBTC, UsdcToWbtcAccumulator: ACCUMULATOR };
    renderModal(bitcoinBuildup(state.addresses, { allowanceRaw: 10_000_000n, balanceRaw: 1n }));
    expect(screen.getByRole('button', { name: 'Insufficient USDC Balance' })).toBeDisabled();
  });
});

describe('NFTListMintModal — Bitcoin Buildup batch mint (WbtcBatchNFTMinter)', () => {
  const live = () => ({ USDC, WBTC, UsdcToWbtcAccumulator: ACCUMULATOR, WbtcBatchNFTMinter: WBTC_BATCH });

  it('approves USDC (6 dp amount) to the WbtcBatchNFTMinter, not the NFTMinter', async () => {
    state.addresses = live();
    renderModal(bitcoinBuildup(state.addresses));

    // The batch allowance is read for (wallet, WbtcBatchNFTMinter, USDC).
    expect(state.allowanceCalls.at(-1)).toEqual([WALLET, WBTC_BATCH, USDC]);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    // Count defaults to 1, so the approval is exactly one 10 USDC (10_000_000 raw) mint.
    await waitFor(() => expect(fns.approve).toHaveBeenCalledWith(USDC, WBTC_BATCH, 10_000_000n));
  });

  it('batch-mints through batchNftMinterAbi.batchMint with a scalar zero minReward', async () => {
    state.addresses = live();
    state.batchAllowance = 10n ** 12n;
    renderModal(bitcoinBuildup(state.addresses));

    fireEvent.click(screen.getByRole('button', { name: 'Mint' }));
    await waitFor(() => expect(fns.writeContractAsync).toHaveBeenCalledTimes(1));
    const call = fns.writeContractAsync.mock.calls[0][0];
    expect(call.address).toBe(WBTC_BATCH);
    expect(call.functionName).toBe('batchMint');
    expect(call.args).toEqual([1n, WALLET, 10_000_000n, 0n]);
    // Single-token ABI: the 4th input is a scalar uint256, not a uint256[].
    const fn = (call.abi as { type: string; name?: string; inputs?: { type: string }[] }[]).find(
      (x) => x.type === 'function' && x.name === 'batchMint',
    )!;
    expect(fn.inputs!.map((i) => i.type)).toEqual(['uint256', 'address', 'uint256', 'uint256']);
  });

  it('falls back to single mint while the WbtcBatchNFTMinter book entry is zero', async () => {
    state.addresses = { ...live(), WbtcBatchNFTMinter: ZERO };
    renderModal(bitcoinBuildup(state.addresses));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fns.approve).toHaveBeenCalledWith(USDC, NFT_MINTER));
  });

  it('never batches while index 5 is still the WBTC-paid GatherWBTC', async () => {
    state.addresses = { ...live(), UsdcToWbtcAccumulator: ZERO };
    renderModal(bitcoinBuildup(state.addresses));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(fns.approve).toHaveBeenCalledWith(WBTC, NFT_MINTER));
  });
});
