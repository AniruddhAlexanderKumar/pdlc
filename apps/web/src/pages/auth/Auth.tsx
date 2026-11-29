import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lightbulb,
  LineChart,
  Rocket,
} from 'lucide-react';
import {
  CURRENCIES,
  INITIAL_FOUNDER_EMAIL,
  currencySymbol,
  type CurrencyCode,
  type Me
} from '@sv/shared';
import { ApiError, get, post } from '../../api/client';
import { keys, useMe, useResetSession } from '../../api/hooks';
import { Button, Field, Input, Select, Spinner } from '../../components/ui';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <span className="flex h-9 w-[3.75rem] shrink-0 items-center justify-center rounded-md bg-white px-1">
        <img src="/solution-velocity-logo.png" alt="" className="h-7 w-full object-contain" />
      </span>
      <span className="text-[13px] font-semibold leading-tight tracking-tight text-slate-800 dark:text-slate-100">Solution<br /><span className="font-normal">Velocity</span></span>
    </div>
  );
}

function Shell({ children, hideAside = false }: { children: ReactNode; hideAside?: boolean }) {
  return (
    <div className={`grid min-h-full bg-white dark:bg-zinc-950 ${hideAside ? "" : "lg:grid-cols-2"}`}>
      <div className="flex flex-col justify-center px-4 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <Link to="/" aria-label="Solution Velocity home" className="inline-block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"><Logo className="mb-8" /></Link>
          {children}
        </div>
      </div>
      {!hideAside && <div className="relative hidden overflow-hidden bg-[#123451] lg:flex lg:flex-col lg:justify-center lg:px-16">
        <div className="absolute inset-x-16 top-16 h-px bg-white/15" aria-hidden="true" />
        <div className="relative max-w-md text-white">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">Bring your product work into focus.</h2>
          <div className="mt-10 space-y-6">
            {[
              { icon: Lightbulb, title: 'Capture context', body: 'Bring product ideas and lifecycle details into one workspace.' },
              { icon: LineChart, title: 'Coordinate work', body: 'Keep product records, project issues and their dependencies in view.' },
              { icon: Rocket, title: 'Move forward', body: 'Review product progress and identify the next useful step.' }
            ].map((s) => (
              <div key={s.title} className="flex gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <s.icon className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium">{s.title}</p>
                  <p className="mt-0.5 text-sm text-zinc-400">{s.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>}
    </div>
  );
}

function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-400">
      {error instanceof Error ? error.message : 'Something went wrong'}
    </p>
  );
}

/** Shape of GET /api/auth/config — the server's honest account-policy report. */
interface AuthConfig {
  allowSignup: boolean;
  policy?: string;
  openRegistration?: boolean;
  paymentRequired?: boolean;
  launchPeriod?: boolean;
  summary?: string;
  emailVerification?: { required: boolean; available: boolean };
  passwordRecovery?: { available: boolean };
}

function useAuthConfig() {
  return useQuery({
    queryKey: ['auth-config'],
    queryFn: () => get<AuthConfig>('/auth/config'),
    staleTime: 60_000
  });
}

function useSignedIn() {
  return useResetSession();
}

type RegistrationResult = Me | { verificationRequired: true; email: string };

function AuthForm({ mode, inviteToken }: { mode: 'login' | 'register'; inviteToken?: string }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const signedIn = useSignedIn();

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    workspaceName: '',
    workspaceMode: 'team' as 'solo' | 'team',
    currency: 'USD' as CurrencyCode
  });

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState('');
  const next = params.get('next');
  const destination = next?.startsWith('/') && !next.startsWith('//') ? next : null;

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const cfg = useAuthConfig();

  const loginMutation = useMutation({
    mutationFn: async () => {
      // Routing hint in the explicitly enabled local experiment only. This does
      // not grant access: the separate founder endpoint verifies password + MFA.
      if (import.meta.env.VITE_FOUNDER_AUTH_EXPERIMENTAL === 'true' && form.email.trim().toLowerCase() === INITIAL_FOUNDER_EMAIL) {
        try {
          const result = await post<{ step: 'enroll' | 'verify' }>('/founders/login', { email: form.email, password: form.password });
          return { kind: 'founder' as const, step: result.step };
        } catch (error) {
          // A separately existing ordinary account can still sign in; an
          // ordinary session is never a founder session. Do not bypass founder
          // throttling, CSRF, suspension or service failures via this fallback.
          if (!(error instanceof ApiError) || (error.status !== 401 && error.status !== 404)) throw error;
        }
      }
      return { kind: 'ordinary' as const, me: await post<Me>('/auth/login', { email: form.email, password: form.password }) };
    },
    onSuccess: (result) => {
      setForm((previous) => ({ ...previous, password: '' }));
      if (result.kind === 'founder') {
        navigate('/founders', { replace: true, state: { founderStep: result.step } });
        return;
      }
      signedIn(result.me);
      navigate(destination ?? (result.me.user.isAdmin ? '/admin' : '/'), { replace: true });
    }
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      post<RegistrationResult>('/auth/register', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        acceptedTerms,
        ...(inviteToken
          ? { inviteToken }
          : {
              workspaceName: form.workspaceName.trim() || undefined,
              workspaceMode: form.workspaceMode,
              currency: form.currency
            })
      }),
    onSuccess: (result) => {
      setForm(previous => ({ ...previous, password: '' }));
      if ('verificationRequired' in result) {
        setVerificationEmail(result.email);
        return;
      }
      signedIn(result);
      navigate(inviteToken ? '/' : destination ?? '/', { replace: true });
    }
  });

  const checkSignup = mode === 'register' && !inviteToken;
  const signupClosed = checkSignup && cfg.data?.allowSignup === false;

  if (verificationEmail) return (
    <>
      <h1 className="text-2xl font-semibold">Check your email</h1>
      <p role="status" className="mt-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
        We sent a confirmation link to <strong>{verificationEmail}</strong>. Open it to access your workspace.
      </p>
      <p className="mt-3 text-sm text-zinc-500">Check your spam folder if the message doesn’t arrive.</p>
      <Link to="/login" className="mt-5 inline-block text-sm font-semibold text-blue-700 dark:text-blue-400">Back to log in</Link>
    </>
  );

  if (checkSignup && cfg.isLoading) return <Spinner label="Checking sign-up availability" />;
  if (checkSignup && cfg.isError) return <div><h1 className="text-2xl font-semibold">Unable to check sign-up</h1><p role="alert" className="mt-3 text-sm text-zinc-500">We couldn’t check whether account creation is available.</p><div className="mt-5 flex flex-wrap gap-3"><Button variant="secondary" onClick={() => void cfg.refetch()}>Try again</Button><Link to="/try-demo" className="py-2 text-sm font-semibold text-blue-700">Try the demo</Link></div></div>;

  if (signupClosed) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Accounts are invitation-only here</h1>
        <p className="mt-1.5 text-sm text-zinc-500">New workspaces cannot be created directly on this server.</p>
        <div className="mt-8 rounded-lg border border-zinc-200 p-4 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
          This deployment is set to invitation-only. Ask your workspace administrator for an invite link, or <Link to="/request-access" className="font-semibold text-blue-700 underline dark:text-blue-400">contact the team</Link> running it.
        </div>
        <p className="mt-6 text-center text-sm text-zinc-500">
          Already have an account?{' '}
          <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`}>
            Log in
          </Link>
        </p>
      </>
    );
  }

  // ── Mode: Login ──────────────────────────────────────────────────────────
  if (mode === 'login') {
    return (
      <>
        <Link to="/" className="mb-6 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 dark:text-blue-400">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to landing page
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-1.5 text-sm text-zinc-500">Log in to keep your products moving.</p>

        {cfg.data?.launchPeriod && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span className="font-semibold">New here?</span> Account creation is open during the launch period — no payment details needed.{' '}
            <Link className="font-semibold underline" to="/signup">Get Started</Link>
          </div>
        )}

        <form onSubmit={event => { event.preventDefault(); if (!loginMutation.isPending) loginMutation.mutate(); }} className="mt-8 space-y-4">
          <Field label="Email address" htmlFor="login-email">
            <Input
              id="login-email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              required
              value={form.email}
              onChange={set('email')}
              placeholder="you@company.com"
            />
          </Field>
          <Field label="Password" htmlFor="login-password">
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={form.password}
                onChange={set('password')}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>

          <ErrorText error={loginMutation.error} />

          <Button type="submit" className="w-full" loading={loginMutation.isPending}>
            Log in
          </Button>
        </form>

        <div className="mt-6 space-y-3 text-center text-sm">
          <p>
            <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to="/forgot-password">
              Forgot your password?
            </Link>
          </p>
          <p className="text-zinc-500">
            Don’t have an account?{' '}
            <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to={`/signup${next ? `?next=${encodeURIComponent(next)}` : ''}`}>
              Get Started
            </Link>
          </p>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{inviteToken ? 'Join workspace' : 'Create your account'}</h1>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        {inviteToken ? 'Create an account to accept your invitation.' : 'Your workspace will open at Journey, where you can create your first project.'}
      </p>
      <form className="mt-6 space-y-4" onSubmit={event => {
        event.preventDefault();
        if (!registerMutation.isPending) registerMutation.mutate();
      }}>
        <Field label="Your name" htmlFor="register-name">
          <Input id="register-name" autoComplete="name" required maxLength={80} value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Email address" htmlFor="register-email">
          <Input id="register-email" type="email" autoComplete="email" required maxLength={254} value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Password" htmlFor="register-password" hint="Use 10 or more characters and mix letters with numbers or symbols.">
          <div className="relative">
            <Input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={10}
              maxLength={200}
              pattern="(?=.*[A-Za-z])(?=.*[^A-Za-z]).{10,200}"
              value={form.password}
              onChange={set('password')}
              className="pr-10"
            />
            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-1 top-0 flex h-full w-9 items-center justify-center text-zinc-500">
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>
        {!inviteToken && (
          <details className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
            <summary className="cursor-pointer text-sm font-medium">Workspace options</summary>
            <p className="mt-2 text-xs text-zinc-500">By default, you’ll get a team workspace using USD.</p>
            <div className="mt-3 space-y-3">
              <Field label="Workspace name (optional)" htmlFor="ws">
                <Input id="ws" maxLength={80} value={form.workspaceName} onChange={set('workspaceName')} />
              </Field>
              <Field label="Workspace type" htmlFor="workspace-mode" hint="This choice is permanent for this workspace.">
                <Select id="workspace-mode" value={form.workspaceMode} onChange={set('workspaceMode')}>
                  <option value="team">Team (supports invites)</option>
                  <option value="solo">Personal (one member)</option>
                </Select>
              </Field>
              <Field label="Currency" htmlFor="cur">
                <Select id="cur" value={form.currency} onChange={set('currency')}>
                  {CURRENCIES.map(code => <option key={code} value={code}>{code} ({currencySymbol(code)})</option>)}
                </Select>
              </Field>
            </div>
          </details>
        )}
        <div className="flex items-start gap-2.5 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
          <input id="accept-terms" type="checkbox" required className="mt-1" checked={acceptedTerms} onChange={event => setAcceptedTerms(event.target.checked)} />
          <label htmlFor="accept-terms">
            I agree to the{' '}
            <Link to="/terms" target="_blank" className="font-semibold text-blue-700 underline dark:text-blue-400">Terms of Service</Link>{' and '}
            <Link to="/privacy" target="_blank" className="font-semibold text-blue-700 underline dark:text-blue-400">Privacy Policy</Link>.
          </label>
        </div>
        {cfg.data?.emailVerification?.required && <p className="text-xs text-zinc-500">We’ll email you a confirmation link before your workspace opens.</p>}
        <ErrorText error={registerMutation.error} />
        <Button type="submit" className="w-full" loading={registerMutation.isPending}>
          {inviteToken ? 'Join workspace' : 'Create account'}
        </Button>
      </form>
      {!inviteToken && (
        <div className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-medium text-blue-700 dark:text-blue-400">
          <Link className="hover:underline" to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Log in</Link>
          <Link className="hover:underline" to="/try-demo">Try the demo</Link>
        </div>
      )}
    </>
  );
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  return <Shell hideAside={mode === 'login'}><AuthForm mode={mode} key={mode} /></Shell>;
}

export function JoinPage() {
  const { token = '' } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const signedIn = useSignedIn();
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => get<{ workspaceName: string; role: string }>(`/auth/invite/${token}`),
    retry: false
  });
  const accept = useMutation({
    mutationFn: () => post<Me>('/auth/accept-invite', { token }),
    onSuccess: (m) => {
      signedIn(m);
      navigate('/');
    }
  });

  if (invite.isLoading || me.isLoading) {
    return (
      <Shell>
        <Spinner />
      </Shell>
    );
  }

  if (invite.error) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold tracking-tight">Invite not valid</h1>
        <p className="mt-2 text-sm text-zinc-500">{(invite.error as ApiError).message}</p>
        <Link to="/login" className="mt-6 inline-block text-sm font-medium text-blue-600 dark:text-blue-400">
          Go to sign in →
        </Link>
      </Shell>
    );
  }
  const ws = invite.data!.workspaceName;

  if (me.data) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold tracking-tight">Join {ws}</h1>
        <p className="mt-2 text-sm text-zinc-500">
          You are signed in as {me.data.user.email}. Join <strong>{ws}</strong> as a {invite.data!.role}?
        </p>
        <ErrorText error={accept.error} />
        <div className="mt-6 flex gap-2">
          <Button onClick={() => accept.mutate()} loading={accept.isPending} icon={<CheckCircle2 className="h-4 w-4" />}>
            Join workspace
          </Button>
          <Button variant="secondary" onClick={() => navigate('/')}>
            Not now
          </Button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-6 rounded-lg border border-blue-500/20 bg-blue-500/10 px-3 py-2 text-sm text-blue-700 dark:text-blue-300">
        You’ve been invited to join <strong>{ws}</strong>.
      </div>
      <AuthForm mode="register" inviteToken={token} />
      <p className="mt-6 text-center text-sm text-zinc-500">
        Already have an account?{' '}
        <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to={`/login?next=${encodeURIComponent(`/join/${token}`)}`}>
          Sign in to join
        </Link>
      </p>
    </Shell>
  );
}

export function ResetPage() {
  const { token: legacyToken = '' } = useParams();
  const [token] = useState(() => {
    const incoming = legacyToken || window.location.hash.slice(1);
    if (incoming) return incoming;
    try { return sessionStorage.getItem('sv_reset_token') || ''; } catch { return ''; }
  });
  const signedIn = useSignedIn();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  useEffect(() => {
    if (token) { try { sessionStorage.setItem('sv_reset_token', token); } catch { /* Storage can be blocked. */ } }
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [token]);
  const info = useQuery({ queryKey: ['reset', token], queryFn: () => post<{ email: string }>('/auth/reset/validate', { token }), retry: false, enabled: !!token });
  const submit = useMutation({ mutationFn: () => post<Me | undefined>('/auth/reset', { token, newPassword: password }), onSuccess: (m) => { try { sessionStorage.removeItem('sv_reset_token'); } catch { /* Storage can be blocked. */ } if (m) signedIn(m); navigate(m ? '/' : '/login', { replace: true }); } });

  if (info.isLoading) {
    return (
      <Shell>
        <Spinner />
      </Shell>
    );
  }
  if (!token || info.error) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold tracking-tight">Link expired</h1>
        <p className="mt-2 text-sm text-zinc-500">{info.error ? (info.error as Error).message : 'This reset link is invalid or has expired.'}</p>
        <Link to="/login" className="mt-6 inline-block text-sm font-medium text-blue-600 dark:text-blue-400">
          Go to sign in →
        </Link>
      </Shell>
    );
  }
  return (
    <Shell>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1.5 text-sm text-zinc-500">For {info.data!.email}. You’ll be signed out everywhere else.</p>
      <form
        className="mt-8 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit.mutate();
        }}
      >
        <Field label="New password" htmlFor="np" hint="At least 10 characters, mixing letters with numbers or symbols.">
          <Input id="np" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorText error={submit.error} />
        <Button type="submit" className="w-full" loading={submit.isPending}>
          Set password and sign in
        </Button>
      </form>
    </Shell>
  );
}

export function ForgotPasswordPage() {
  const cfg = useAuthConfig();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const request = useMutation({
    mutationFn: () => post<{ accepted: boolean; message: string }>('/auth/forgot-password', { email: email.trim() })
  });
  const available = cfg.data?.passwordRecovery?.available;

  if (sent) {
    return (
      <Shell hideAside>
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          {request.data?.message ?? 'If an account exists for that address, a reset link is on its way.'} The link expires in two hours and can be used once.
        </p>
        <p className="mt-3 text-sm text-zinc-500">Didn’t arrive? Check your spam folder, then try again.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => { setSent(false); setEmail(''); }}>Use a different address</Button>
          <Link to="/login" className="inline-flex min-h-10 items-center rounded-md px-4 text-sm font-semibold text-blue-700 dark:text-blue-400">Back to log in</Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell hideAside>
      <Link to="/login" className="mb-6 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-blue-700 hover:underline dark:text-blue-400">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to log in
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Forgot your password?</h1>
      {available !== false && <p className="mt-1.5 text-sm text-zinc-500">Enter the email address on your account and we’ll send a reset link.</p>}

      {cfg.data && available === false && (
        <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Email delivery is not configured on this server, so a reset link cannot be sent. Ask your workspace administrator to send one from Settings › Team, or contact the operator of this deployment.
        </p>
      )}

      {available !== false && <form
        className="mt-7 space-y-4"
        onSubmit={(e) => { e.preventDefault(); request.mutate(undefined, { onSuccess: () => setSent(true) }); }}
      >
        <Field label="Email address" htmlFor="forgot-email">
          <Input
            id="forgot-email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />
        </Field>
        <ErrorText error={request.error} />
        <Button type="submit" className="w-full" loading={request.isPending}>Send reset link</Button>
      </form>}

      <p className="mt-6 text-center text-sm text-zinc-500">
        Remembered it? <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to="/login">Log in</Link>
        {' · '}
        <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to="/signup">Get Started</Link>
      </p>
    </Shell>
  );
}

export function VerifyEmailPage() {
  const [token] = useState(() => typeof window === 'undefined' ? '' : window.location.hash.slice(1));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [state, setState] = useState<'checking' | 'verified' | 'failed'>('checking');
  const [message, setMessage] = useState('');
  const verification = useRef<Promise<{ verified: boolean; signedIn: boolean }> | null>(null);

  useEffect(() => {
    if (!token) { setState('failed'); setMessage('This link is missing its verification token.'); return; }
    let active = true;
    verification.current ??= post('/auth/verify-email', { token });
    void verification.current.then((result) => {
        if (!active) return;
        setState('verified');
        if (result.signedIn) void queryClient.invalidateQueries({ queryKey: keys.me });
        // Keep the token out of the address bar and history.
        window.history.replaceState(window.history.state, '', '/verify-email');
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState('failed');
        setMessage(error instanceof Error ? error.message : 'This verification link is invalid or has expired.');
      });
    return () => { active = false; };
  }, [token, queryClient]);

  return (
    <Shell hideAside>
      {state === 'checking' && <Spinner label="Confirming your email address" />}
      {state === 'verified' && (
        <>
          <CheckCircle2 className="h-10 w-10 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">Email confirmed</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">Your address is verified. Your workspace is ready.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={() => navigate('/')}>Go to my workspace</Button>
            <Link to="/login" className="inline-flex min-h-10 items-center rounded-md px-4 text-sm font-semibold text-blue-700 dark:text-blue-400">Log in</Link>
          </div>
        </>
      )}
      {state === 'failed' && (
        <>
          <h1 className="text-2xl font-semibold tracking-tight">Verification link not valid</h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{message}</p>
          <p className="mt-2 text-sm text-zinc-500">Verification links can be used once and expire after 24 hours. Sign in and request a new one from your account.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/login" className="inline-flex min-h-10 items-center rounded-md bg-blue-700 px-4 text-sm font-semibold text-white">Log in</Link>
            <Link to="/signup" className="inline-flex min-h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold dark:border-zinc-700">Get Started</Link>
          </div>
        </>
      )}
    </Shell>
  );
}
