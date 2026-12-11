import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { BookOpen, ChevronDown, Compass, House, PenTool, Cookie, FolderKanban, LayoutGrid, Layers, LogOut, Mic, Moon, Network, Package, Plus, Route, Settings, Shield, Sparkles, Sun, Trophy, Truck } from 'lucide-react';
import { DEFAULT_APP_LAYOUT, type Me, type Project } from '@sv/shared';
import { get, post } from '../api/client';
import { useAppLayout, useResetSession, useSession } from '../api/hooks';
import { openCookiePreferences } from '../lib/cookieConsent';
import { useTheme } from '../lib/theme';
import { Logo } from '../pages/auth/Auth';
import { NotificationBell } from './NotificationBell';
import { NewProductModal } from './NewProductModal';
import { NewProjectModal } from './journey/NewProjectModal';
import { ProjectHeader } from './ProjectHeader';
import { QuickActions } from './QuickActions';
import { VoiceDictationModal } from './VoiceDictationModal';
import { useToast } from './Toast';
import { Button, cx, IconButton } from './ui';

const NewProductCtx = createContext<() => void>(() => {});
export const useNewProduct = () => useContext(NewProductCtx);

const VoiceDictationCtx = createContext<() => void>(() => {});
export const useVoiceDictation = () => useContext(VoiceDictationCtx);

const NAV = [
  { to: '/', label: 'Journey', icon: Route, end: true },
  { to: '/designs', label: 'Design Studio', icon: PenTool },
  { to: '/assistant', label: 'Orbit', icon: Sparkles }
];

const WORKSPACE_NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/materials', label: 'Materials', icon: Layers },
  { to: '/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/teamwork-graph', label: 'Teamwork Graph', icon: Network },
  { to: '/achievements', label: 'Achievements', icon: Trophy }
];

const menuItem = 'flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-zinc-800';

function HeaderMenu({ label, title, trigger, children }: {
  label: string;
  title?: string;
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="relative" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (open && event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    }}>
      <button ref={button} type="button" aria-label={label} aria-expanded={open} aria-controls={id}
        title={title ?? label} onClick={() => setOpen(value => !value)}
        className={cx('flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-100 aria-expanded:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:aria-expanded:bg-zinc-800', open && 'relative z-40')}>
        {trigger}
      </button>
      {open && <div className="fixed inset-0 z-30" aria-hidden="true" onMouseDown={() => setOpen(false)} />}
      <div hidden={!open} id={id}
        className="absolute right-0 top-full z-40 mt-2 max-h-[calc(100dvh-8rem)] w-56 max-w-[calc(100vw-4rem)] overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        {open && children(() => setOpen(false))}
      </div>
    </div>
  );
}

function ExploreMenu() {
  return <HeaderMenu label="Browse workspace" trigger={<><Compass aria-hidden="true" className="size-[18px]" /><span className="hidden xl:inline">Browse</span><ChevronDown aria-hidden="true" className="hidden size-3.5 xl:block" /></>}>
    {close => <nav aria-label="Workspace tools">
      {WORKSPACE_NAV.map(({ to, label, icon: Icon }) => <NavLink end={to === '/projects'} key={to} to={to} onClick={close}
        className={({ isActive }) => cx(menuItem, isActive && 'bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200')}>
        <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
      </NavLink>)}
      <NavLink to="/help" onClick={close} className={cx(menuItem, 'mt-1 border-t border-zinc-100 dark:border-zinc-800')}>
        <BookOpen aria-hidden="true" className="size-4 shrink-0" /> Help Centre
      </NavLink>
    </nav>}
  </HeaderMenu>;
}

