import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom';
import { I18nProvider } from './lib/i18n';
import { ProfileProvider } from './lib/profile-context';
import { AnnouncerProvider } from './lib/live-region';
import { AppShell } from './components/AppShell';
import { OnboardingPage } from './onboarding/OnboardingPage';
import { HomeAskPage } from './ask/HomeAskPage';
import { PlaceDetailPage } from './ask/PlaceDetailPage';
import { CapturePage } from './capture/CapturePage';
import { ReviewPage } from './review/ReviewPage';
import { EvidencePage } from './evidence/EvidencePage';
import { ReportPage } from './report/ReportPage';

export function App() {
  return (
    <I18nProvider>
      <ProfileProvider>
        <AnnouncerProvider>
          <BrowserRouter>
            <AppShell>
              <Routes>
                <Route path="/" element={<HomeAskPage />} />
                <Route path="/onboarding" element={<OnboardingPage />} />
                <Route path="/places/:placeId" element={<PlaceDetailPage />} />
                <Route path="/capture" element={<CapturePage />} />
                <Route path="/review/:auditId" element={<ReviewPage />} />
                <Route path="/evidence/:entranceId" element={<EvidencePage />} />
                <Route path="/report/:auditId" element={<ReportPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppShell>
          </BrowserRouter>
        </AnnouncerProvider>
      </ProfileProvider>
    </I18nProvider>
  );
}
