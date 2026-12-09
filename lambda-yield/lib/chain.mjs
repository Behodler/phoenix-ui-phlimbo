// viem-backed chain adapter for runIndexer. Shared by index.mjs (Lambda) and
// scripts/dry-run.mjs (local read-only check), so it imports no AWS SDK.
import { BaseError, ContractFunctionRevertedError } from 'viem';
import { STRATEGY_NOT_REGISTERED_SELECTOR, SYA, SYA_ABI } from './config.mjs';

/** True when `err` is the SYA's StrategyNotRegistered revert (decoded or by selector). */
export function isNotRegistered(err) {
  if (!(err instanceof BaseError)) return false;
  const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
  if (!revert) return false;
  return revert.data?.errorName === 'StrategyNotRegistered' || revert.signature === STRATEGY_NOT_REGISTERED_SELECTOR;
}

export function makeChain(client) {
  return {
    async finalizedBlock() {
      const b = await client.getBlock({ blockTag: 'finalized' });
      return Number(b.number);
    },
    getLogs({ address, event, fromBlock, toBlock }) {
      return client.getLogs({ address, event, fromBlock: BigInt(fromBlock), toBlock: BigInt(toBlock), strict: true });
    },
    async blockTimestamp(n) {
      const b = await client.getBlock({ blockNumber: BigInt(n) });
      return Number(b.timestamp);
    },
    yieldStrategies(block) {
      return client.readContract({ address: SYA.address, abi: SYA_ABI, functionName: 'getYieldStrategies', blockNumber: BigInt(block) });
    },
    async getYield(strategy, block) {
      try {
        return await client.readContract({
          address: SYA.address,
          abi: SYA_ABI,
          functionName: 'getYield',
          args: [strategy],
          blockNumber: BigInt(block),
        });
      } catch (err) {
        if (isNotRegistered(err)) return null;
        throw err;
      }
    },
  };
}
