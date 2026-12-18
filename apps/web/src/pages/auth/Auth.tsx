import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lightbulb,
  LineChart,
  Mail,
  Rocket,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import {
  CURRENCIES,
  INITIAL_FOUNDER_EMAIL,
  currencySymbol,
  type CurrencyCode,
  type Me
} from '@sv/shared';
import { ApiError, get, post } from '../../api/client';
import { adminDestination, safeReturnPath } from '../../lib/returnPath';
import { useMe, useResetSession } from '../../api/hooks';
import { Button, Field, Input, Select, Spinner, cx } from '../../components/ui';
import { LaunchCountdownBanner } from '../../components/LaunchCountdown';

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
    <div className={cx("grid min-h-full bg-white dark:bg-zinc-950", !hideAside && "lg:grid-cols-2")}>
      <div className="flex flex-col justify-center px-4 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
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
            ].map((s, i) => (
              <div key={s.title} className="flex gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <s.icon className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">Step {i + 1}</p>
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
  const reset = useResetSession();
  return (me: Me) => reset(me);
}

function getPasswordStrength(pw: string) {
  const hasMinLength = pw.length >= 10;
  const hasLetter = /[a-zA-Z]/.test(pw);
  const hasOther = /[^a-zA-Z]/.test(pw);
  const hasBoth = hasLetter && hasOther;
  const isLong = pw.length >= 14;

  let score = 0;
  if (hasMinLength) score++;
  if (hasBoth) score++;
  if (isLong && /[0-9]/.test(pw) && /[^a-zA-Z0-9]/.test(pw)) score++;

  let label = '';
  if (pw.length > 0) {
    if (score <= 1) label = 'Weak';
    else if (score === 2) label = 'Good';
    else label = 'Strong';
  }

  return {
    hasMinLength,
    hasLetter,
    hasOther,
    hasBoth,
    isValid: hasMinLength && hasBoth,
    score,
    label
  };
}

function StepIndicator({ currentStep }: { currentStep: 1 | 2 }) {
  const steps = [
    { number: 1, label: 'Account' },
    { number: 2, label: 'Finish sign-up' }
  ];

  return (
    <div className="mb-8" aria-label="Sign up progress">
      <div className="flex items-center justify-between">
        {steps.map((s, idx) => {
          const isDone = currentStep > s.number;
          const isActive = currentStep === s.number;
          return (
            <div key={s.number} className="flex flex-1 items-center">
              <div className="flex flex-col items-center">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                    isDone
                      ? 'bg-emerald-600 text-white'
                      : isActive
                        ? 'bg-blue-600 text-white ring-4 ring-blue-100 dark:ring-blue-900/50'
                        : 'border border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-500'
                  }`}
                >
                  {isDone ? <Check className="h-4 w-4 stroke-[3]" /> : s.number}
                </div>
                <span
                  className={`mt-1.5 text-[11px] font-medium tracking-tight ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400 font-semibold'
                      : isDone
                        ? 'text-zinc-700 dark:text-zinc-300'
                        : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {s.label}
                </span>
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={`mx-2 h-0.5 flex-1 transition-colors ${
                    currentStep > s.number ? 'bg-emerald-500' : 'bg-zinc-200 dark:bg-zinc-800'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface AuthFormProps {
  mode: 'login' | 'register';
  inviteToken?: string;
  step?: 1 | 2;
  onStepChange?: (step: 1 | 2) => void;
}

function TermsConsent({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="flex items-start gap-2.5 rounded-lg border border-zinc-200 p-3 text-xs leading-5 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
    <input type="checkbox" className="mt-0.5" checked={checked} onChange={event => onChange(event.target.checked)} />
    <span>
      I agree to the{' '}
      <Link to="/terms" target="_blank" className="font-semibold text-blue-700 underline dark:text-blue-400">Terms of Service</Link>{' '}and{' '}
      <Link to="/privacy" target="_blank" className="font-semibold text-blue-700 underline dark:text-blue-400">Privacy Policy</Link>.
    </span>
  </label>;
}

function AuthForm({ mode, inviteToken, step = 1, onStepChange }: AuthFormProps) {
  const adminLogin = useLocation().pathname === '/admin/login';
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const signedIn = useSignedIn();

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    workspaceName: '',
    workspaceMode: 'solo' as 'solo' | 'team',
    currency: 'USD' as CurrencyCode
  });

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  // Set once registration returns the one-time recovery pack; the workspace
  // opens only after the user confirms the pack was saved.
  const [packResult, setPackResult] = useState<PackResult | null>(null);
  const [packSaved, setPackSaved] = useState(false);
  const [packAckPending, setPackAckPending] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setClientError(null);
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const cfg = useAuthConfig();

  const loginMutation = useMutation({
    mutationFn: async () => {
      // Routing hint in the explicitly enabled local experiment only. This does
      // not grant access: the separate founder endpoint verifies password + MFA.
      if (!adminLogin && import.meta.env.VITE_FOUNDER_AUTH_EXPERIMENTAL === 'true' && form.email.trim().toLowerCase() === INITIAL_FOUNDER_EMAIL) {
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
      const next = params.get('next');
      if (adminLogin) {
        navigate(adminDestination(next) ?? '/intelligence', { replace: true });
        return;
      }
      navigate(safeReturnPath(next) ?? (result.me.user.isAdmin ? '/admin' : result.me.workspace.mode === 'solo' ? '/workspace' : '/'));
    }
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      post<PackResult>('/auth/register', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        acceptedTerms: true,
        ...(inviteToken
          ? { inviteToken }
          : {
              workspaceName: form.workspaceName.trim() || undefined,
              workspaceMode: form.workspaceMode,
              currency: form.currency
            })
      })
  });

  const passwordStrength = getPasswordStrength(form.password);
  const suggestedWorkspaceName = form.name.trim() ? `${form.name.trim().split(' ')[0]}'s workspace` : 'Acme Products';

  const validateStep1 = () => {
    if (!form.name.trim()) {
      setClientError('Please enter your full name.');
      return false;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(form.email.trim())) {
      setClientError('Please enter a valid email address.');
      return false;
    }
    if (!passwordStrength.isValid) {
      setClientError('Password must be at least 10 characters and mix letters with numbers or symbols.');
      return false;
    }
    if (form.password !== form.confirmPassword) {
      setClientError('Passwords do not match.');
      return false;
    }
    setClientError(null);
    return true;
  };

  function registerAccount() {
    if (!acceptedTerms) {
      setClientError('Accept the Terms of Service and Privacy Policy to create your account.');
      return;
    }
    setClientError(null);
    registerMutation.mutate(undefined, {
      onSuccess: (result) => {
        // Account created and signed in. Show the one-time recovery pack;
        // the workspace opens after the user confirms the pack is saved.
        setPackResult(result);
      }
    });
  }

  const handleStep1Next = (event: FormEvent) => {
    event.preventDefault();
    if (!validateStep1()) return;
    if (inviteToken) registerAccount();
    else onStepChange?.(2);
  };

  const handleStep2Submit = (event: FormEvent) => {
    event.preventDefault();
    if (validateStep1()) registerAccount();
  };

  const handleLoginSubmit = (event: FormEvent) => {
    event.preventDefault();
    loginMutation.mutate();
  };

  const next = params.get('next');
  const signupClosed = mode === 'register' && !packResult && !inviteToken && Boolean(cfg.data) && cfg.data?.allowSignup === false;
  const emailVerificationRequired = Boolean(cfg.data?.emailVerification?.required);

  if (mode === 'register' && !packResult && !inviteToken && cfg.isLoading) return <Spinner label="Checking sign-up availability" />;
  if (mode === 'register' && !packResult && !inviteToken && cfg.isError) return <div><h1 className="text-2xl font-semibold">Unable to check sign-up</h1><p role="alert" className="mt-3 text-sm text-zinc-500">We couldn’t check whether account creation is available.</p><div className="mt-5 flex flex-wrap gap-3"><Button variant="secondary" onClick={() => void cfg.refetch()}>Try again</Button><Link to="/login" className="py-2 text-sm font-semibold text-blue-700">Log in</Link></div></div>;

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
        <h1 className="text-2xl font-semibold tracking-tight">{adminLogin ? 'System administrator sign-in' : 'Welcome back'}</h1>
        <p className="mt-1.5 text-sm text-zinc-500">{adminLogin ? 'Use your Solution Velocity system administrator account to access SV Intelligence and administration.' : 'Log in to keep your products moving.'}</p>

        {!adminLogin && cfg.data?.launchPeriod && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span className="font-semibold">New here?</span> Account creation is open during the launch period — no payment details needed.{' '}
            <Link className="font-semibold underline" to="/signup">Get Started</Link>
          </div>
        )}

        <form onSubmit={handleLoginSubmit} className="mt-8 space-y-4">
          <Field label="Work email" htmlFor="login-email">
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
                className="absolute right-0 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md text-zinc-600 dark:text-zinc-300 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>

          <ErrorText error={loginMutation.error} />

          <Button type="submit" className="w-full" loading={loginMutation.isPending}>
            {adminLogin ? 'Sign in as system administrator' : 'Log in'}
          </Button>
        </form>

        <div className="mt-6 space-y-3 text-center text-sm">
          <p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to="/forgot-password">
                Forgot your password?
              </Link>
              <Link className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400" to="/recover">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Use a recovery code
              </Link>
            </div>
          </p>
          {adminLogin ? <Link className="block text-blue-700 underline" to="/login">Regular user login</Link> : (
          <p className="text-zinc-500">
            Don’t have an account?{' '}
            <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to={`/signup${next ? `?next=${encodeURIComponent(next)}` : ''}`}>
              Get Started
            </Link>
          </p>
          )}
        </div>
      </>
    );
  }

  if (packResult) {
    const nextPath = inviteToken ? '/' : safeReturnPath(params.get('next')) ?? (form.workspaceMode === 'solo' ? '/workspace' : '/');
    const downloadPack = () => {
      const blob = new Blob([packResult.recoveryPackText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'solution-velocity-recovery-pack.txt';
      a.click();
      URL.revokeObjectURL(url);
    };
    const acknowledge = () => {
      setPackAckPending(true);
      post<{ recoveryPackAcked: boolean }>('/auth/recovery-pack/ack', { acknowledged: true })
        .then(() => { window.location.replace(nextPath); })
        .catch((error: unknown) => {
          setPackAckPending(false);
          setClientError(error instanceof Error ? error.message : 'Could not confirm. Try again.');
        });
    };
    return (
      <div className="space-y-4">
        <ShieldCheck className="size-9 text-blue-700 dark:text-blue-400" aria-hidden="true" />
        <h1 className="text-2xl font-semibold tracking-tight">Save your recovery pack</h1>
        <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Your account is ready — no email confirmation is needed. Your recovery pack contains
          <strong> ten one-time recovery codes</strong> you can use if you ever forget your password.
          It does <strong>not</strong> contain your password.
        </p>
        {packResult.emailDelivery === 'sent' && (
          <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/20 dark:text-blue-200">
            <Mail className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
            We also emailed an optional confirmation link for {packResult.recoveryPack.accountEmail}. You can ignore it — your account already works.
          </p>
        )}
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Your recovery codes</p>
          <ol className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2" aria-label="Recovery codes">
            {packResult.recoveryPack.codes.map((code, index) => (
              <li key={code} className="rounded-md bg-white px-2 py-1 font-mono text-sm tracking-wide text-zinc-800 ring-1 ring-zinc-200 dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800">
                <span className="mr-2 text-zinc-400">{index + 1}.</span>{code}
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" icon={<Download className="h-4 w-4" aria-hidden="true" />} onClick={downloadPack}>
              Download recovery pack
            </Button>
          </div>
          <p className="mt-3 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
            Keep it somewhere safe and private — a password manager or a printed copy in a sealed envelope.
            Do not email it or share it. Generating a new pack from Settings later disables these codes.
          </p>
        </div>
        {clientError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{clientError}</p>}
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 p-3 text-sm leading-6 dark:border-zinc-700">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-blue-600"
            checked={packSaved}
            onChange={(event) => { setPackSaved(event.target.checked); setClientError(null); }}
          />
          <span>{RECOVERY_PACK_ACK}</span>
        </label>
        <Button type="button" disabled={!packSaved || packAckPending} loading={packAckPending} onClick={acknowledge}>
          Continue to My Workspace
        </Button>
      </div>
    );
  }

  // ── Mode: Register (Multi-Step Flow) ──────────────────────────────────────
  return (
    <>
      {!inviteToken && <StepIndicator currentStep={step} />}

      {step === 1 && (
        <>
          {!inviteToken && <LaunchCountdownBanner />}
          <h1 className="text-2xl font-semibold tracking-tight">
            {inviteToken ? 'Join workspace' : 'Get Started'}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-500">
            {inviteToken
              ? 'Complete your profile details to join the workspace.'
              : 'Step 1 of 2 · Your details'}
          </p>
          {!inviteToken && cfg.data?.launchPeriod && (
            <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              Create your account and start your product development journey. No credit card, no payment details, no waiting list.
            </p>
          )}

          <form onSubmit={handleStep1Next} className="mt-6 space-y-4">
            <Field label="Your name" htmlFor="register-name">
              <Input
                id="register-name"
                autoComplete="name"
                required
                value={form.name}
                onChange={set('name')}
                placeholder="Maya Patel"
              />
            </Field>

            <Field label="Email address" htmlFor="register-email">
              <Input
                id="register-email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                required
                value={form.email}
                onChange={set('email')}
                placeholder="you@company.com"
              />
            </Field>

            <Field
              label="Password"
              htmlFor="register-password"
              hint="At least 10 characters, mixing letters with numbers or symbols."
            >
              <div className="relative">
                <Input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={10}
                  value={form.password}
                  onChange={set('password')}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md text-zinc-600 dark:text-zinc-300 hover:text-zinc-600 dark:hover:text-zinc-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {form.password.length > 0 && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <div className="flex flex-1 gap-1">
                      {[1, 2, 3].map((barIdx) => {
                        const active = passwordStrength.score >= barIdx;
                        const color =
                          passwordStrength.score === 1
                            ? 'bg-rose-500'
                            : passwordStrength.score === 2
                              ? 'bg-amber-500'
                              : 'bg-emerald-500';
                        return (
                          <div
                            key={barIdx}
                            className={`h-1.5 flex-1 rounded-full transition-colors ${
                              active ? color : 'bg-zinc-200 dark:bg-zinc-800'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      {passwordStrength.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <span
                      className={`flex items-center gap-1 ${
                        passwordStrength.hasMinLength
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          passwordStrength.hasMinLength ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600'
                        }`}
                      />
                      10+ characters
                    </span>
                    <span
                      className={`flex items-center gap-1 ${
                        passwordStrength.hasBoth
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          passwordStrength.hasBoth ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600'
                        }`}
                      />
                      Letters & numbers/symbols
                    </span>
                  </div>
                </div>
              )}
            </Field>

            <Field label="Confirm password" htmlFor="confirm-password">
              <div className="relative">
                <Input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={form.confirmPassword}
                  onChange={set('confirmPassword')}
                  className="pr-10"
                  placeholder="Repeat your password"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-0 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md text-zinc-600 dark:text-zinc-300 hover:text-zinc-600 dark:hover:text-zinc-200"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {form.confirmPassword.length > 0 && (
                <div className="mt-1">
                  {form.confirmPassword === form.password ? (
                    <span className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3 w-3 stroke-[2.5]" /> Passwords match
                    </span>
                  ) : (
                    <span className="text-xs text-rose-500">Passwords do not match</span>
                  )}
                </div>
              )}
            </Field>

            {inviteToken && <TermsConsent checked={acceptedTerms} onChange={value => { setAcceptedTerms(value); setClientError(null); }} />}

            {clientError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{clientError}</p>}
            <ErrorText error={registerMutation.error} />

            <Button
              type="submit"
              className="w-full"
              loading={registerMutation.isPending}
            >
              {inviteToken ? 'Join workspace' : 'Continue'}
            </Button>
          </form>

          {!inviteToken && (
            <p className="mt-4 text-center text-sm text-zinc-500">
              Already have an account?{' '}
              <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to={`/login${next || params.get('demo') === '1' ? `?next=${encodeURIComponent(next || '/try-demo')}` : ''}`}>
                Log in
              </Link>
            </p>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="text-2xl font-semibold tracking-tight">Finish signing up</h1>
          <p className="mt-1.5 text-sm text-zinc-500">Step 2 of 2 · Create your workspace</p>

          <form onSubmit={handleStep2Submit} className="mt-6 space-y-4">
            <details className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-700">
              <summary className="cursor-pointer font-medium">Customize workspace (optional)</summary>
              <div className="mt-3 space-y-3">
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">Workspace type</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {([{ value: 'solo', title: 'Personal workspace', detail: 'For your own work. Other members cannot be added.' }, { value: 'team', title: 'Team workspace', detail: 'Invite people and collaborate with roles.' }] as const).map((option) => (
                      <label key={option.value} className={cx('cursor-pointer rounded-lg border p-3', form.workspaceMode === option.value ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30' : 'border-zinc-200 dark:border-zinc-700')}>
                        <span className="flex items-center gap-2 text-sm font-medium"><input type="radio" name="workspaceMode" value={option.value} checked={form.workspaceMode === option.value} onChange={() => setForm((f) => ({ ...f, workspaceMode: option.value }))} />{option.title}</span>
                        <span className="mt-1 block text-xs text-zinc-500">{option.detail}</span>
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-zinc-500">The type cannot be changed later, but you can create another workspace. System administrators retain their existing access.</p>
                </fieldset>
                <Field
                  label="Workspace name"
                  htmlFor="ws"
                  hint={`Defaults to "${suggestedWorkspaceName}" if left blank`}
                >
                  <Input
                    id="ws"
                    value={form.workspaceName}
                    onChange={set('workspaceName')}
                    placeholder={suggestedWorkspaceName}
                  />
                </Field>

                <Field label="Primary currency" htmlFor="cur" hint="Currency used for costs, pricing and margins.">
                  <Select
                    id="cur"
                    value={form.currency}
                    onChange={set('currency')}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c} ({currencySymbol(c)})
                      </option>
                    ))}
                  </Select>
                </Field>

              </div>
            </details>

            <TermsConsent checked={acceptedTerms} onChange={value => { setAcceptedTerms(value); setClientError(null); }} />

            {clientError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{clientError}</p>}
            <ErrorText error={registerMutation.error} />

            {emailVerificationRequired && (
              <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/20 dark:text-blue-200">
                <Mail className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                We’ll email you a link to confirm your address before your workspace opens. No payment details are required at any point.
              </p>
            )}

            <div className="flex gap-2 pt-2">
              <Button
                variant="secondary"
                type="button"
                onClick={() => onStepChange?.(1)}
                icon={<ArrowLeft className="h-4 w-4" />}
              >
                Back
              </Button>
              <Button
                type="submit"
                className="flex-1"
                loading={registerMutation.isPending}
              >
                Create account
              </Button>
            </div>
          </form>
        </>
      )}

    </>
  );
}

/** Registration result carrying the one-time recovery pack. */
type PackResult = Me & {
  emailDelivery: 'sent' | 'unavailable' | 'failed' | 'not_required';
  recoveryPack: { accountId: string; accountEmail: string; createdAt: string; codes: string[] };
  recoveryPackText: string;
};

const RECOVERY_PACK_ACK =
  'I understand that email verification is not required for my account. My recovery pack contains my account recovery codes, not my password. I am responsible for keeping these codes secure. If I lose access to my password and all recovery codes, account recovery may not be possible.';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const [step, setStep] = useState<1 | 2>(1);

  return (
    <Shell hideAside={mode === 'login'}>
      <AuthForm mode={mode} step={step} onStepChange={setStep} />
    </Shell>
  );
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
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (token) { try { sessionStorage.setItem('sv_reset_token', token); } catch { /* Storage can be blocked. */ } }
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [token]);
  const info = useQuery({ queryKey: ['reset', token], queryFn: () => post<{ email: string }>('/auth/reset/validate', { token }), retry: false, enabled: !!token });
  const submit = useMutation({ mutationFn: () => post<Me | undefined>('/auth/reset', { token, newPassword: password }), onSuccess: (m) => { try { sessionStorage.removeItem('sv_reset_token'); } catch { /* Storage can be blocked. */ } if (m) signedIn(m); navigate(m ? m.workspace.mode === 'solo' ? '/workspace' : '/' : '/login', { replace: true }); } });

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
          <div className="relative">
            <Input id="np" className="pr-12" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md"
              aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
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
        <h1 aria-live="polite" className="text-2xl font-semibold tracking-tight">Check your email</h1>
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
      <p className="mt-1.5 text-sm text-zinc-500">Enter the email address on your account and we’ll send a reset link.</p>

      {cfg.data && available === false && (
        <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Email delivery is not configured on this server, so a reset link cannot be sent. Ask your workspace administrator to send one from Settings › Team, or contact the operator of this deployment.
        </p>
      )}

      <form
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
      </form>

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
  const signedIn = useSignedIn();
  const navigate = useNavigate();
  const [state, setState] = useState<'checking' | 'verified' | 'failed'>('checking');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) { setState('failed'); setMessage('This link is missing its verification token.'); return; }
    let active = true;
    post<{ verified: boolean; signedIn?: boolean } & Partial<Me>>('/auth/verify-email', { token })
      .then((result) => {
        if (!active) return;
        setState('verified');
        // The API issues a session when verification completes sign-in; adopt it.
        if ('user' in result && result.user) signedIn(result as Me);
        // Keep the token out of the address bar and history.
        window.history.replaceState(window.history.state, '', '/verify-email');
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState('failed');
        setMessage(error instanceof Error ? error.message : 'This verification link is invalid or has expired.');
      });
    return () => { active = false; };
  }, [token, signedIn]);

  return (
    <Shell hideAside>
      {state === 'checking' && <Spinner label="Confirming your email address" />}
      {state === 'verified' && (
        <>
          <CheckCircle2 className="h-10 w-10 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">Email confirmed</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">Your address is verified. Your workspace is ready.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={() => navigate('/workspace-entry')}>Go to my workspace</Button>
            <Link to="/login" className="inline-flex min-h-10 items-center rounded-md px-4 text-sm font-semibold text-blue-700 dark:text-blue-400">Log in</Link>
          </div>
        </>
      )}
      {state === 'failed' && (
        <>
          <h1 className="text-2xl font-semibold tracking-tight">Verification link not valid</h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{message}</p>
          <p className="mt-2 text-sm text-zinc-500">Verification links can be used once and expire after 24 hours. If your account is pending, log in with your password to request another link.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/login" className="inline-flex min-h-10 items-center rounded-md bg-blue-700 px-4 text-sm font-semibold text-white">Log in</Link>
            <Link to="/signup" className="inline-flex min-h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold dark:border-zinc-700">Get Started</Link>
          </div>
        </>
      )}
    </Shell>
  );
}

export function RecoverPage() {
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [clientError, setClientError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const mutation = useMutation({
    mutationFn: () => post<{ ok: boolean; message: string }>('/auth/recover', { identifier: identifier.trim(), code: code.trim(), newPassword })
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setClientError(null);
    if (newPassword.length < 10 || !/[a-zA-Z]/.test(newPassword) || !/[^a-zA-Z]/.test(newPassword)) {
      setClientError('Use at least 10 characters and mix letters with numbers or symbols.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setClientError('The passwords do not match.');
      return;
    }
    mutation.mutate(undefined, { onSuccess: () => setDone(true) });
  };

  if (done) {
    return (
      <Shell>
        <CheckCircle2 className="size-9 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">Password updated</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Your recovery code has been used and every other signed-in session was signed out.
          Sign in with your new password.
        </p>
        <Link to="/login" className="mt-6 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          Go to sign in
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <KeyRound className="size-9 text-blue-700 dark:text-blue-400" aria-hidden="true" />
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Recover your account</h1>
      <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
        Enter your account email (or the account identifier from your recovery pack) and one unused
        recovery code, then choose a new password. Each code works once. This does not need email access.
      </p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <Field label="Account email or identifier" htmlFor="recover-identifier">
          <Input id="recover-identifier" autoComplete="username" value={identifier} onChange={(e) => { setIdentifier(e.target.value); setClientError(null); }} required />
        </Field>
        <Field label="Recovery code" htmlFor="recover-code">
          <Input id="recover-code" autoComplete="one-time-code" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" value={code} onChange={(e) => { setCode(e.target.value); setClientError(null); }} required />
        </Field>
        <Field label="New password" htmlFor="recover-password">
          <Input id="recover-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => { setNewPassword(e.target.value); setClientError(null); }} required />
        </Field>
        <Field label="Confirm new password" htmlFor="recover-confirm">
          <Input id="recover-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => { setConfirmPassword(e.target.value); setClientError(null); }} required />
        </Field>
        {clientError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{clientError}</p>}
        <ErrorText error={mutation.error} />
        <Button type="submit" loading={mutation.isPending} className="w-full">Set new password</Button>
      </form>
      <p className="mt-5 text-center text-sm text-zinc-500">
        No recovery codes?{' '}
        <Link className="font-medium text-blue-600 hover:underline dark:text-blue-400" to="/forgot-password">
          Try email reset instead
        </Link>{' '}
        (confirmed addresses only)
      </p>
    </Shell>
  );
}
