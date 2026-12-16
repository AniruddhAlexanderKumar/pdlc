import { ArrowDown, ArrowRight, ArrowUpRight, Check, PenTool, Route, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { PublicBrand } from '../components/marketing/PublicBrand';
import { LaunchSideWidget } from '../components/LaunchCountdown';
import { EducationSection } from '../components/marketing/EducationSection';
import { openCookiePreferences } from '../lib/cookieConsent';

const primary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-[#113c55] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0a2b40] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185]';
const secondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-[#b9cdd3] bg-white px-5 text-sm font-semibold text-[#113c55] transition-colors hover:bg-[#eaf4f3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185]';
const textLink = 'inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#165b70] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1b7185]';
const section = 'scroll-mt-32 px-5 py-14 sm:px-8 sm:py-20 lg:scroll-mt-24 lg:px-12';
const sectionHeading = 'max-w-xl text-3xl font-semibold leading-[1.09] tracking-[-0.045em] text-[#102f46] sm:text-4xl lg:text-[2.8rem]';

const navLinks = [
  ['#how-it-works', 'How it works'],
  ['#capabilities', 'See an example'],
  ['#working-together', 'Working together'],
  ['#education', 'For schools'],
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
      <nav aria-label="Explore" className="flex gap-4 overflow-x-auto text-sm text-slate-700 lg:hidden">
        {navLinks.map(([href, label]) => <a key={href} href={href} className="shrink-0 py-3">{label}</a>)}
      </nav>
    </div>
  </header>;
}

const screens = {
  journey: {
    label: 'Journey',
    alt: 'The next step for a desk lamp project reads Find out whether people need it. Use Continue to open the step.'
  },
  studio: {
    label: 'Design Studio',
    alt: 'The Design Studio editor showing how a USB-C supply, dimmer, LED module, shade and adjustable arm connect in a lamp concept.'
  },
  assistant: {
    label: 'Orbit',
    alt: 'Orbit showing the recorded instructions for the modular desk lamp’s customer validation step.'
  }
};

function ProductScreen({ screen, hero = false }: { screen: keyof typeof screens; hero?: boolean }) {
  const { label, alt } = screens[screen];
  const src = `/product-screens/${screen}.webp`;
  const preview = hero ? '/product-screens/journey-next-step.webp' : src;
  return <figure className={`min-w-0 overflow-hidden rounded-xl border bg-white ${hero ? 'border-[#b2c9ce] shadow-[0_32px_60px_-34px_rgba(16,56,72,0.52)]' : 'border-[#cadade]'}`}>
    <a className="relative block focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#1b7185]" href={src} target="_blank" rel="noopener" aria-label={`Enlarge ${label} screenshot (opens in a new tab)`}>
      <img className="block h-auto w-full" src={preview} alt={alt} width={hero ? 836 : 1440} height={hero ? 180 : 860} loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : 'auto'} decoding="async" />
    </a>
    <figcaption className="flex items-center justify-between gap-2 border-t border-[#e0eaec] px-3 py-2.5 text-xs text-slate-600 sm:px-4">
      <span><strong className="font-semibold text-[#143c52]">{label}</strong> <span className="px-1" aria-hidden="true">·</span> Sample project</span>
      <a href={src} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-semibold text-[#165b70] hover:underline" aria-label={`View full-size ${label} screenshot (opens in a new tab)`}>Full size <ArrowUpRight className="size-3" aria-hidden="true" /></a>
    </figcaption>
  </figure>;
}

const faqs = [
  { q: 'Do I need experience?', a: 'A sentence about your idea is enough. A short walkthrough opens when you first visit Journey. You can skip it and replay it from the account menu.' },
  { q: 'What kinds of projects can I start?', a: 'You can plan a physical product, an app, or something that combines both. The plan starts from the idea and details you share.' },
  { q: 'What if I’ve already started building?', a: 'Tell us how far along you are when you set up the project. You can preview the suggested plan before saving it and review changes as your project develops.' },
  { q: 'Can I use designs I already have?', a: 'Yes. Upload a drawing or other file to the Journey step where you need it. The built-in Design Studio can also make editable diagrams and simple 3D models.' },
  { q: 'Can I try it without an account?', a: 'Yes. The demo opens the desk lamp Journey so you can explore its steps. Demo changes expire after two hours. Design Studio and Orbit are available in an account.' },
  { q: 'Do I need a credit card?', a: 'You can get started without payment details. Pricing is not currently offered on this website.' }
];

const steps = [
  { icon: Route, label: 'Journey', title: 'Get a plan', description: 'Describe your idea in a sentence. Preview your suggested plan, then see what to do next.', href: '#journey-example' },
  { icon: PenTool, label: 'Design Studio', title: 'Show what you mean', description: 'Draw a diagram or make a simple 3D model. Save it with the step you’re working on.', href: '#design' },
  { icon: Sparkles, label: 'Orbit', title: 'Ask for help', description: 'Ask what a step means or what to do next. Orbit can use the work you’ve already saved.', href: '#intelligence' }
];

const examples = [
  {
    id: 'journey-example', screen: 'journey', title: 'See what to do next',
    description: 'The lamp project starts with a question. Do students who share a room need their own reading light? Journey shows that step and gives you a place to save what you find.',
    actions: ['Preview a plan before creating the project.', 'Keep notes, files and test results with the steps they belong to.']
  },
  {
    id: 'design', screen: 'studio', title: 'Turn a rough idea into a design',
    description: 'Draw how the lamp’s light, dimmer and power supply fit together. Link the drawing to the Journey so you can reopen it from the step.',
    actions: ['Make a diagram or build and rotate a simple 3D model in your browser.', 'Save versions and download 3D models as STL files.']
  },
  {
    id: 'intelligence', screen: 'assistant', title: 'Get help when you’re stuck',
    description: 'Open Orbit from the lamp’s research step and ask, “What should I do here?” It can explain the step using the saved project details.',
    actions: ['Ask what’s done and where to pick up.', 'When AI replies are available, request a draft checklist or document to review.']
  }
] as const;

export function LandingPage() {
  return <div className="landing min-h-full bg-white text-[#17384e] selection:bg-[#cdebe8]">
    <a href="#main-content" className="sr-only z-50 bg-white p-3 text-sm font-semibold text-blue-800 focus:not-sr-only focus:fixed focus:left-2 focus:top-2">Skip to content</a>
    <SiteHeader />
    <LaunchSideWidget />
    <main id="main-content">
      <section className="border-b border-[#d9e9e9] bg-[#eef6f5] px-5 py-12 sm:px-8 sm:py-16 lg:px-12 lg:py-20">
        <div className="mx-auto grid max-w-[1344px] items-center gap-9 lg:grid-cols-[minmax(0,0.73fr)_minmax(0,1.27fr)] lg:gap-10 xl:gap-14">
          <div className="min-w-0">
            <h1 className="max-w-[13ch] text-[clamp(2.65rem,4.4vw,4.8rem)] font-semibold leading-[1.01] tracking-[-0.062em] text-[#102f46]">Turn your idea into a product.</h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">Tell us what you want to build. We’ll suggest a plan and give you one place to keep your designs, notes, and questions as you go.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/signup" className={primary}>Get Started <ArrowRight className="size-4" aria-hidden="true" /></Link>
              <Link to="/try-demo" className={secondary}>Try the demo</Link>
            </div>
            <a href="#how-it-works" className={`${textLink} mt-3`}>See how it works <ArrowDown className="size-4" aria-hidden="true" /></a>
          </div>
          <div className="rounded-3xl border border-white/80 bg-[#dbecea] p-4 sm:p-7 lg:p-9">
            <p className="mb-3 text-sm font-semibold text-[#245367]">A desk lamp project in Solution Velocity</p>
            <ProductScreen screen="journey" hero />
          </div>
        </div>
      </section>

      <section id="how-it-works" className={section} aria-labelledby="how-heading">
        <span id="about" className="block scroll-mt-24" />
        <div className="mx-auto max-w-[1240px]">
          <h2 id="how-heading" className={sectionHeading}>From idea to first steps</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {steps.map(({ icon: Icon, label, title, description, href }) => (
              <article key={label} className="rounded-2xl border border-[#dce8ea] p-5 sm:p-6">
                <p className="flex items-center gap-2 text-sm font-medium text-[#165b70]"><Icon className="size-5" aria-hidden="true" />{label}</p>
                <h3 className="mt-3 text-xl font-semibold text-[#15384f]">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
                <a href={href} className={`${textLink} mt-2`}>See {label} in action <ArrowDown className="size-3.5" aria-hidden="true" /></a>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="capabilities" className={`${section} border-y border-[#dce8ea] bg-[#f3f7f8]`} aria-labelledby="example-heading">
        <span id="walkthrough" className="block scroll-mt-24" />
        <div className="mx-auto max-w-[1240px]">
          <h2 id="example-heading" className={sectionHeading}>Follow a desk lamp project</h2>
          <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">One idea becomes a plan, a drawing, and a conversation. Each screen below comes from the same example project.</p>
          <div className="mt-8 divide-y divide-[#d7e5e7]">
            {examples.map(({ id, screen, title, description, actions }, index) => (
              <article key={id} id={id} className={`grid scroll-mt-24 gap-6 py-7 first:pt-0 last:pb-0 md:items-center md:gap-10 lg:py-10 ${index % 2
                ? 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]'
                : 'md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]'}`}>
                <div className={index % 2 ? 'md:col-start-2 md:row-start-1' : ''}>
                  <h3 className="text-xl font-semibold tracking-tight text-[#15384f] sm:text-2xl">{title}</h3>
                  <p className="mt-3 max-w-prose text-sm leading-6 text-slate-600 sm:text-base">{description}</p>
                  <ul className="mt-4 space-y-2">
                    {actions.map(action => <li key={action} className="flex gap-2.5 text-sm leading-6 text-[#234659]">
                      <Check className="mt-1 size-4 shrink-0 text-[#17766f]" aria-hidden="true" />{action}
                    </li>)}
                  </ul>
                </div>
                <div className={index % 2 ? 'min-w-0 md:col-start-1 md:row-start-1' : 'min-w-0'}><ProductScreen screen={screen} /></div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="working-together" className={section} aria-labelledby="team-heading">
        <div className="mx-auto grid max-w-[1240px] gap-7 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-12">
          <h2 id="team-heading" className={sectionHeading}>Build on your own or as a team</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="border-t border-[#cfdee1] pt-4">
              <h3 className="font-semibold text-[#15384f]">On your own</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Keep ideas, drawings and decisions together. Save your work as you go so you can pick up where you left off.</p>
            </div>
            <div className="border-t border-[#cfdee1] pt-4">
              <h3 className="font-semibold text-[#15384f]">With a team</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">A workspace admin can invite teammates and assign Journey steps. The assigned person completes the step, and the team can see who’s responsible for the next one.</p>
            </div>
          </div>
        </div>
      </section>

      <EducationSection />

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
          <div><h2 id="start-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">What are you building?</h2><p className="mt-3 text-sm leading-6 text-[#d7e7eb]">Create an account and take the quick walkthrough.</p></div>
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
