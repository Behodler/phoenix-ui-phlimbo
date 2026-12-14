import { ConnectButton } from '@rainbow-me/rainbowkit';
import phoenixLogo from '../../assets/phUSD-nobackground.png';
import WalletBalances from './WalletBalances';
import PollingToggle from '../ui/PollingToggle';
import WhatsNewPill from '../whatsNew/WhatsNewPill';

export default function Header() {
  return (
    <header className="phoenix-nav">
      <div className="mx-auto max-w-5xl px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <a
            href="https://landing.phoenixdefi.app/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Phoenix marketing site in a new tab"
          >
            <img
              src={phoenixLogo}
              alt="Phoenix Logo"
              className="rounded-xl object-cover cursor-pointer"
              width={"90px"}
            />
          </a>
          <div className="hidden sm:block">
            <div className="text-xl leading-tight text-pxusd-white">Phoenix</div>
            <div className="text-sm font-semibold text-pxusd-white">phUSD minter</div>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <WhatsNewPill />
          <div className="flex flex-col items-end gap-1">
            <PollingToggle />
            <WalletBalances />
          </div>
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}