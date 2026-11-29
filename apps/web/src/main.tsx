import { StrictMode, Suspense, lazy, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import './index.css';
import './lib/theme';
import { ApiError } from './api/client';
import { keys, useMe } from './api/hooks';
import { CelebrateProvider } from './components/Celebrate';
import { ToastProvider } from './components/Toast';
import { Button, ConfirmProvider, Spinner } from './components/ui';
import { AuthPage, ForgotPasswordPage, JoinPage, ResetPage, VerifyEmailPage } from './pages/auth/Auth';
import { LandingPage } from './pages/Landing';
import { RequestAccessPage } from './pages/RequestAccess';
import { TermsPage } from './pages/Terms';
import { PrivacyPage } from './pages/Privacy';
import { ExternalReviewPage } from './pages/ExternalReview';
import { TryDemoPage } from './pages/TryDemo';
import { CookieBanner } from './components/CookieBanner';
import { useAnalyticsPageView } from './lib/analytics';

const Layout = lazy(() => import('./components/Layout').then(module => ({ default: module.Layout })));
const AchievementsPage = lazy(() => import('./pages/Achievements').then(module => ({ default: module.AchievementsPage })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then(module => ({ default: module.AdminDashboard })));
const AssistantPage = lazy(() => import('./pages/Assistant').then(m => ({ default: m.AssistantPage })));
const AssistantAdminPage = lazy(() => import('./pages/admin/AssistantAdmin').then(module => ({ default: module.AssistantAdminPage })));
const DashboardPage = lazy(() => import('./pages/Dashboard').then(module => ({ default: module.DashboardPage })));
const JourneyPage = lazy(() => import('./pages/Journey').then(module => ({ default: module.JourneyPage })));
const MaterialsPage = lazy(() => import('./pages/Materials').then(module => ({ default: module.MaterialsPage })));
const ProductPage = lazy(() => import('./pages/product/ProductPage').then(module => ({ default: module.ProductPage })));
const ProductsPage = lazy(() => import('./pages/Products').then(module => ({ default: module.ProductsPage })));
const ProjectsPage = lazy(() => import('./pages/Projects').then(module => ({ default: module.ProjectsPage })));
const ProjectHomePage = lazy(() => import('./pages/ProjectHome').then(module => ({ default: module.ProjectHomePage })));
const ProjectIssuesPage = lazy(() => import('./pages/ProjectIssues').then(module => ({ default: module.ProjectIssuesPage })));
const TeamworkGraphPage = lazy(() => import('./pages/TeamworkGraph').then(m => ({ default: m.TeamworkGraphPage })));
const OnboardingPage = lazy(() => import('./pages/Onboarding').then(module => ({ default: module.OnboardingPage })));
const HelpCentrePage = lazy(() => import('./pages/HelpCentre').then(module => ({ default: module.HelpCentrePage })));
const HelpAdminPage = lazy(() => import('./pages/admin/HelpAdmin').then(module => ({ default: module.HelpAdminPage })));
const ExternalReviewsPage = lazy(() => import('./pages/ExternalReviews').then(module => ({ default: module.ExternalReviewsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then(module => ({ default: module.SettingsPage })));
const NotificationSettings = lazy(() => import('./pages/NotificationSettings').then(module => ({ default: module.NotificationSettings })));
const WorkspaceSetupPage = lazy(() => import('./pages/WorkspaceSetup').then(module => ({ default: module.WorkspaceSetupPage })));
const DesignEditorPage = lazy(() => import('./pages/DesignStudio').then(module => ({ default: module.DesignEditorPage })));
const DesignStudioPage = lazy(() => import('./pages/DesignStudio').then(module => ({ default: module.DesignStudioPage })));
const StudioHomePage = lazy(() => import('./pages/StudioHome').then(module => ({ default: module.StudioHomePage })));
const CaditStudioPage = lazy(() => import('./pages/CaditStudio').then(module => ({ default: module.CaditStudioPage })));
const CadDocumentsPage = lazy(() => import('./pages/CadDocuments').then(module => ({ default: module.CadDocumentsPage })));
const CadDocumentPage = lazy(() => import('./pages/CadDocuments').then(module => ({ default: module.CadDocumentPage })));
const FoundersExperimental = lazy(() => import('./pages/FoundersExperimental').then(module => ({ default: module.FoundersExperimental })));
const SuppliersPage = lazy(() => import('./pages/Suppliers').then(module => ({ default: module.SuppliersPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2
    }
  }
});

// Any 401 means the session ended (expired, signed out elsewhere): drop back to sign-in.
queryClient.getQueryCache().subscribe((event) => {
  const err = event.query.state.error;
  if (event.type === 'updated' && err instanceof ApiError && err.status === 401 && event.query.queryKey[0] !== keys.me[0]) {
    queryClient.setQueryData(keys.me, null);
  }
});

function RequireAuth() {
  const { data, isLoading, error, refetch, isFetching } = useMe();
  const location = useLocation();
  if (isLoading) return <Spinner />;
  // The root is the public front door: anyone without a session sees the marketing page, and it stays
  // readable even when the API is unreachable. Every other route still needs a session.
  if (!data && location.pathname === '/') return <LandingPage />;
  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">We couldn’t reach Solution Velocity. {(error as Error).message}</p>
        <Button variant="secondary" loading={isFetching} onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  // System admins also have a workspace membership and may use its dashboard and settings.
  return <Outlet />;
}

function RequireAdmin() {
  const { data, isLoading, error, refetch, isFetching } = useMe();
  const location = useLocation();
  if (isLoading) return <Spinner />;
  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">We couldn’t reach Solution Velocity. {(error as Error).message}</p>
        <Button variant="secondary" loading={isFetching} onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!data.user.isAdmin) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

// A fragment-only navigation can open a different review without reloading the SPA.
// Remount the isolated viewer for a new token so no previous review/session remains visible.
function ReviewRoute() {
  const { hash } = useLocation();
  const lastToken = useRef('');
  if (/^#[A-Za-z0-9_-]{43}$/.test(hash)) lastToken.current = hash.slice(1);
  return <ExternalReviewPage key={lastToken.current} />;
}

// This is deliberately not a login or a console. There is no founder access until
// the separate server-side security boundary has been implemented and verified.
function FoundersUnavailable() {
  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <h1 className="text-2xl font-semibold">Founders Console unavailable</h1>
      <p className="mt-4">Founder sign-in and administrative access have not been enabled.</p>
    </main>
  );
}

function GuestOnly() {
  const { data, isLoading } = useMe();
  const location = useLocation();
  if (isLoading) return <Spinner />;
  if (data) {
    const next = new URLSearchParams(location.search).get('next');
    return <Navigate to={next && next.startsWith('/') && !next.startsWith('//') ? next : '/'} replace />;
  }
  return <Outlet />;
}

function RootApp() {
  const location = useLocation();
  useEffect(() => {
    const pathname = location.pathname.replace(/\/+$/, '') || '/';
    const publicPage = pathname === '/' || pathname === '/request-access' || pathname === '/terms' || pathname === '/privacy';
    const pageName = ({ '/request-access': 'Contact & Access', '/terms': 'Terms of Service', '/privacy': 'Privacy Policy', '/forgot-password': 'Reset Password', '/verify-email': 'Verify Email', '/login': 'Log In', '/signup': 'Get Started', '/register': 'Get Started', '/try-demo': 'Sample Workspace', '/products': 'Products', '/projects': 'Projects', '/teamwork-graph': 'Teamwork Graph', '/materials': 'Materials', '/suppliers': 'Suppliers', '/settings': 'Settings', '/onboarding': 'Get Started', '/achievements': 'Achievements', '/admin': 'Administration' } as Record<string, string>)[pathname];
    const title = pathname === '/' ? 'Solution Velocity | Engineering Product Development Lifecycle Management' : `${/^\/founders(?:\/|$)/i.test(pathname) ? (import.meta.env.VITE_FOUNDER_AUTH_EXPERIMENTAL === 'true' ? 'Founder authentication (experimental)' : 'Founders Console unavailable') : pageName ?? 'Engineering Workspace'} | Solution Velocity`;
    const description = pathname === '/request-access'
      ? 'Contact the Solution Velocity team about your engineering workflow, a team or education deployment, or create your account and get started today.'
      : 'Create your Solution Velocity account and develop products through a guided, gamified product development lifecycle. For engineering teams, students and educational organisations.';
    document.title = title;
    const set = (selector: string, value: string) => document.querySelector<HTMLMetaElement>(selector)?.setAttribute('content', value);
    set('meta[name="description"]', description);
    set('meta[name="robots"]', publicPage ? 'index,follow' : 'noindex,nofollow');
    set('meta[property="og:title"]', title); set('meta[property="og:description"]', description);
    set('meta[name="twitter:title"]', title); set('meta[name="twitter:description"]', description);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      if (publicPage) { canonical.href = `https://pdlc.dalvigroup.co.in${pathname}`; set('meta[property="og:url"]', canonical.href); }
      else { canonical.removeAttribute('href'); set('meta[property="og:url"]', `https://pdlc.dalvigroup.co.in${pathname}`); }
    }
  }, [location.pathname]);
  useAnalyticsPageView();
  return (
    <>
      <Suspense fallback={<Spinner label="Loading page" />}><Outlet /></Suspense>
      {location.pathname !== '/review' && !/^\/founders(?:\/|$)/i.test(location.pathname) && <CookieBanner />}
    </>
  );
}

const router = createBrowserRouter([
  {
    element: <RootApp />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: <AuthPage mode="login" /> },
          { path: '/signup', element: <AuthPage mode="register" /> },
          { path: '/register', element: <AuthPage mode="register" /> }
        ]
      },
      { path: '/join/:token', element: <JoinPage /> },
      { path: '/reset', element: <ResetPage /> },
      { path: '/reset/:token', element: <ResetPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/verify-email', element: <VerifyEmailPage /> },
      { path: '/terms', element: <TermsPage /> },
      { path: '/privacy', element: <PrivacyPage /> },
      { path: '/request-access', element: <RequestAccessPage /> },
      // Pricing is temporarily withdrawn from public navigation while accounts
      // are open to everyone. The pricing engines, subscription architecture and
      // access-request review flow stay in place; only the public entry point is
      // redirected to the front door so old links do not dead-end.
      { path: '/pricing', element: <Navigate to="/" replace /> },
      { path: '/pricing/*', element: <Navigate to="/" replace /> },
      { path: '/review', element: <ReviewRoute /> },
      { path: '/founders/*', element: import.meta.env.VITE_FOUNDER_AUTH_EXPERIMENTAL === 'true' ? <FoundersExperimental /> : <FoundersUnavailable /> },
      { path: '/contact', element: <Navigate to="/request-access" replace /> },
      { path: '/demo', element: <Navigate to="/try-demo" replace /> },
      { path: '/try-demo', element: <TryDemoPage /> },
      {
        element: <RequireAdmin />,
        children: [
          { path: '/admin', element: <AdminDashboard /> },
          { path: '/admin/help', element: <HelpAdminPage /> },
          { path: '/admin/assistant', element: <AssistantAdminPage /> },
          { path: '/analytics', element: <AdminDashboard /> }
        ]
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <Layout />,
            children: [
              // Journey is the product's home screen: the single place project work happens.
              { path: '/', element: <JourneyPage /> },
              { path: '/dashboard', element: <DashboardPage /> },
              { path: '/products', element: <ProductsPage /> },
              { path: '/projects', element: <ProjectsPage /> },
              { path: '/designs', element: <CaditStudioPage /> },
              { path: '/designs/sketches', element: <StudioHomePage /> },
              { path: '/designs/diagrams', element: <DesignStudioPage /> },
              { path: '/designs/:id', element: <DesignEditorPage /> },
              { path: '/designs/cad', element: <CadDocumentsPage /> },
              { path: '/designs/cad/:id', element: <CadDocumentPage /> },
              { path: '/assistant', element: <AssistantPage /> },
              { path: '/help', element: <HelpCentrePage /> },
              { path: '/help/:slug', element: <HelpCentrePage /> },
              { path: '/external-reviews', element: <ExternalReviewsPage /> },
              { path: '/teamwork-graph', element: <TeamworkGraphPage /> },
              { path: '/projects/:projectId', element: <ProjectHomePage /> },
              { path: '/projects/:projectId/issues', element: <ProjectIssuesPage /> },
              { path: '/products/:id', element: <ProductPage /> },
              { path: '/products/:id/:tab', element: <ProductPage /> },
              { path: '/materials', element: <MaterialsPage /> },
              { path: '/suppliers', element: <SuppliersPage /> },
              { path: '/achievements', element: <AchievementsPage /> },
              { path: '/settings', element: <SettingsPage /> },
              { path: '/settings/notifications', element: <NotificationSettings /> },
              { path: '/workspace-setup', element: <WorkspaceSetupPage /> },
              { path: '/onboarding', element: <OnboardingPage /> },
              { path: '*', element: <Navigate to="/" replace /> }
            ]
          }
        ]
      }
    ]
  }
]);

// Remove the obsolete browser preference from earlier versions.
try { localStorage.removeItem('sv-language'); localStorage.removeItem('sv-public-language'); } catch { /* Storage may be unavailable. */ }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <CelebrateProvider>
          <ConfirmProvider>
            <RouterProvider router={router} />
          </ConfirmProvider>
        </CelebrateProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>
);
