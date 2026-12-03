import { Link } from 'react-router';

export function EducationSection() {
  return <section id="education" className="scroll-mt-24 border-y border-[#dce8ea] bg-[#f3f7f8] px-5 py-10 sm:px-8 lg:px-12" aria-labelledby="education-heading">
    <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4">
      <div className="max-w-xl">
        <h2 id="education-heading" className="text-2xl font-semibold tracking-tight text-[#102f46]">For students and schools</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">Use Solution Velocity for a class project or build with a student team. See who is doing each step, and share selected work with a mentor.</p>
      </div>
      <Link to="/request-access?category=education" className="inline-flex min-h-11 items-center font-semibold text-[#165b70] underline underline-offset-4">Contact us about school use</Link>
    </div>
  </section>;
}
