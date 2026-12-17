import { formatUnits } from 'viem';

/**
 * Format a raw LP (UniV2 pair, 18 decimals) balance for display. LP amounts
 * span a wide magnitude range, so show up to 6 significant fractional digits
 * and flag dust rather than rounding a non-zero balance down to 0.00.
 */
export const fmtLp = (value: bigint): string => {
  const n = Number(formatUnits(value, 18));
  if (n === 0) return '0';
  if (n < 0.000001) return '<0.000001';
  return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
};
