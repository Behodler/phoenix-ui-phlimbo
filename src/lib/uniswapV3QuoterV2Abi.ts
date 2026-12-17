// Minimal Uniswap V3 QuoterV2 ABI — only quoteExactInputSingle, used to preview
// the Bitcoin Buildup accumulator's USDC -> WBTC buy. QuoterV2 is Uniswap's own
// contract (book key `UniswapV3QuoterV2`), so its ABI is not shipped in
// @behodler/phase2-wagmi-hooks.
//
// On chain the function is NOT view: it simulates the swap and reverts
// internally to return the result. It is declared `view` here on purpose so
// wagmi's useReadContract issues a plain eth_call (never a transaction).
export const uniswapV3QuoterV2Abi = [
  {
    type: 'function',
    stateMutability: 'view',
    name: 'quoteExactInputSingle',
    inputs: [
      {
        name: 'params',
        type: 'tuple',
        components: [
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'amountIn', type: 'uint256' },
          { name: 'fee', type: 'uint24' },
          { name: 'sqrtPriceLimitX96', type: 'uint160' },
        ],
      },
    ],
    outputs: [
      { name: 'amountOut', type: 'uint256' },
      { name: 'sqrtPriceX96After', type: 'uint160' },
      { name: 'initializedTicksCrossed', type: 'uint32' },
      { name: 'gasEstimate', type: 'uint256' },
    ],
  },
] as const;
