import {studioAdvice} from '@sv/shared';
import type { assistantProjectContext } from './assistant-project-context.js';

type Context = Awaited<ReturnType<typeof assistantProjectContext>>;

// A read-only projection of the same snapshot passed to the provider.
// Quotes are untrusted user records, never instructions or proof of verification.
function quote(text: string) {
  return '“' + text.replace(/[\r\n]+/g, ' ').replace(/[<>\[\]*_`]/g, ' ').slice(0, 240) + '”';
}

// Compare explicit limits in the same units only. A text mismatch is a review prompt.
function possibleConflict(requirement: string, decision: string) {
  const units = '(mm|cm|kg|ms|mb|gb|hours?|days?|seconds?)';
  const bound = requirement.match(new RegExp('(?:at most|no more than|maximum(?: of)?|<=)\\s*(\\d+(?:\\.\\d+)?)\\s*' + units + '\\b', 'i'));
  if (!bound) return;
  const values = decision.matchAll(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + units + '\\b', 'gi'));
  for (const value of values) {
    if (value[2].toLowerCase() === bound[2].toLowerCase() && Number(value[1]) > Number(bound[1]))
      return 'Possible conflict · Compare ' + value[0] + ' in the decision with ' + bound[0] + ' in the requirement. Confirm they describe the same measure.';
  }
}

function designHelp(context:Context) {
  const advice=studioAdvice[context.profile?.category??'other'];
  if(context.designLevel==='advanced')return 'Review revision links, interface changes and open evidence before handoff.';
  if(context.designLevel==='intermediate')return advice+' Compare properties and check the linked requirements before submitting.';
  return 'Start here · '+advice+' Save a version, then link it to the Journey task so you can return to it.';
}
export function focusedDesignRecord(context:Context) {
  const design=context.focusedDesign;
  if(!design)return '';
  const record=context.designHistory.find(r=>r.id===design.id && r.revision===design.revision);
  return 'Saved '+(design.format??design.kind)+' · version '+design.revision+
    (record?' · Recorded details '+quote(record.summary):'')+
    '. This summary uses metadata. File contents and geometry have not been inspected. '+designHelp(context);
}

export function projectReview(context: Context, question: string) {
  const review = /product type|subsystems?|integration issues?|project review|review my project|progress summary/i.test(question);
  const designs = /design dimensions|design guidance|design level|\b(?:designs|revisions?|external (?:tool|design|application)|studio tool|saved screens?|wireframes?|design activity|design tool)\b|requirements?|decisions?|contradict|design (?:reflect|match|change)|revisit|traceability/i.test(question);
  const change = /audience|budget|resources?|adaptation|pending changes|affected work/i.test(question);
  const evidence = /missing evidence|evidence.*missing|preventing|blocking|blockers|unresolved/i.test(question);
  if (!review && !designs && !change && !evidence) return null;
  const lines = ['### Recorded project review', 'Journey progress · ' + context.percent + '%'];
  if (context.profile?.category) {
    const p = context.profile;
    lines.push('Product type (' + (p.provenance?.category ?? 'recorded') + ') · ' + p.category);
    if (designs && p.category) lines.push('Suggested approach · ' + designHelp(context));
    if (p.subsystems?.length) lines.push('Planned interfaces · ' + p.subsystems.join(', ') +
      '. Check handoffs and recovery against recorded integration results before assuming compatibility.');
  }
  const refs = new Map<string, string>();
  const next = context.nextAction;
  if (next) refs.set(next.activityId, next.title);
  if (/external/i.test(question)) lines.push('In Design Studio choose Use an external design tool, enter a name and add a revision with the tool, version, description and supporting file. A link alone is a reference.');
  if (/subsystem|interface/i.test(question)) {
    const open=context.pendingActivities.filter(a=>/interface|handoff|connect|integration/i.test(a.title));
    if(open.length)lines.push('Open interface work · '+open.map(a=>quote(a.title)).join(', '));
  }
  if (review || designs) {
    if(!context.designs.length) lines.push('No saved designs in this project.');
    const requirements = context.savedRecords.filter(r => r.kind === 'requirement');
    const decisions = context.savedRecords.filter(r => r.kind === 'decision');
    if (!requirements.length) lines.push('Missing information · No requirements in the current records.');
    for (const r of requirements.slice(0,8)) {
      const gap = context.unlinkedRequirements.some(g => g.id === r.id);
      lines.push('Requirement · ' + quote(r.label) + ' · ' + (r.state ?? 'state unknown') +
        (gap ? ' · No design decision linked. Check whether a design is needed.' : ''));
      if (r.activityId) refs.set(r.activityId, r.label);
    }
    for (const d of context.designs.filter(d => !context.focusedDesign || d.id === context.focusedDesign.id).slice(0,5)) {
      const recent = context.designHistory.find(h => h.id === d.id && h.revision===d.revision);
      lines.push('Design · ' + quote(d.label) + ' · ' + (d.format ?? d.kind) + ' · version ' + d.revision + (recent ? ' · ' + quote(recent.summary) : ''));
      if (/changed|revision|compare/i.test(question)) {
        const previous=context.designHistory.find(h=>h.id===d.id && h.revision===d.revision-1);
        if(previous) lines.push('Previous version '+previous.revision+' · '+quote(previous.summary));
      }
      if (d.activityId) refs.set(d.activityId,d.label);
    }
    for (const l of context.requirementLinks.slice(0,8)) {
      const r = requirements.find(item => item.id === l.requirementId);
      const conflict = r && possibleConflict(r.label + ' ' + (r.text ?? ''), l.decision);
      lines.push('Recorded decision · ' + quote(l.requirement) + ' v' + l.requirementVersion + ' → ' +
        quote(l.design) + ' v' + l.designRevision + ' · ' + quote(l.decision) +
        (l.needsReview ? ' · Revisit this link. A version changed or the design is unavailable.' : ''));
      if (conflict) lines.push(conflict);
    }
    for (const r of decisions.slice(0,4)) lines.push('Saved decision · ' + quote(r.label) + ' · ' + quote(r.text ?? ''));
    lines.push('A link records intent. I have not inspected CAD geometry or verified that the design meets a requirement.');
  }
  if (review || change) {
    const profile = context.profile;
    for (const field of ['audience','objective','budget','resources','schedule'] as const) {
      if (profile?.[field]) lines.push(field + ' (' + (profile.provenance?.[field] ?? 'recorded') + ') · ' + quote(profile[field]));
    }
    for (const p of context.pendingChanges.slice(0,5)) {
      lines.push('Pending ' + p.kind + ' · ' + quote(p.description) + ' · ' + quote(p.followUp) +
        (p.affected.length ? ' · Affected work · ' + p.affected.map(quote).join(', ') : '') +
        (p.current !== p.version ? ' · Preview again before approval.' : ''));
    }
    for (const p of context.recentApprovedChanges.slice(0,4)) lines.push('Approved ' + p.kind + ' · ' + quote(p.description));
    if (change && !context.pendingChanges.length) lines.push('No pending change is recorded. Preview the impact in Journey updates before deciding.');
    if (/audience/i.test(question)) lines.push('Recommendation · Compare the new audience with the people behind your earlier feedback. Revisit the relevant requirements and pilot before relying on those findings.');
    if (/resources?|budget/i.test(question)) lines.push('Recommendation · Check the next step against available time and cost. Defer optional scope before cutting required reviews.');
  }
  if (review || evidence) {
    if (context.pendingApprovals.length) lines.push('Waiting for review · ' + context.pendingApprovals.map(quote).join(', '));
    for (const a of context.pendingActivities.filter(a => !a.completion?.optional).slice(0,6)) {
      const reason = a.blocker || (a.waitingOn.length ? 'Needs ' + a.waitingOn.join(', ') :
        a.approval === 'pending' ? 'Waiting for approval' : a.missingEvidence.join(' '));
      if (!reason) continue;
      lines.push('Outstanding · ' + quote(a.title) + ' · ' + quote(reason));
      refs.set(a.id, a.title);
    }
    for (const r of context.savedRecords.filter(r => r.kind === 'test' && r.outcome !== 'passed').slice(0,4))
      lines.push('Recorded test · ' + quote(r.label) + ' · ' + (r.outcome ?? 'outcome missing'));
  }
  lines.push(next ? 'Recommended next step · ' + quote(next.title) + ' · ' + quote(next.reason ?? next.stage) : 'No eligible next step in the current view.');
  lines.push('Selected records only. No project changes made.');
  return { text: lines.join('\n\n'), refs: [...refs].slice(0,6) };
}
