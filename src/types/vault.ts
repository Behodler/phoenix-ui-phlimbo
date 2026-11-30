// "Stake" is the public, contract-backed farm surface and the only farm tab.
// It renders the phUSD farm (PhlimboV3) above the three Antimatter stablecoin
// pools (StableStakerV2) — see src/components/vault/antimatter/. The earlier
// admin-only "Stake (mock)" design preview was promoted into this tab by story
// 082 and no longer exists as a separate surface.
//
// The literal "Stake" is load-bearing: /stake, /staking and /stake-v3 all map
// to it in src/lib/tabRoutes.ts, and /staking is DeFi Llama's outbound
// deep-link target. Do not rename it.
//
// "Market" is the Uniswap V2 phUSD/sUSDS market (src/components/vault/marketUni/).
// It replaced the Balancer market tab at the Balancer wind-down; it has no route
// of its own (lives at "/").
//
// "Stats" (src/components/vault/stats/) shows Phoenix TVL by category from the
// static /tvl.json the lambda-tvl Lambda publishes (see docs/TVL_DATA.md).
// "Forge" (src/components/vault/forge/) is a stack of one-transaction helper
// tools, deep-linkable at /forge. It sits after NFT.
export type Tab = "Mint" | "Yield Funnel" | "Stake" | "Testnet Faucet" | "Market" | "NFT" | "Forge" | "Stats" | "Admin";

export interface VaultFormData {
  amount: string;
  autoStake: boolean;
  slippageBps: number;
}

export interface VaultConstants {
  dolaToPhUSDRate: number;
}

export interface TokenInfo {
  name: string;
  balance: number;
  balanceUsd: number;
  icon: string;
  balanceRaw?: bigint; // Raw BigInt balance for precision-sensitive operations
}

export interface PositionInfo {
  value: number;
  valueUsd: number;
  isStaked: boolean;
  valueRaw?: bigint; // Raw BigInt value for precision-sensitive operations
}

export interface HeaderProps {
  onConnect: () => void;
  isConnected?: boolean;
}

export interface TabNavigationProps {
  tabs: readonly Tab[];
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
  onTriggerFAQ?: (componentName: string) => void;
}



export interface AmountDisplayProps {
  amount: number;
  showDollarEstimate?: boolean; // If true, shows dollar estimate below amount (defaults to false)
  priceMultiplier?: number; // Optional price multiplier for dollar estimate (e.g., phUSD market price). Defaults to 1.0 (1:1 ratio)
}

export interface TokenRowProps {
  token: TokenInfo;
  onMaxClick?: () => void;
}

export interface AmountInputProps {
  amount: string;
  onAmountChange: (amount: string) => void;
  onMaxClick: () => void;
  /** When true, the input border turns red (over-balance / invalid amount). */
  isInvalid?: boolean;
}

export interface AutoStakeToggleProps {
  autoStake: boolean;
  onToggle: (enabled: boolean) => void;
}

export interface RateInfoProps {
  constants: VaultConstants;
  slippageBps: number;
  onSlippageChange: (bps: number) => void;
  minReceived: number;
  invertRate?: boolean; // If true, show "1 phUSD = X DOLA" instead of "1 DOLA = X phUSD"
  outputToken?: string; // Token symbol for "Receive at least" display (defaults to phUSD)
}

export interface ActionButtonProps {
  disabled: boolean;
  onAction: () => void;
  label: string;
  isLoading?: boolean;
  variant?: 'primary' | 'approve';
}


export interface ContextBoxProps {
  children?: React.ReactNode;
  visible?: boolean;
  className?: string;
}

export interface FAQItem {
  title: string;
  body: string;
}

export interface FAQData {
  componentName: string;
  items: FAQItem[];
}

export interface FAQProps {
  componentName?: string;
}

export interface FAQWrapperProps {
  componentType: string;
  children: React.ReactNode;
  onTriggerFAQ: (componentName: string) => void;
}

