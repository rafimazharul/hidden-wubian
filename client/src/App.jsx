import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { SessionProvider } from './context/SessionContext.jsx';
import { SocketProvider } from './context/SocketContext.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { Layout } from './components/Layout.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { AboutPage } from './pages/AboutPage.jsx';
import { GatePage } from './pages/GatePage.jsx';
import { FaqPage } from './pages/FaqPage.jsx';
import { PrivacyPage } from './pages/PrivacyPage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';

// Lazy-load heavy interactive & hidden admin routes so public SEO pages download minimal JS
const ChatPage = lazy(() =>
  import('./pages/ChatPage.jsx').then((m) => ({ default: m.ChatPage }))
);
const FriendsPage = lazy(() =>
  import('./pages/FriendsPage.jsx').then((m) => ({ default: m.FriendsPage }))
);
const AdminLoginPage = lazy(() =>
  import('./pages/AdminLoginPage.jsx').then((m) => ({ default: m.AdminLoginPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage.jsx').then((m) => ({ default: m.AdminDashboardPage }))
);

function RouteLoadingFallback() {
  return (
    <div className="hw-glass mx-auto max-w-md rounded-3xl p-8 text-center text-sm hw-text-muted">
      Loading...
    </div>
  );
}

export function AppRoutes() {
  return (
    <ErrorBoundary>
      <SessionProvider>
        <SocketProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/gate" element={<GatePage />} />
              <Route
                path="/chat"
                element={
                  <Suspense fallback={<RouteLoadingFallback />}>
                    <ChatPage />
                  </Suspense>
                }
              />
              <Route
                path="/friends"
                element={
                  <Suspense fallback={<RouteLoadingFallback />}>
                    <FriendsPage />
                  </Suspense>
                }
              />
              <Route path="/faq" element={<FaqPage />} />
              <Route path="/rules" element={<FaqPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              {/* Hidden admin routes — intentionally unlinked anywhere on the public site */}
              <Route
                path="/archive"
                element={
                  <Suspense fallback={<RouteLoadingFallback />}>
                    <AdminLoginPage />
                  </Suspense>
                }
              />
              <Route
                path="/archive/dashboard"
                element={
                  <Suspense fallback={<RouteLoadingFallback />}>
                    <AdminDashboardPage />
                  </Suspense>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Layout>
        </SocketProvider>
      </SessionProvider>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
