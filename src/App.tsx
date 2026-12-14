import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ToastProvider } from './components/ui/ToastProvider'
import { DisclaimerModal } from './components/ui/DisclaimerModal'
import { MaintenanceBanner } from './components/ui/MaintenanceBanner'
import BalancerExitModal from './components/vault/balancerExit/BalancerExitModal'
import VaultPage from './pages/VaultPage'
import { WhatsNewProvider } from './components/whatsNew/WhatsNewProvider'
import WhatsNewCard from './components/whatsNew/WhatsNewCard'

export default function App() {
  // Force dark mode always
  useEffect(() => {
    document.documentElement.classList.add('dark')
    document.documentElement.setAttribute('data-theme', 'dark')
  }, [])

  return (
    <BrowserRouter>
      <ToastProvider>
        <WhatsNewProvider>
          <MaintenanceBanner />
          <DisclaimerModal />
          <BalancerExitModal />
          <WhatsNewCard />
          <Routes>
            <Route path="/" element={<VaultPage />} />
            <Route path="/stake" element={<VaultPage />} />
            <Route path="/staking" element={<VaultPage />} />
            {/* Every path in tabRoutes.ts needs a Route here too, or the "*"
                catch-all below bounces it to "/" and the tab appears to reset to
                Mint. "/stake-v3" is the pre-rename alias for the Stake tab. */}
            <Route path="/stake-v3" element={<VaultPage />} />
            <Route path="/nft" element={<VaultPage />} />
            <Route path="/forge" element={<VaultPage />} />
            <Route path="/stats" element={<VaultPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </WhatsNewProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