function MyProjectsMenu() {
  const { data: projects } = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const items = (projects ?? []).filter((p) => !p.archived);

  return (
    <HeaderMenu label="My projects" title="My projects" trigger={<><FolderKanban aria-hidden="true" className="size-[18px]" /><span className="hidden xl:inline">Projects</span><ChevronDown aria-hidden="true" className="hidden size-3.5 xl:block" /></>}>
      {close => <nav aria-label="My projects">
        {items.length === 0 ? (
          <p className="px-3 py-2 text-sm text-zinc-500 dark:text-zinc-400">No projects yet</p>
        ) : items.map((project) => (
          <div key={project.id} className="px-1.5 py-1">
            <div className="flex items-center gap-1">
              <NavLink to={`/?project=${project.id}`} onClick={close} className={({ isActive }) => cx(menuItem, isActive && 'bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200')}>
                <FolderKanban aria-hidden="true" className="size-4 shrink-0" /> {project.name}
              </NavLink>
              <button
                type="button"
                aria-label={expanded === project.id ? `Hide ${project.name} sections` : `Show ${project.name} sections`}
                aria-expanded={expanded === project.id}
                onClick={() => setExpanded((current) => (current === project.id ? null : project.id))}
                className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <ChevronDown aria-hidden="true" className={cx('size-4 transition-transform', expanded === project.id && 'rotate-180')} />
              </button>
            </div>
            {expanded === project.id && (
              <div className="ml-3 mt-1 space-y-0.5 border-l border-zinc-200 pl-2 dark:border-zinc-700">
                <NavLink to={`/?project=${project.id}`} onClick={close} className={menuItem}><Route aria-hidden="true" className="size-4 shrink-0" /> Journey</NavLink>
                <NavLink to={`/designs?project=${project.id}`} onClick={close} className={menuItem}><PenTool aria-hidden="true" className="size-4 shrink-0" /> Design</NavLink>
                <NavLink to={`/assistant?project=${project.id}`} onClick={close} className={menuItem}><Sparkles aria-hidden="true" className="size-4 shrink-0" /> Orbit {project.name}</NavLink>
              </div>
            )}
          </div>
        ))}
        <NavLink to="/workspace" onClick={close} className={cx(menuItem, 'mt-1 border-t border-zinc-100 dark:border-zinc-800')}>
          <House aria-hidden="true" className="size-4 shrink-0" /> All projects
        </NavLink>
      </nav>}
    </HeaderMenu>
  );
}

function WorkspaceMenu() {
  const me = useSession();
  const resetSession = useResetSession();
  const toast = useToast();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const switchWs = useMutation({
    mutationFn: (workspaceId: string) => post<Me>('/auth/switch-workspace', { workspaceId }),
    onError: () => window.dispatchEvent(new Event('sv:session-change-failed')),
    onSuccess: (m) => {
      resetSession(m);
      navigate('/');
      toast.success(`Switched to ${m.workspace.name}`);
    }
  });
  const logout = useMutation({
    mutationFn: () => post('/auth/logout'),
    onSettled: () => resetSession(null)
  });

  const initials = me.user.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return (
    <HeaderMenu label="Account and workspace menu" title={me.user.name} trigger={
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200" aria-hidden="true">{initials}</span>
    }>
      {close => <>
        <div className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
          <p className="break-words text-sm font-semibold">{me.user.name}</p>
          <p className="break-words text-xs text-zinc-600 dark:text-zinc-400">{me.workspace.name}</p>
        </div>
        {me.workspaces.length > 1 && <div className="border-b border-zinc-100 py-1 dark:border-zinc-800">
          <p className="px-3 pt-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400">Switch workspace</p>
          {me.workspaces.map(workspace => (
            <button key={workspace.id} disabled={workspace.id === me.workspace.id || switchWs.isPending} className={cx(menuItem, 'justify-between disabled:opacity-60')} onClick={() => {
              if (!window.dispatchEvent(new Event('sv:before-session-change', { cancelable: true }))) return;
              close();
              switchWs.mutate(workspace.id);
            }}>
              <span className="min-w-0 break-words">{workspace.name}</span>
              <span className="shrink-0 text-xs capitalize text-zinc-600 dark:text-zinc-400">{workspace.role}</span>
            </button>
          ))}
        </div>}
        <Link to="/settings" onClick={close} className={menuItem}><Settings aria-hidden="true" className="size-4" /> Settings &amp; team</Link>
        {me.user.isAdmin && <Link to="/admin" onClick={close} className={menuItem}><Shield aria-hidden="true" className="size-4" /> Admin Console</Link>}
        <button onClick={toggle} className={menuItem}>
          {theme === 'dark' ? <Sun aria-hidden="true" className="size-4" /> : <Moon aria-hidden="true" className="size-4" />}
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
        <button onClick={() => { close(); openCookiePreferences(); }} className={menuItem}><Cookie aria-hidden="true" className="size-4" /> Cookie preferences</button>
        <button disabled={logout.isPending} onClick={() => {
          if (window.dispatchEvent(new Event('sv:before-session-change', { cancelable: true }))) logout.mutate();
        }} className={cx(menuItem, 'text-rose-700 dark:text-rose-400')}><LogOut aria-hidden="true" className="size-4" /> Sign out</button>
      </>}
    </HeaderMenu>
  );
}

