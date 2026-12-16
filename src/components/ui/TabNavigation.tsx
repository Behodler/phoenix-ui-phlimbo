import type { TabNavigationProps } from '../../types/vault';

// The FAQ shown beside the tabs is derived from the active tab in VaultPage
// (see src/lib/faqKeys.ts), so a tab click needs no separate FAQ trigger.
export default function TabNavigation({ tabs, activeTab, onTabChange }: TabNavigationProps) {
  return (
    <div className="flex items-end border-b border-border overflow-x-auto scrollbar-hide">
      {tabs.map((tab) => (
        <button
          key={tab}
          onClick={() => onTabChange(tab)}
          className={[
            "px-5 py-3 text-sm font-medium transition-all whitespace-nowrap relative",
            activeTab === tab
              ? "text-primary border-b-2 border-primary"
              : "text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          {tab}
        </button>
      ))}

    </div>
  );
}
