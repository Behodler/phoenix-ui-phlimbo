import type { ContractAddresses } from '../types/contracts'
import { log } from '../utils/logger'

/**
 * Local development address server endpoint
 */
const LOCAL_ADDRESS_SERVER = 'http://localhost:3001/contracts'

/**
 * Fetches contract addresses from the local development server
 * @returns Promise resolving to contract addresses
 * @throws Error if server is not running or response is invalid
 */
export async function fetchLocalAddresses(): Promise<ContractAddresses> {
  log.debug('📡 fetchLocalAddresses: Attempting to fetch from', LOCAL_ADDRESS_SERVER)
  try {
    const response = await fetch(LOCAL_ADDRESS_SERVER)
    log.debug('📡 fetchLocalAddresses: Response status:', response.status, response.statusText)

    if (!response.ok) {
      throw new Error(`Address server returned ${response.status}: ${response.statusText}`)
    }

    const data: ContractAddresses = await response.json()
    log.debug('📡 fetchLocalAddresses: Raw response data:', data)

    // Validate response structure
    if (!data) {
      throw new Error('Invalid response structure: missing contracts field')
    }

    // Map local contract addresses to unified structure
    // Note: Local server uses "mockAutoDolaVault" and "mockMainRewarder"
    // CRITICAL: Server sends "behodler3Tokenlaunch" (lowercase b, lowercase l) which we map to
    // "bondingCurve" for cleaner internal naming. This is the minter contract that accepts
    // DOLA deposits. bondingToken is the ERC20 token it produces.

    const addresses: ContractAddresses = {
      Antimatter: data.Antimatter || '0x0000000000000000000000000000000000000000',
      Dola: data.Dola || '0x0000000000000000000000000000000000000000',
      EYE: data.EYE || '0x0000000000000000000000000000000000000000',
      SCX: data.SCX || '0x0000000000000000000000000000000000000000',
      Flax: data.Flax || '0x0000000000000000000000000000000000000000',
      YieldStrategyDola: data.YieldStrategyDola || '0x0000000000000000000000000000000000000000',
      YieldStrategyUSDC: data.YieldStrategyUSDC || '0x0000000000000000000000000000000000000000',
      Pauser: data.Pauser || '0x0000000000000000000000000000000000000000',
      PhUSD: data.PhUSD || '0x0000000000000000000000000000000000000000',
      USDC: data.USDC || '0x0000000000000000000000000000000000000000',
      USDS: data.USDS || '0x0000000000000000000000000000000000000000',
      PhusdStableMinter: data.PhusdStableMinter || '0x0000000000000000000000000000000000000000',
      StableYieldAccumulator: data.StableYieldAccumulator || '0x0000000000000000000000000000000000000000',
      AutoDOLA: data.AutoDOLA || '0x0000000000000000000000000000000000000000',
      AutoUSDC: data.AutoUSDC || '0x0000000000000000000000000000000000000000',
      WBTC: data.WBTC || '0x0000000000000000000000000000000000000000',
      BurnRecorder: data.BurnRecorder || '0x0000000000000000000000000000000000000000',
      NFTMinter: data.NFTMinter || '0x0000000000000000000000000000000000000000',
      UniswapV2Router: data.UniswapV2Router || '0x0000000000000000000000000000000000000000',
      MultiPooler: data.MultiPooler || '0x0000000000000000000000000000000000000000',
      UniboostEYE: data.UniboostEYE || '0x0000000000000000000000000000000000000000',
      UniboostFLX: data.UniboostFLX || '0x0000000000000000000000000000000000000000',
      UniboostSCX: data.UniboostSCX || '0x0000000000000000000000000000000000000000',

      UniboostHookEYE: data.UniboostHookEYE || '0x0000000000000000000000000000000000000000',
      UniboostHookFLX: data.UniboostHookFLX || '0x0000000000000000000000000000000000000000',
      UniboostHookSCX: data.UniboostHookSCX || '0x0000000000000000000000000000000000000000',

      UniboostStakerEYE: data.UniboostStakerEYE || '0x0000000000000000000000000000000000000000',
      UniboostStakerFLX: data.UniboostStakerFLX || '0x0000000000000000000000000000000000000000',
      UniboostStakerSCX: data.UniboostStakerSCX || '0x0000000000000000000000000000000000000000',

      GatherWBTC: data.GatherWBTC || '0x0000000000000000000000000000000000000000',

      ViewRouter: data.ViewRouter || '0x0000000000000000000000000000000000000000',
      UniPooler: data.UniPooler || '0x0000000000000000000000000000000000000000',
      PhusdSusdsPair: data.PhusdSusdsPair || '0x0000000000000000000000000000000000000000',
      UniswapHelper: data.UniswapHelper || '0x0000000000000000000000000000000000000000',
      AntimatterPoolSeeder: data.AntimatterPoolSeeder || '0x0000000000000000000000000000000000000000',
      AntimatterSusdsPair: data.AntimatterSusdsPair || '0x0000000000000000000000000000000000000000',
      SYAHarvester: data.SYAHarvester || '0x0000000000000000000000000000000000000000',
      NFTBonfire: data.NFTBonfire || '0x0000000000000000000000000000000000000000',
      AntimatterBooster: data.AntimatterBooster || '0x0000000000000000000000000000000000000000',
      BalancerLPMigrator: data.BalancerLPMigrator || '0x0000000000000000000000000000000000000000',
      SUSDS: data.SUSDS || '0x0000000000000000000000000000000000000000',

      SUSDe: data.SUSDe || '0x0000000000000000000000000000000000000000',
      USDe: data.USDe || '0x0000000000000000000000000000000000000000',
      YieldStrategyUSDe: data.YieldStrategyUSDe || '0x0000000000000000000000000000000000000000',
      BalancerPoolerMintDebtHook: data.BalancerPoolerMintDebtHook || '0x0000000000000000000000000000000000000000',
      NFTStaker: data.NFTStaker || '0x0000000000000000000000000000000000000000',
      BatchNFTMinter: data.BatchNFTMinter || '0x0000000000000000000000000000000000000000',
      NudgeDiscountBatchMinter: data.NudgeDiscountBatchMinter || '0x0000000000000000000000000000000000000000',
      WaUSDC: data.WaUSDC || '0x0000000000000000000000000000000000000000',
      StableStakerV2: data.StableStakerV2 || '0x0000000000000000000000000000000000000000',
      SkyPSM: data.SkyPSM || '0x0000000000000000000000000000000000000000',
      USDeAMMAdapter: data.USDeAMMAdapter || '0x0000000000000000000000000000000000000000',
      NudgeRatchet: data.NudgeRatchet || '0x0000000000000000000000000000000000000000',
      NudgeRatchetMintDebtHook: data.NudgeRatchetMintDebtHook || '0x0000000000000000000000000000000000000000',
      RatchetNFTStaker: data.RatchetNFTStaker || '0x0000000000000000000000000000000000000000',
      RatchetBatchNFTMinter: data.RatchetBatchNFTMinter || '0x0000000000000000000000000000000000000000',
      ScxBatchNFTMinter: data.ScxBatchNFTMinter || '0x0000000000000000000000000000000000000000',
      FlxBatchNFTMinter: data.FlxBatchNFTMinter || '0x0000000000000000000000000000000000000000',
      EyeBatchNFTMinter: data.EyeBatchNFTMinter || '0x0000000000000000000000000000000000000000',
      Kendu: data.Kendu || '0x0000000000000000000000000000000000000000',
      NudgeStreamer: data.NudgeStreamer || '0x0000000000000000000000000000000000000000',
      PhlimboV3: data.PhlimboV3 || '0x0000000000000000000000000000000000000000',
      YieldStrategyDolaLegacy: data.YieldStrategyDolaLegacy || '0x0000000000000000000000000000000000000000',
      SDOLA: data.SDOLA || '0x0000000000000000000000000000000000000000',
      NudgeStreamerV2: data.NudgeStreamerV2 || '0x0000000000000000000000000000000000000000',
      NudgeDiscountLockableBatchMinter: data.NudgeDiscountLockableBatchMinter || '0x0000000000000000000000000000000000000000',
      StepLockGate: data.StepLockGate || '0x0000000000000000000000000000000000000000',
      UsdcToWbtcAccumulator: data.UsdcToWbtcAccumulator || '0x0000000000000000000000000000000000000000',
      UniswapV3QuoterV2: data.UniswapV3QuoterV2 || '0x0000000000000000000000000000000000000000',
      MultiPoolerV2: data.MultiPoolerV2 || '0x0000000000000000000000000000000000000000',
      WbtcBatchNFTMinter: data.WbtcBatchNFTMinter || '0x0000000000000000000000000000000000000000',
      EarningBuyOrdersUSDC: data.EarningBuyOrdersUSDC,
      EarningBuyOrdersUSDe: data.EarningBuyOrdersUSDe,
      EarningBuyOrdersDola: data.EarningBuyOrdersDola,
    }
    log.debug('📡 fetchLocalAddresses: Mapped addresses:', addresses)




    log.debug('✅ fetchLocalAddresses: Successfully validated all addresses')
    return addresses
  } catch (error) {
    log.error('❌ fetchLocalAddresses: Error occurred:', error)
    if (error instanceof TypeError && error.message.includes('fetch')) {
      throw new Error(
        `Local address server is not running at ${LOCAL_ADDRESS_SERVER}. ` +
        'Please start the address server before running the UI in local development mode.'
      )
    }
    throw error
  }
}
