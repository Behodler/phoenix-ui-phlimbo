import { parseEther, zeroAddress } from 'viem';
import { useChainId, useEstimateFeesPerGas, useSimulateContract } from 'wagmi';
import { uniswapHelperAbi } from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../contexts/ContractAddressContext';
import { liveAddress } from '../lib/liveAddress';
import { REINVEST_GAS_UNITS } from '../lib/buyAndStake';
import { poolPrice, toNum, type PoolState } from '../lib/uniV2Math';

/** A small ETH amount, so the quote is not distorted by moving the phUSD pool itself. */
const PROBE_ETH = parseEther('0.01');
const REFETCH_MS = 60_000;

/**
 * Rough USD cost of a Reinvest at current gas prices, or null when either the
 * gas price or the ETH price is unknown. Mainnet only: test networks' gas is free.
 */
export function useReinvestGasUsd(pool: PoolState | undefined): number | null {
  const isMainnet = useChainId() === 1;
  const { addresses } = useContractAddresses();
  const helper = liveAddress(addresses?.UniswapHelper);

  const { data: fees } = useEstimateFeesPerGas({ query: { enabled: isMainnet, refetchInterval: REFETCH_MS } });
  // Nonpayable quote (it calls the V3 quoter), hence a simulation. Same source as the Market tab.
  const { data: probe } = useSimulateContract({
    address: helper, abi: uniswapHelperAbi, functionName: 'quoteETHToPhUSD', args: [PROBE_ETH], account: zeroAddress,
    query: { enabled: isMainnet && !!helper, refetchInterval: REFETCH_MS },
  });

  const phPrice = poolPrice(pool);
  if (!isMainnet || !fees?.maxFeePerGas || probe?.result === undefined || !(phPrice > 0)) return null;
  const ethUsd = (toNum(probe.result, 18) * phPrice) / 0.01;
  return toNum(REINVEST_GAS_UNITS * fees.maxFeePerGas, 18) * ethUsd;
}
