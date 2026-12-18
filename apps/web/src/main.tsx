import { StrictMode, Suspense, lazy, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { useMutation, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import './index.css';
import './lib/theme';
import { ApiError, post } from './api/client';
import { keys, useMe } from './api/hooks';
import { CelebrateProvider } from './components/Celebrate';
import { NewPersonalProjectPage, PersonalWorkspacePage } from './personal-workspace/PersonalWorkspace';
import { ProjectFrame } from './personal-workspace/ProjectFrame';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/Toast';
import { Button, ConfirmProvider, Spinner } from './components/ui';
import { AchievementsPage } from './pages/Achievements';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { SvIntelligencePage } from './pages/SvIntelligence';
import { AuthPage, ForgotPasswordPage, JoinPage, RecoverPage, ResetPage, VerifyEmailPage } from './pages/auth/Auth';
const AssistantPage = lazy(() => import('./pages/Assistant').then(m => ({ default: m.AssistantPage })));
import { AssistantAdminPage } from './pages/admin/AssistantAdmin';
import { DashboardPage } from './pages/Dashboard';
import { JourneyPage } from './pages/Journey';
import { LandingPage } from './pages/Landing';
import { MaterialsPage } from './pages/Materials';
import { ProductPage } from './pages/product/ProductPage';
import { ProductsPage } from './pages/Products';
import { ProjectsPage } from './pages/Projects';
import { ManageProjectsPage } from './pages/ManageProjects';
import { ProjectHomePage } from './pages/ProjectHome';
import { ProjectIssuesPage } from './pages/ProjectIssues';
const TeamworkGraphPage = lazy(() => import('./pages/TeamworkGraph').then(m => ({ default: m.TeamworkGraphPage })));
import { RequestAccessPage } from './pages/RequestAccess';
import { TermsPage } from './pages/Terms';
import { OnboardingPage } from './pages/Onboarding';
import { PrivacyPage } from './pages/Privacy';
import { HelpCentrePage } from './pages/HelpCentre';
import { HelpAdminPage } from './pages/admin/HelpAdmin';
import { ExternalReviewPage } from './pages/ExternalReview';
import { ExternalReviewsPage } from './pages/ExternalReviews';
import { TryDemoPage } from './pages/TryDemo';
import { SettingsPage } from './pages/Settings';
import { NotificationSettings } from './pages/NotificationSettings';
import { WorkspaceSetupPage } from './pages/WorkspaceSetup';
import { StudioHomePage } from './pages/StudioHome';
import { CadDocumentsPage, CadDocumentPage } from './pages/CadDocuments';
import { FoundersExperimental } from './pages/FoundersExperimental';
import { SuppliersPage } from './pages/Suppliers';
import { CookieBanner } from './components/CookieBanner';
import { adminDestination, safeReturnPath } from './lib/returnPath';
import { useAnalyticsPageView } from './lib/analytics';

const DesignStudioHomePage = lazy(() => import('./pages/DesignStudioHome').then(module => ({ default: module.DesignStudioHomePage })));
const DesignStudioPage = lazy(() => import('./pages/DesignStudio').then(module => ({ default: module.DesignStudioPage })));
const DesignReviewPage = lazy(() => import('./design-studio/DesignReview').then(module => ({ default: module.DesignReviewPage })));
const DesignEditorPage = lazy(() => import('./pages/DesignStudio').then(module => ({ default: module.DesignEditorPage })));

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

function WorkspaceEntry() {
  const { data } = useMe();
  return <Navigate to={data?.workspace.mode === 'solo' && !data.demo ? '/workspace' : '/'} replace />;
}

function AdminAccessDenied() {
  const logout = useMutation({
    mutationFn: () => post('/auth/logout'),
    onSuccess: () => window.location.replace('/admin/login')
  });
  return <main className="grid min-h-screen place-items-center bg-slate-100 p-5">
    <section className="max-w-md rounded-2xl bg-white p-8 text-slate-900 shadow-sm">
      <p className="text-sm font-semibold text-blue-700">Solution Velocity</p>
      <h1 className="my-3 text-2xl font-semibold">System administrator access required</h1>
      <p className="mb-6 text-sm leading-6">Your current account can’t open this page. Workspace administrators also need the system administrator role.</p>
      <Button loading={logout.isPending} onClick={() => logout.mutate()}>Sign out and switch accounts</Button>
      {logout.isError && <p role="alert">Sign out failed. Please try again.</p>}
      <a className="mt-5 block text-sm underline" href="/">Return to workspace</a>
    </section>
  </main>;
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
  if (!data) return <Navigate to={`/admin/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (!data.user.isAdmin) return <AdminAccessDenied />;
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
  const target = adminDestination(new URLSearchParams(location.search).get('next'));
  if (location.pathname === '/login' && target) {
    return <Navigate to={`/admin/login?next=${encodeURIComponent(target)}`} replace />;
  }
  if (location.pathname === '/admin/login') {
    if (!data) return <Outlet />;
    return data.user.isAdmin ? <Navigate to={target ?? '/intelligence'} replace /> : <AdminAccessDenied />;
  }
  if (data) {
    const next = new URLSearchParams(location.search).get('next');
    return <Navigate to={safeReturnPath(next) ?? (data.workspace.mode === 'solo' && !data.demo ? '/workspace' : '/')} replace />;
  }
  return <Outlet />;
}

function RootApp() {
  const location = useLocation();
  useEffect(() => {
    const pathname = location.pathname.replace(/\/+$/, '') || '/';
    const publicPage = pathname === '/' || pathname === '/request-access' || pathname === '/terms' || pathname === '/privacy';
    const pageName = ({ '/request-access': 'Contact & Access', '/terms': 'Terms of Service', '/privacy': 'Privacy Policy', '/forgot-password': 'Reset Password', '/recover': 'Recover Account', '/verify-email': 'Verify Email', '/admin/login': 'System administrator sign-in', '/login': 'Log In', '/signup': 'Get Started', '/register': 'Get Started', '/try-demo': 'Sample Workspace', '/products': 'Products', '/projects': 'Projects', '/assistant': 'Orbit', '/teamwork-graph': 'Teamwork Graph', '/materials': 'Materials', '/suppliers': 'Suppliers', '/settings': 'Settings', '/onboarding': 'Get Started', '/achievements': 'Achievements', '/admin': 'Administration' } as Record<string, string>)[pathname];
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
      <Outlet />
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
          { path: '/admin/login', element: <AuthPage mode="login" /> },
          { path: '/login', element: <AuthPage mode="login" /> },
          { path: '/signup', element: <AuthPage mode="register" /> },
          { path: '/register', element: <AuthPage mode="register" /> }
        ]
      },
      { path: '/join/:token', element: <JoinPage /> },
      { path: '/reset', element: <ResetPage /> },
      { path: '/reset/:token', element: <ResetPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/recover', element: <RecoverPage /> },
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
          { path: '/intelligence', element: <SvIntelligencePage /> },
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
              { path: '/workspace-entry', element: <WorkspaceEntry /> },
              { path: '/workspace', element: <PersonalWorkspacePage /> },
              { path: '/projects/new', element: <NewPersonalProjectPage /> },
              {
                path: '/projects/:projectId',
                element: <ProjectFrame />,
                children: [
                  { path: 'journey', element: <JourneyPage /> },
                  { path: 'design', element: <Suspense fallback={<Spinner label="Loading Design" />}><DesignStudioHomePage /></Suspense> },
                  { path: 'design/:id', element: <Suspense fallback={<Spinner label="Loading design" />}><DesignEditorPage /></Suspense> },
                  { path: 'design/:id/review', element: <Suspense fallback={<Spinner label="Loading design review" />}><DesignReviewPage /></Suspense> },
                  { path: 'design/cad/:id', element: <CadDocumentPage /> },
                  { path: 'design/sketches', element: <StudioHomePage /> },
                  { path: 'orbit', element: <Suspense fallback={<Spinner label="Loading Orbit" />}><AssistantPage /></Suspense> }
                ]
              },
              { path: '/dashboard', element: <DashboardPage /> },
              { path: '/products', element: <ProductsPage /> },
              { path: '/projects', element: <ProjectsPage /> },
              { path: '/projects/manage', element: <ManageProjectsPage /> },
              { path: '/designs', element: <Suspense fallback={<Spinner label="Loading Design Studio" />}><DesignStudioHomePage /></Suspense> },
              { path: '/designs/sketches', element: <StudioHomePage /> },
              { path: '/designs/diagrams', element: <Suspense fallback={<Spinner label="Loading Design Studio" />}><DesignStudioPage /></Suspense> },
              { path: '/designs/:id/review', element: <Suspense fallback={<Spinner label="Loading design review" />}><DesignReviewPage /></Suspense> },
              { path: '/designs/:id', element: <Suspense fallback={<Spinner label="Loading Design Studio" />}><DesignEditorPage /></Suspense> },
              { path: '/designs/cad', element: <CadDocumentsPage /> },
              { path: '/designs/cad/:id', element: <CadDocumentPage /> },
              { path: '/assistant', element: <Suspense fallback={<Spinner label="Loading Orbit" />}><AssistantPage /></Suspense> },
              { path: '/help', element: <HelpCentrePage /> },
              { path: '/help/:slug', element: <HelpCentrePage /> },
              { path: '/external-reviews', element: <ExternalReviewsPage /> },
              { path: '/teamwork-graph', element: <Suspense fallback={<Spinner label="Loading Teamwork Graph" />}><TeamworkGraphPage /></Suspense> },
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
