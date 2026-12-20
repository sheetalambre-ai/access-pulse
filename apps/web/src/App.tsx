import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom';
import { ThemeProvider } from './lib/theme-context';
import { I18nProvider } from './lib/i18n';
import { ProfileProvider } from './lib/profile-context';
import { AccessibilityProvider } from './lib/accessibility-context';
import { AnnouncerProvider } from './lib/live-region';
import { AuthProvider } from './lib/auth-context';
import { AppShell } from './components/AppShell';
import { LoadingSkeleton } from './components/LoadingSkeleton';
import { HomeAskPage } from './ask/HomeAskPage';

const OnboardingPage = lazy(() =>
  import('./onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage })),
);
const DiscoverPage = lazy(() =>
  import('./discover/DiscoverPage').then((m) => ({ default: m.DiscoverPage })),
);
const MapExplorerPage = lazy(() =>
  import('./map/MapExplorerPage').then((m) => ({ default: m.MapExplorerPage })),
);
const LivePulsePage = lazy(() =>
  import('./pulse/LivePulsePage').then((m) => ({ default: m.LivePulsePage })),
);
const AssistancePage = lazy(() =>
  import('./assistance/AssistancePage').then((m) => ({ default: m.AssistancePage })),
);
const SyntheticDemoLibraryPage = lazy(() =>
  import('./demo/SyntheticDemoLibraryPage').then((m) => ({ default: m.SyntheticDemoLibraryPage })),
);
const PlaceDetailPage = lazy(() =>
  import('./ask/PlaceDetailPage').then((m) => ({ default: m.PlaceDetailPage })),
);
const CapturePage = lazy(() =>
  import('./capture/CapturePage').then((m) => ({ default: m.CapturePage })),
);
const ReviewPage = lazy(() =>
  import('./review/ReviewPage').then((m) => ({ default: m.ReviewPage })),
);
const EvidencePage = lazy(() =>
  import('./evidence/EvidencePage').then((m) => ({ default: m.EvidencePage })),
);
const ReportPage = lazy(() =>
  import('./report/ReportPage').then((m) => ({ default: m.ReportPage })),
);

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <ProfileProvider>
          <AccessibilityProvider>
            <AnnouncerProvider>
              <AuthProvider>
                <BrowserRouter>
                  <AppShell>
                    <Suspense fallback={<LoadingSkeleton variant="place-list" label="Loading screen…" />}>
                      <Routes>
                        <Route path="/" element={<HomeAskPage />} />
                        <Route path="/ask" element={<Navigate to="/" replace />} />
                        <Route path="/discover" element={<DiscoverPage />} />
                        <Route path="/map" element={<MapExplorerPage />} />
                        <Route path="/pulse" element={<LivePulsePage />} />
                        <Route path="/assistance" element={<AssistancePage />} />
                        <Route path="/demos" element={<SyntheticDemoLibraryPage />} />
                        <Route path="/onboarding" element={<OnboardingPage />} />
                        <Route path="/places/:placeId" element={<PlaceDetailPage />} />
                        <Route path="/capture" element={<CapturePage />} />
                        <Route path="/review/:auditId" element={<ReviewPage />} />
                        <Route path="/evidence/:entranceId" element={<EvidencePage />} />
                        <Route path="/report/:auditId" element={<ReportPage />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </AppShell>
                </BrowserRouter>
              </AuthProvider>
            </AnnouncerProvider>
          </AccessibilityProvider>
        </ProfileProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
