/**
 * EarningBuyOrders ABI (the subset the Market tab's "Buy orders" mode uses).
 *
 * Copied from the compiled `stable-staker/src/EarningBuyOrders.sol`, because
 * `@behodler/phase2-wagmi-hooks` does not export it yet. Replace with the
 * package export once a release ships it.
 */
export const earningBuyOrdersAbi = [
  { type: 'function', name: 'place', stateMutability: 'nonpayable', inputs: [{ name: 'tick', type: 'uint8' }, { name: 'amount', type: 'uint256' }], outputs: [{ name: 'generation', type: 'uint32' }] },
  { type: 'function', name: 'cancel', stateMutability: 'nonpayable', inputs: [{ name: 'tick', type: 'uint8' }, { name: 'generation', type: 'uint32' }, { name: 'amount', type: 'uint256' }], outputs: [{ name: 'received', type: 'uint256' }] },
  { type: 'function', name: 'collect', stateMutability: 'nonpayable', inputs: [{ name: 'tick', type: 'uint8' }, { name: 'generation', type: 'uint32' }], outputs: [{ name: 'phUSDOut', type: 'uint256' }, { name: 'amOut', type: 'uint256' }] },
  { type: 'function', name: 'fill', stateMutability: 'nonpayable', inputs: [{ name: 'maxBooks', type: 'uint256' }], outputs: [{ name: 'spent', type: 'uint256' }, { name: 'keeperFee', type: 'uint256' }] },
  { type: 'function', name: 'fillable', stateMutability: 'view', inputs: [{ name: 'tick', type: 'uint8' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'depth', stateMutability: 'view', inputs: [], outputs: [{ name: 'stableAtTick', type: 'uint256[]' }] },
  { type: 'function', name: 'ordersOf', stateMutability: 'view', inputs: [{ name: 'user', type: 'address' }], outputs: [{ name: 'list', type: 'tuple[]', components: [{ name: 'tick', type: 'uint8' }, { name: 'generation', type: 'uint32' }, { name: 'stableLeft', type: 'uint256' }, { name: 'phUSD', type: 'uint256' }, { name: 'antimatter', type: 'uint256' }] }] },
  { type: 'function', name: 'totalPrincipal', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'totalCap', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'closed', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'keeperFeeBps', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'conversionCostBps', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'MIN_ORDER', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
] as const;
