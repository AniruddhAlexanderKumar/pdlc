import { adaptiveProfileSchema } from '@sv/shared';
import { assistantProjectContext } from './assistant-project-context.js';

function inline(text: string) {
  return text.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}\[\]()#+!|~<>]/g, '\\$&');
}

export function formatProjectBrief(
  project: { name: string; description: string },
  context: Awaited<ReturnType<typeof assistantProjectContext>>
) {
  const output = [`# ${inline(project.name)}`, '', 'Project brief from saved workspace records.', ''];
  const profile = adaptiveProfileSchema.safeParse(context.profile);
  const idea = profile.success ? profile.data.idea : project.description;
  if (idea) output.push('## What we are building', '', inline(idea), '');
  if (profile.success) {
    const { audience, objective, budget, resources } = profile.data;
    if (audience) output.push(`- Intended users: ${inline(audience)}`);
    if (objective) output.push(`- Goal: ${inline(objective)}`);
    if (budget) output.push(`- Recorded budget: ${inline(budget)}`);
    if (profile.data.schedule) output.push(`- Recorded schedule · ${inline(profile.data.schedule)}`);
    for (const assumption of profile.data.assumptions ?? []) output.push(`- Assumption to check · ${inline(assumption)}`);
    if (resources) output.push(`- Recorded resources: ${inline(resources)}`);
    output.push('');
  }
  output.push('## Progress', '', `- Journey completion: ${context.percent}%`);
  if (context.readiness && context.readiness.state !== 'insufficient_data') {
    output.push(`- Readiness checks met: ${context.readiness.checksSatisfied} of ${context.readiness.checksTotal}`);
  }
  if (context.nextAction) output.push(`- Next step: ${inline(context.nextAction.title)} (${inline(context.nextAction.stage)})`);
  for (const blocker of context.blockers) output.push(`- Blocked: ${inline(blocker)}`);
  for (const approval of context.pendingApprovals) output.push(`- Awaiting approval: ${inline(approval)}`);
  output.push('');

  for (const [kind, heading] of [['requirement', 'Requirements'], ['test', 'Recorded test outcomes'], ['budget', 'Budget notes'], ['part', 'Parts and materials'], ['decision', 'Decisions'], ['research', 'Research'], ['file', 'Evidence files']] as const) {
    const records = context.savedRecords.filter(record => record.kind === kind);
    if (!records.length) continue;
    output.push(`## ${heading}`, '');
    for (const record of records) {
      const details = [record.state, record.outcome, record.quantity ? `Quantity: ${record.quantity}` : null,
        record.filename !== record.label ? record.filename : null, record.text].filter((value): value is string => Boolean(value));
      output.push(`- ${inline(record.label)}${details.length ? ` · ${details.map(inline).join(' · ')}` : ''}`);
    }
    if (records.length < records[0].groupTotal) output.push('', `Showing ${records.length} of ${records[0].groupTotal} recent records.`);
    output.push('');
  }
  if (context.designs.length) {
    output.push('## Designs', '', ...context.designs.map(design => `- ${inline(design.label)} · ${design.kind}, version ${design.revision}`));
    if (context.designs.length < context.designCount) output.push('', `Showing ${context.designs.length} of ${context.designCount} designs.`);
    output.push('');
  }
  if (context.requirementLinks.length) {
    output.push('## Recorded design decisions', '', 'These links describe intent. They do not establish geometry or compliance.', '');
    for (const link of context.requirementLinks) {
      output.push(`- ${inline(link.requirement)} v${link.requirementVersion} → ${inline(link.design)} v${link.designRevision} · ${inline(link.decision)}${link.needsReview ? ' · Revisit this decision' : ''}`);
    }
    output.push('');
  }
  if (context.unlinkedRequirements.length) output.push('## Requirements without a design decision', '',
    ...context.unlinkedRequirements.map(r => '- ' + inline(r.label)), '');
  if (context.pendingChanges.length) output.push('## Proposed changes awaiting a decision', '',
    ...context.pendingChanges.map(p => `- ${inline(p.description)} · ${inline(p.followUp)}${p.version !== p.current ? ' · Preview again' : ''}`), '');
  if (context.recentApprovedChanges.length) {
    output.push('## Recent approved changes', '',
      ...context.recentApprovedChanges.map(change => `- ${inline(change.kind.replaceAll('_', ' '))}: ${inline(change.description)}`), '');
  }
  return output.join('\n');
}
