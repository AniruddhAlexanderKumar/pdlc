import { ArrowDown, ArrowRight, ArrowUpRight, Check, ClipboardCheck, GitBranch, Layers3, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { PublicBrand } from '../components/marketing/PublicBrand';
import { EducationSection } from '../components/marketing/EducationSection';
import { openCookiePreferences } from '../lib/cookieConsent';

const primary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-[#113c55] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0a2b40] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185]';
const secondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-[#b9cdd3] bg-white px-5 text-sm font-semibold text-[#113c55] transition-colors hover:bg-[#eaf4f3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185]';
const textLink = 'inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#165b70] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185]';
const section = 'scroll-mt-32 px-5 py-14 sm:px-8 sm:py-20 lg:scroll-mt-24 lg:px-12';
const sectionHeading = 'max-w-xl text-3xl font-semibold leading-[1.09] tracking-[-0.045em] text-[#102f46] sm:text-4xl lg:text-[2.8rem]';

const navLinks = [
  ['#how-it-works', 'How it works'],
  ['#design', 'Design Studio'],
  ['#education', 'Education'],
  ['#faq', 'FAQ']
];

function SiteHeader() {
  return <header className="sticky top-0 z-40 border-b border-[#dae7e8] bg-white/95 backdrop-blur">
    <div className="mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-12">
      <div className="flex min-h-[68px] items-center justify-between gap-2">
        <PublicBrand />
        <nav aria-label="Main navigation" className="hidden items-center gap-8 text-sm font-medium text-slate-600 lg:flex">
          {navLinks.map(([href, label]) => <a key={href} href={href} className="hover:text-[#165b70]">{label}</a>)}
        </nav>
        <div className="flex shrink-0 items-center gap-1 max-[360px]:gap-0 sm:gap-3">
          <Link to="/login" className="whitespace-nowrap px-2 py-3 text-sm font-semibold text-slate-600 hover:text-[#165b70] max-[360px]:px-1.5 max-[360px]:text-xs">Log In</Link>
          <Link to="/signup" className="inline-flex min-h-10 items-center whitespace-nowrap rounded-lg bg-[#113c55] px-3 text-sm font-semibold text-white hover:bg-[#0a2b40] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185] max-[360px]:px-2 max-[360px]:text-xs sm:px-4">Get Started</Link>
        </div>
      </div>
      <nav aria-label="Page sections" className="-mx-5 flex gap-5 overflow-x-auto border-t border-slate-100 px-5 py-2.5 text-xs font-medium text-slate-600 sm:mx-0 sm:px-0 lg:hidden">
        {navLinks.map(([href, label]) => <a key={href} href={href} className="shrink-0">{label}</a>)}
      </nav>
    </div>
  </header>;
}

const screens = {
  journey: {
    label: 'Journey',
    alt: 'The Journey for a modular desk lamp, showing the recommended next step, project progress, and completed discovery work.'
  },
  studio: {
    label: 'Design Studio',
    alt: 'The Design Studio editor showing how a USB-C supply, dimmer, LED module, shade and adjustable arm connect in a lamp concept.'
  },
  assistant: {
    label: 'AI Assistant',
    alt: 'The AI Assistant showing the recorded instructions for the modular desk lamp’s customer validation step.'
  }
};

function ProductScreen({ screen, hero = false }: { screen: keyof typeof screens; hero?: boolean }) {
  const { label, alt } = screens[screen];
  const src = `/product-screens/${screen}.webp`;
  return <figure className={`min-w-0 overflow-hidden rounded-xl border bg-white ${hero ? 'border-[#b2c9ce] shadow-[0_32px_60px_-34px_rgba(16,56,72,0.52)]' : 'border-[#cadade]'}`}>
    <a className="relative block focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#1b7185]" href={src} target="_blank" rel="noopener" aria-label={`Enlarge ${label} screenshot (opens in a new tab)`}>
      <img className="block h-auto w-full" src={src} alt={alt} width={1440} height={860} loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : 'auto'} decoding="async" />
    </a>
    <figcaption className="flex items-center justify-between gap-2 border-t border-[#e0eaec] px-3 py-2.5 text-xs text-slate-600 sm:px-4">
      <span><strong className="font-semibold text-[#143c52]">{label}</strong> <span className="px-1" aria-hidden="true">·</span> Sample project</span>
      <a href={src} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-semibold text-[#165b70] hover:underline" aria-label={`View full-size ${label} screenshot (opens in a new tab)`}>Full size <ArrowUpRight className="size-3" aria-hidden="true" /></a>
    </figcaption>
  </figure>;
}

const faqs = [
  { q: 'Who can use Solution Velocity?', a: 'Students, founders and product teams can plan and document physical products, software, electronics, mechanical designs, research projects and hybrid ideas.' },
  { q: 'Can I try it without an account?', a: 'Yes. Try the demo opens a temporary workspace with sample work. Changes expire after two hours. Create an account for your own projects, Design Studio and AI Assistant.' },
  { q: 'What can I create in Design Studio?', a: 'Create conceptual diagrams and simple 3D models, save versions and export supported models as STL. You can also attach designs from other tools to a Journey step. Use your engineering tools and review process for production designs.' },
  { q: 'What can the AI Assistant help with?', a: 'It can explain a Journey step and summarise saved project work. When a provider is configured, it can draft requirements, tasks and documents for you to review. Built-in project summaries use your saved records.' },
  { q: 'Do I need a credit card?', a: 'The current launch gives access to standard product development features without payment details. Pricing is not currently offered on this website.' }
];

export function LandingPage() {
  return <div className="landing min-h-full bg-white text-[#17384e] selection:bg-[#cdebe8]">
    <a href="#main-content" className="sr-only z-50 bg-white p-3 text-sm font-semibold text-blue-800 focus:not-sr-only focus:fixed focus:left-2 focus:top-2">Skip to content</a>
    <SiteHeader />
    <main id="main-content">
      <section className="border-b border-[#d9e9e9] bg-[#eef6f5] px-5 py-12 sm:px-8 sm:py-16 lg:px-12 lg:py-20">
        <div className="mx-auto grid max-w-[1344px] items-center gap-9 lg:grid-cols-[minmax(0,0.73fr)_minmax(0,1.27fr)] lg:gap-10 xl:gap-14">
          <div className="min-w-0">
            <h1 className="max-w-[13ch] text-[clamp(2.65rem,4.4vw,4.8rem)] font-semibold leading-[1.01] tracking-[-0.062em] text-[#102f46]">Turn your idea into a product.</h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">Describe what you’re building. Get a step-by-step plan, keep your designs and evidence together, and see what to do next.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/signup" className={primary}>Get Started <ArrowRight className="size-4" aria-hidden="true" /></Link>
              <Link to="/try-demo" className={secondary}>Try the demo</Link>
            </div>
            <a href="#how-it-works" className={`${textLink} mt-3`}>See how it works <ArrowDown className="size-4" aria-hidden="true" /></a>
          </div>
          <ProductScreen screen="journey" hero />
        </div>
      </section>

      <section id="how-it-works" className={section} aria-labelledby="how-heading">
        <span id="about" className="block scroll-mt-32" />
        <div className="mx-auto max-w-[1240px]">
          <h2 id="how-heading" className={sectionHeading}>Know what to do next.</h2>
          <div className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-3">
            {[
              { icon: Layers3, title: 'Start with your idea', description: 'Preview a Journey with stages and tasks tailored to what you’re building.' },
              { icon: ClipboardCheck, title: 'Show your work', description: 'Save research, requirements, designs and test results in the steps where they matter.' },
              { icon: GitBranch, title: 'Adapt as you learn', description: 'Review which steps a change affects before updating your plan.' }
            ].map(({ icon: Icon, title, description }) => <article key={title} className="border-t border-[#cfdee1] pt-5">
              <Icon className="size-5 text-[#1a727d]" aria-hidden="true" />
              <h3 className="mt-3 text-lg font-semibold text-[#15384f]">{title}</h3>
              <p className="mt-2 max-w-[34ch] text-sm leading-6 text-slate-600">{description}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section id="capabilities" className={`${section} border-y border-[#dce8ea] bg-[#f3f7f8]`} aria-labelledby="workspace-heading">
        <span id="platform" className="block scroll-mt-32" />
        <span id="walkthrough" className="block scroll-mt-32" />
        <div className="mx-auto max-w-[1240px]">
          <h2 id="workspace-heading" className={sectionHeading}>From planning to prototyping.</h2>
          <p className="mt-4 max-w-xl text-base leading-7 text-slate-600">Follow the same sample project from its Journey into the editor and the Assistant.</p>
          <div className="mt-8 grid gap-x-7 gap-y-10 md:grid-cols-2">
            <article id="design" className="min-w-0 scroll-mt-32">
              <ProductScreen screen="studio" />
              <h3 className="mt-5 text-xl font-semibold tracking-tight text-[#15384f]">Make a concept you can share</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Draw a diagram or build a simple 3D model. Save revisions and attach your design to the step that needs it.</p>
              <Link to="/designs" className={`${textLink} mt-2`}>Open Design Studio <ArrowRight className="size-4" aria-hidden="true" /></Link>
            </article>
            <article id="intelligence" className="min-w-0 scroll-mt-32">
              <ProductScreen screen="assistant" />
              <h3 className="mt-5 text-xl font-semibold tracking-tight text-[#15384f]">Get help with the step you’re on</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Ask about your progress, blockers or a milestone. With an AI provider configured, draft requirements and documents for review.</p>
              <Link to="/assistant" className={`${textLink} mt-2`}>Open AI Assistant <ArrowRight className="size-4" aria-hidden="true" /></Link>
            </article>
          </div>
        </div>
      </section>

      <EducationSection />

      <section id="security" className={`${section} border-y border-[#dce8ea] bg-[#f3f7f8]`} aria-labelledby="security-heading">
        <div className="mx-auto grid max-w-[1240px] gap-6 md:grid-cols-[0.9fr_1.1fr] md:items-center">
          <div><ShieldCheck className="mb-3 size-6 text-[#1a727d]" aria-hidden="true" /><h2 id="security-heading" className={sectionHeading}>Share work on your terms.</h2></div>
          <ul className="space-y-3 text-sm leading-6 text-slate-600">
            {['Workspace roles control who can assign, review and approve work.', 'Share selected issues with external reviewers through revocable, read-only links.', 'Activity history and saved revisions let you find earlier decisions and evidence.'].map(item => <li key={item} className="flex gap-3"><Check className="mt-1 size-4 shrink-0 text-[#1a727d]" aria-hidden="true" />{item}</li>)}
          </ul>
        </div>
      </section>

      <section id="faq" className={section}>
        <div className="mx-auto grid max-w-[1240px] gap-7 lg:grid-cols-[0.7fr_1.3fr] lg:gap-16">
          <h2 className={sectionHeading}>Frequently asked questions</h2>
          <div>{faqs.map(item => <details key={item.q} className="group border-t border-[#dbe6ea] py-4 last:border-b">
            <summary className="flex cursor-pointer list-none justify-between gap-4 font-semibold text-[#173b52] marker:content-none">{item.q}<span className="text-[#165b70] group-open:hidden" aria-hidden="true">+</span><span className="hidden text-[#165b70] group-open:inline" aria-hidden="true">−</span></summary>
            <p className="max-w-2xl pt-3 text-sm leading-7 text-slate-600">{item.a}</p>
          </details>)}</div>
        </div>
      </section>

      <section className="bg-[#113c55] px-5 py-12 text-white sm:px-8 lg:px-12" aria-labelledby="start-heading">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6">
          <div><h2 id="start-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">What are you building?</h2><p className="mt-3 text-sm leading-6 text-[#d7e7eb]">Start with the idea. Preview your plan before you commit to it.</p></div>
          <Link to="/signup" className={secondary}>Get Started <ArrowRight className="size-4" aria-hidden="true" /></Link>
        </div>
      </section>
    </main>
    <footer className="border-t border-[#dbe6ea] px-5 py-8 sm:px-8 lg:px-12">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6">
        <PublicBrand />
        <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-5 gap-y-3 text-xs font-medium text-slate-600">
          <a href="#how-it-works" className="hover:underline">How it works</a><Link to="/terms" className="hover:underline">Terms of Service</Link><Link to="/privacy" className="hover:underline">Privacy Policy</Link><Link to="/request-access" className="hover:underline">Contact</Link><button type="button" onClick={openCookiePreferences} className="hover:underline">Cookie preferences</button>
        </nav>
      </div>
    </footer>
  </div>;
}