function WorkspaceHeader({ onNewProject, onNewProduct, onVoice }: { onNewProject: () => void; onNewProduct: () => void; onVoice: () => void }) {
  const me = useSession();
  const location = useLocation();
  const navigation = me.demo ? NAV.slice(0, 1) : NAV;
  return (
    <header className="relative z-40 shrink-0 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mx-auto grid max-w-[1600px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 px-2 sm:gap-x-3 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex min-h-14 min-w-0 items-center gap-3 lg:min-h-16">
          <Link to="/" aria-label="Solution Velocity home" className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-blue-500">
            <Logo className="max-[380px]:[&>span:last-child]:sr-only max-[380px]:[&>span:first-child]:w-10" />
          </Link>
          <NavLink to="/workspace" className={({ isActive }) => cx('hidden rounded px-2 py-1 text-sm font-semibold sm:inline', isActive ? 'text-[#16598d] dark:text-blue-200' : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800')}>My Workspace</NavLink>
          <span className="hidden min-w-0 truncate border-l border-zinc-200 pl-3 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400 2xl:block">{me.workspace.name}</span>
        </div>
        <nav aria-label="Main" className="col-span-2 row-start-2 mb-2 flex w-full gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800/70 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:mb-0 lg:w-auto">
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx(
              'flex min-h-10 min-w-0 flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-center text-xs font-semibold leading-tight outline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-500 sm:px-4 sm:text-sm lg:flex-none',
              isActive ? 'bg-white text-[#16598d] shadow-sm dark:bg-zinc-700 dark:text-blue-200' : 'text-zinc-600 hover:bg-white/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-700/70'
            )}>
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end sm:gap-1 lg:col-start-3">
          {me.workspace.role !== 'member' && (
            <Button size="sm" aria-label="New project" icon={<Plus aria-hidden="true" className="size-4" />} onClick={onNewProject} className="min-h-9 px-2.5">
              <span className="hidden lg:inline">New project</span>
            </Button>
          )}
          <QuickActions onNew={onNewProduct} />
          {!me.demo && <IconButton className="grid size-9 place-items-center" label="Voice capture" onClick={onVoice}><Mic aria-hidden="true" className="size-4" /></IconButton>}
          <NotificationBell />
          <MyProjectsMenu key={location.key} />
          <ExploreMenu key={location.key} />
          <WorkspaceMenu key={`account-${location.key}`} />
        </div>
      </div>
    </header>
  );
}

function DemoNotice({ expiresAt }: { expiresAt: string }) {
  const toast = useToast();
  const exit = useMutation({ mutationFn: () => post('/auth/logout'), onSuccess: () => { window.location.assign('/'); }, onError: (error: Error) => toast.error(error.message) });
  return <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100" role="status"><p><strong>Temporary demo.</strong> Changes stay here and expire at {new Date(expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Don’t enter sensitive information; system administrators retain access. Voice and AI features are unavailable in the demo.</p><Button size="sm" variant="secondary" loading={exit.isPending} onClick={() => exit.mutate()}>Exit demo</Button></div>;
}

export function Layout() {
  const me = useSession();
  const [newOpen, setNewOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const { data: appLayout } = useAppLayout();
  const layout = appLayout ?? DEFAULT_APP_LAYOUT;

  return (
    <NewProductCtx.Provider value={() => setNewOpen(true)}>
      <VoiceDictationCtx.Provider value={() => setVoiceOpen(true)}>
        <div className="flex h-full min-w-0 flex-col">
          <a href="#workspace-content" className="sr-only z-50 rounded bg-white px-4 py-2 text-blue-900 focus:not-sr-only focus:absolute focus:left-2 focus:top-2">Skip to content</a>
          <WorkspaceHeader onNewProject={() => setNewProjectOpen(true)} onNewProduct={() => setNewOpen(true)} onVoice={() => setVoiceOpen(true)} />
          <main id="workspace-content" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[#f6f8fa] dark:bg-zinc-950">
            {me.demo && <DemoNotice expiresAt={me.demo.expiresAt} />}
            <ProjectHeader />
            <div className={cx('h-full min-h-full', layout.contentWidth === 'constrained' && 'mx-auto w-full max-w-7xl')}><Outlet /></div>
          </main>
        </div>
        {newOpen && <NewProductModal onClose={() => setNewOpen(false)} />}
        {newProjectOpen && <NewProjectModal onClose={() => setNewProjectOpen(false)} />}
        {voiceOpen && <VoiceDictationModal onClose={() => setVoiceOpen(false)} />}
      </VoiceDictationCtx.Provider>
    </NewProductCtx.Provider>
  );
}
