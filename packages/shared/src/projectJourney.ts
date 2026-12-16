/**
 * Journey-first project model.
 *
 * Every project owns exactly one Journey: an ordered list of stages, each
 * holding activities (requirements, milestones, deliverables, documents,
 * approvals, decisions, risks). Tasks stay where they already live — as
 * project issues — and attach to a stage so they appear inside the Journey.
 *
 * Progress is always *derived* from activity and issue state; nothing here
 * stores a cached percentage that could drift from the records.
 */
import type { IssuePriority, IssueStatus } from './projects.js';
import type { AdaptiveCompletionPolicy, AdaptiveProfile } from './adaptiveJourney.js';

// ── Vocabulary ──────────────────────────────────────────────────────────────

export const JOURNEY_TEMPLATES = ['hardware', 'software', 'research', 'general'] as const;
export type JourneyTemplateId = (typeof JOURNEY_TEMPLATES)[number];

export const JOURNEY_RELEASE_TITLES: readonly string[] = ['Production release', 'Version released', 'Project closure', 'Report delivered'];

export const JOURNEY_ACTIVITY_KINDS = ['requirement', 'milestone', 'deliverable', 'document', 'approval', 'decision', 'risk'] as const;
export type JourneyActivityKind = (typeof JOURNEY_ACTIVITY_KINDS)[number];

export const JOURNEY_ACTIVITY_STATUSES = ['not_started', 'in_progress', 'blocked', 'in_review', 'completed'] as const;
export type JourneyActivityStatus = (typeof JOURNEY_ACTIVITY_STATUSES)[number];

export const JOURNEY_REVIEW_STATES = ['none', 'pending', 'approved', 'changes_requested'] as const;
export type JourneyReviewState = (typeof JOURNEY_REVIEW_STATES)[number];

/** How a stage reads on the path: done, current, needs attention, or locked behind earlier work. */
export type JourneyStageState = 'completed' | 'active' | 'blocked' | 'upcoming' | 'not_applicable';
export type JourneyTaskState = 'locked' | 'available' | 'in_progress' | 'in_review' | 'completed' | 'needs_revision';

export const JOURNEY_ACTIVITY_KIND_LABELS: Record<JourneyActivityKind, string> = {
  requirement: 'Requirement',
  milestone: 'Milestone',
  deliverable: 'Deliverable',
  document: 'Document',
  approval: 'Approval',
  decision: 'Decision',
  risk: 'Risk'
};

// ── Lifecycle templates ─────────────────────────────────────────────────────

export interface JourneyTemplateActivity {
  kind: JourneyActivityKind;
  title: string;
  description: string;
}

export interface JourneyTemplateStage {
  name: string;
  description: string;
  activities: JourneyTemplateActivity[];
}

export interface JourneyTemplate {
  id: JourneyTemplateId;
  label: string;
  description: string;
  stages: JourneyTemplateStage[];
}

const HARDWARE: JourneyTemplate = {
  id: 'hardware',
  label: 'Hardware product development',
  description: 'From problem definition through detailed design, prototyping and validation.',
  stages: [
    {
      name: 'Discover & Define',
      description: 'Understand the problem, the users and the opportunity before designing anything.',
      activities: [
        { kind: 'requirement', title: 'Capture the problem and target user', description: 'State who hurts, how often, and what “solved” looks like.' },
        { kind: 'decision', title: 'Confirm project scope', description: 'Record what is in scope for this project and what is explicitly out.' },
        { kind: 'deliverable', title: 'Problem statement and use cases', description: 'A short document the whole team can align on.' }
      ]
    },
    {
      name: 'Requirements & Feasibility',
      description: 'Turn the problem into testable requirements and check the risky assumptions.',
      activities: [
        { kind: 'requirement', title: 'Draft functional requirements', description: 'Measurable functions the product must perform.' },
        { kind: 'risk', title: 'Log technical feasibility risks', description: 'Anything that could make the concept impossible or too expensive.' },
        { kind: 'approval', title: 'Requirements baseline review', description: 'Stakeholders agree the requirements are ready to design against.' }
      ]
    },
    {
      name: 'Concept Design',
      description: 'Explore candidate concepts and choose one to develop.',
      activities: [
        { kind: 'deliverable', title: 'Concept sketches and architecture', description: 'At least two candidate concepts with a block architecture.' },
        { kind: 'decision', title: 'Select the preferred concept', description: 'Record why this concept won and what was rejected.' },
        { kind: 'approval', title: 'Concept design review', description: 'Gate before investing in detailed design.' }
      ]
    },
    {
      name: 'Detailed Design',
      description: 'Produce the complete definition of the product: drawings, materials, BOM.',
      activities: [
        { kind: 'deliverable', title: 'Detailed CAD and drawings', description: 'Released geometry with the dimensions that matter.' },
        { kind: 'deliverable', title: 'Bill of materials', description: 'Every part, quantity and target cost.' },
        { kind: 'requirement', title: 'Specify materials and tolerances', description: 'Materials, finishes and tolerances the supplier can hold.' }
      ]
    },
    {
      name: 'Prototype & Test',
      description: 'Build it, break it, learn from it.',
      activities: [
        { kind: 'deliverable', title: 'Prototype build plan', description: 'What to build, with what, and by when.' },
        { kind: 'deliverable', title: 'Test plan and results', description: 'Tests against the requirements, with recorded results.' },
        { kind: 'milestone', title: 'First working prototype', description: 'A physical unit that demonstrates the core function.' }
      ]
    },
    {
      name: 'Validate & Launch',
      description: 'Sign off the design and hand it into production.',
      activities: [
        { kind: 'approval', title: 'Final design sign-off', description: 'All requirement tests passed and open risks accepted.' },
        { kind: 'milestone', title: 'Production release', description: 'Design released to manufacturing.' },
        { kind: 'document', title: 'Launch checklist and handover notes', description: 'Everything the next team needs to run without you.' }
      ]
    }
  ]
};

const SOFTWARE: JourneyTemplate = {
  id: 'software',
  label: 'Software product development',
  description: 'Discovery through delivery and operation, with review gates at the risky points.',
  stages: [
    {
      name: 'Discovery',
      description: 'Agree what problem is being solved and what “done” means.',
      activities: [
        { kind: 'requirement', title: 'Define user stories and success criteria', description: 'Stories with acceptance criteria the team can test.' },
        { kind: 'decision', title: 'Confirm scope for the first release', description: 'What ships now versus what waits.' },
        { kind: 'deliverable', title: 'Product brief', description: 'One page: problem, audience, outcome, constraints.' }
      ]
    },
    {
      name: 'Design',
      description: 'Design the experience and the system before building it.',
      activities: [
        { kind: 'deliverable', title: 'Interface and data flow design', description: 'Key screens plus how data moves through the system.' },
        { kind: 'approval', title: 'Design review', description: 'Engineering and design agree the plan is buildable.' },
        { kind: 'risk', title: 'Log integration and security risks', description: 'Third parties, auth, data handling — anything that could derail the release.' }
      ]
    },
    {
      name: 'Build',
      description: 'Implement in slices, keeping the main branch shippable.',
      activities: [
        { kind: 'requirement', title: 'Non-functional requirements agreed', description: 'Performance, scale and reliability targets.' },
        { kind: 'deliverable', title: 'Incremental builds delivered', description: 'Working software reviewed on the branch or staging.' },
        { kind: 'milestone', title: 'Feature-complete build', description: 'Everything committed for the release; only fixes remain.' }
      ]
    },
    {
      name: 'Test & Release',
      description: 'Verify against the requirements and ship with confidence.',
      activities: [
        { kind: 'deliverable', title: 'Test results and bug triage', description: 'Regression run with known issues recorded and triaged.' },
        { kind: 'approval', title: 'Release sign-off', description: 'Product and engineering agree it is safe to ship.' },
        { kind: 'milestone', title: 'Version released', description: 'Deployed to users and announced.' }
      ]
    },
    {
      name: 'Operate & Improve',
      description: 'Watch it in production and decide what to do next.',
      activities: [
        { kind: 'document', title: 'Post-release monitoring notes', description: 'What the metrics say in the first days after release.' },
        { kind: 'decision', title: 'Prioritise next improvements', description: 'Recorded trade-offs for the next cycle.' },
        { kind: 'milestone', title: 'First customer feedback review', description: 'Real usage reviewed with the team.' }
      ]
    }
  ]
};

const RESEARCH: JourneyTemplate = {
  id: 'research',
  label: 'Research study',
  description: 'Proposal through experimentation, analysis and a reviewed report.',
  stages: [
    {
      name: 'Proposal',
      description: 'Frame the question and get agreement to study it.',
      activities: [
        { kind: 'requirement', title: 'Research question and objectives', description: 'Precisely what will be investigated and measured.' },
        { kind: 'deliverable', title: 'Study plan', description: 'Method, participants or samples, timeline, resources.' },
        { kind: 'approval', title: 'Proposal review', description: 'Supervisor or stakeholders approve the approach.' }
      ]
    },
    {
      name: 'Background',
      description: 'Know what is already known before collecting new data.',
      activities: [
        { kind: 'deliverable', title: 'Literature summary', description: 'Prior work and the gap this study addresses.' },
        { kind: 'risk', title: 'Identify methodological risks', description: 'Bias, sample size, instrument failure — planned for, not discovered later.' }
      ]
    },
    {
      name: 'Experimentation',
      description: 'Run the study and keep an honest record of what happened.',
      activities: [
        { kind: 'milestone', title: 'Experiment complete', description: 'All planned runs finished.' },
        { kind: 'deliverable', title: 'Raw data and experiment log', description: 'Unmodified data plus the conditions of each run.' }
      ]
    },
    {
      name: 'Analysis',
      description: 'Turn the data into findings you can defend.',
      activities: [
        { kind: 'deliverable', title: 'Analysis and results', description: 'Statistics or themes, with assumptions stated.' },
        { kind: 'decision', title: 'Interpret the findings', description: 'What the results mean — and what they do not show.' }
      ]
    },
    {
      name: 'Report & Review',
      description: 'Write it up, get it reviewed, deliver it.',
      activities: [
        { kind: 'document', title: 'Final report draft', description: 'Question, method, results, discussion, references.' },
        { kind: 'approval', title: 'Peer review sign-off', description: 'Reviewer comments addressed and recorded.' },
        { kind: 'milestone', title: 'Report delivered', description: 'Submitted or presented to the audience.' }
      ]
    }
  ]
};

const GENERAL: JourneyTemplate = {
  id: 'general',
  label: 'General product development',
  description: 'A flexible initiate–plan–execute–review lifecycle for any kind of project.',
  stages: [
    {
      name: 'Initiate',
      description: 'Agree why this project exists and what it must achieve.',
      activities: [
        { kind: 'requirement', title: 'Define goals and success criteria', description: 'How everyone will know this project worked.' },
        { kind: 'decision', title: 'Confirm scope', description: 'In scope, out of scope, and the assumptions being made.' },
        { kind: 'deliverable', title: 'Project brief', description: 'The short document that orients every new contributor.' }
      ]
    },
    {
      name: 'Plan',
      description: 'Decide the work, the order and the risks.',
      activities: [
        { kind: 'deliverable', title: 'Work plan and schedule', description: 'Stages, owners and dates for the major pieces.' },
        { kind: 'risk', title: 'Identify key risks', description: 'Top risks with a mitigation for each.' },
        { kind: 'approval', title: 'Plan review', description: 'Stakeholders accept the plan before execution starts.' }
      ]
    },
    {
      name: 'Execute',
      description: 'Do the work and keep the deliverables current.',
      activities: [
        { kind: 'milestone', title: 'Core work complete', description: 'The primary outcome of the project exists.' },
        { kind: 'deliverable', title: 'Main deliverables produced', description: 'The artefacts the project promised to produce.' }
      ]
    },
    {
      name: 'Review',
      description: 'Check the result against the goals.',
      activities: [
        { kind: 'approval', title: 'Stakeholder review', description: 'The people who asked for this work accept it.' },
        { kind: 'document', title: 'Status and lessons report', description: 'What happened, what was learned, what remains.' }
      ]
    },
    {
      name: 'Close',
      description: 'Wrap up cleanly so nothing is lost.',
      activities: [
        { kind: 'decision', title: 'Record final decisions', description: 'Follow-up work, owners and rationale.' },
        { kind: 'milestone', title: 'Project closure', description: 'Project formally closed.' }
      ]
    }
  ]
};

export const JOURNEY_TEMPLATES_BY_ID: Record<JourneyTemplateId, JourneyTemplate> = {
  hardware: HARDWARE,
  software: SOFTWARE,
  research: RESEARCH,
  general: GENERAL
};

/** Unknown or legacy template ids fall back to the general lifecycle. */
export function journeyTemplate(id: unknown): JourneyTemplate {
  return JOURNEY_TEMPLATES_BY_ID[(id as JourneyTemplateId) ?? 'general'] ?? GENERAL;
}

// ── Derived view ────────────────────────────────────────────────────────────

export interface JourneyWaitingOn {
  id: string;
  title: string;
  status: JourneyActivityStatus;
  required?: boolean;
}

export interface JourneyArtifact {
  type: 'diagram' | 'sketch' | 'model';
  id: string;
  title: string;
  url: string;
  revision?: number;
}

export interface JourneyActivityHistory {
  action: string;
  actorName: string | null;
  createdAt: string;
  detail: string;
}

export interface JourneyActivity {
  id: string;
  stageId: string;
  kind: JourneyActivityKind;
  title: string;
  description: string;
  status: JourneyActivityStatus;
  priority: IssuePriority;
  assigneeId: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  position: number;
  blockedReason: string;
  reviewState: JourneyReviewState;
  reviewedByName: string | null;
  reviewNote: string;
  completedAt: string | null;
  skipped?: boolean;
  skipReason?: string | null;
  completionPolicy?: AdaptiveCompletionPolicy | null;
  missingEvidence?: string[];
  state?: JourneyTaskState;
  history?: JourneyActivityHistory[];
  comments?: { id: string; text: string; authorName: string | null; createdAt: string }[];
  createdAt: string;
  updatedAt: string;
  /** Incomplete activities this one depends on — none means it is ready to start. */
  waitingOn: JourneyWaitingOn[];
  dependencies?: JourneyWaitingOn[];
  /** Design Studio artefacts linked to this activity. */
  artifacts: JourneyArtifact[];
}

export interface JourneyIssue {
  id: string;
  stageId: string;
  key: string;
  summary: string;
  status: IssueStatus;
  priority: IssuePriority;
  assigneeId?: string | null;
  assigneeName: string | null;
}

export interface JourneyStageView {
  id: string;
  name: string;
  description: string;
  position: number;
  state: JourneyStageState;
  percent: number;
  totalUnits: number;
  completedUnits: number;
  milestone?: { required: number; completed: number; evidenceReady: number; reviewsNeeded: number; reviewsApproved: number; achieved: boolean };
  blockers: number;
  activities: JourneyActivity[];
  issues: JourneyIssue[];
}

export interface JourneyNextAction {
  activityId: string;
  stageId: string;
  stageName: string;
  title: string;
  kind: JourneyActivityKind;
  action?: 'work' | 'review' | 'revise';
  reason?: string;
}

export interface JourneyMilestone {
  activityId: string;
  title: string;
  dueAt: string | null;
}

export interface JourneySummary {
  percent: number;
  stagesTotal: number;
  stagesCompleted: number;
  activitiesTotal: number;
  activitiesCompleted: number;
  blockers: number;
  pendingApprovals: number;
  nextAction: JourneyNextAction | null;
  upcomingMilestones: JourneyMilestone[];
  readiness?: JourneyReadiness;
}

export interface JourneyReadiness {
  state: 'insufficient_data' | 'not_ready' | 'ready';
  checksTotal: number;
  checksSatisfied: number;
  blockers: { activityId: string; title: string; reason: string }[];
}

export interface ProjectJourneyView {
  journey: {
    id: string;
    projectId: string;
    name: string;
    template: JourneyTemplateId;
    templateLabel: string;
    description: string;
    adaptiveProfile?: AdaptiveProfile | null;
  };
  stages: JourneyStageView[];
  summary: JourneySummary;
}

export interface JourneyStageInput {
  id: string;
  name: string;
  description: string;
  position: number;
}

/**
 * Derives stage states, percentages and the journey summary from raw activity
 * and issue state. A stage is complete when every unit in it is done; the first
 * incomplete stage is the active one, or the blocked stage when it contains
 * blocked work. Everything after that is upcoming.
 */
export function deriveJourneyView(input: {
  journey: { id: string; projectId: string; name: string; template: JourneyTemplateId; adaptiveProfile?: AdaptiveProfile | null };
  stages: JourneyStageInput[];
  activities: JourneyActivity[];
  issues: JourneyIssue[];
  viewer?: { userId: string; workspaceMode: string; role: string };
  openRequirements?: JourneyReadiness['blockers'];
}): ProjectJourneyView {
  const template = journeyTemplate(input.journey.template);
  const ordered = [...input.stages].sort((a, b) => a.position - b.position);
  let firstIncompleteSeen = false;
  let totalUnits = 0;
  let completedUnits = 0;
  let blockers = 0;
  let activitiesTotal = 0;
  let activitiesCompleted = 0;
  let pendingApprovals = 0;

  const stages: JourneyStageView[] = ordered.map((stage) => {
    const activities = input.activities
      .filter((a) => a.stageId === stage.id)
      .sort((a, b) => a.position - b.position);
    const issues = input.issues.filter((i) => i.stageId === stage.id);
    const applicable = activities.filter((activity) => !input.journey.adaptiveProfile || !activity.skipped);
    const required = applicable.filter(a => a.completionPolicy && !a.completionPolicy.optional);
    const reviews = required.filter(a => a.completionPolicy?.reviewRequired);
    const stageBlockers = applicable.filter((activity) => activity.status === 'blocked').length;
    const doneActivities = applicable.filter(isJourneyActivityComplete).length;
    const done = doneActivities + issues.filter((i) => i.status === 'Done').length;
    const total = applicable.length + issues.length;
    const complete = total > 0 && done === total;
    const notApplicable = total === 0 && activities.length > 0;
    let state: JourneyStageState;
    if (notApplicable) state = 'not_applicable';
    else if (complete) state = 'completed';
    else if (!firstIncompleteSeen) {
      firstIncompleteSeen = true;
      state = stageBlockers > 0 ? 'blocked' : 'active';
    } else state = 'upcoming';

    totalUnits += total;
    completedUnits += done;
    blockers += stageBlockers;
    activitiesTotal += applicable.length;
    activitiesCompleted += doneActivities;
    pendingApprovals += activities.filter((a) => a.reviewState === 'pending').length;

    return {
      id: stage.id,
      name: stage.name,
      description: stage.description,
      position: stage.position,
      state,
      percent: total === 0 ? 0 : Math.round((done / total) * 100),
      totalUnits: total,
      completedUnits: done,
      ...(required.length ? { milestone: {
        required: required.length,
        completed: required.filter(isJourneyActivityComplete).length,
        evidenceReady: required.filter(a => a.missingEvidence?.length === 0).length,
        reviewsNeeded: reviews.length,
        reviewsApproved: reviews.filter(a => a.reviewState === 'approved').length,
        achieved: required.every(a => isJourneyActivityComplete(a) && a.missingEvidence?.length === 0)
          && reviews.every(a => a.reviewState === 'approved')
          && applicable.every(a => a.completionPolicy?.optional || isJourneyActivityComplete(a))
          && issues.every(i => i.status === 'Done')
      } } : {}),
      blockers: stageBlockers,
      activities,
      issues
    };
  });

  let nextAction: JourneyNextAction | null = null;
  const viewer = input.viewer;
  const eligible = (activity: JourneyActivity) => {
    if (isJourneyActivityComplete(activity) || activity.skipped || activity.status === 'blocked'
      || activity.state === 'locked' || activity.waitingOn.length) return false;
    if (!viewer || !input.journey.adaptiveProfile) return true;
    if (activity.reviewState === 'pending') return viewer.role !== 'member' && (viewer.workspaceMode !== 'team' || Boolean(activity.assigneeId));
    return viewer.workspaceMode !== 'team' || activity.assigneeId === viewer.userId;
  };
  const requiredAvailable = input.journey.adaptiveProfile && input.activities.some(a => eligible(a) && !a.completionPolicy?.optional);
  for (const stage of stages) {
    const available = stage.activities.filter((activity) =>
      eligible(activity) && !(requiredAvailable && activity.completionPolicy?.optional)
    );
    if (input.journey.adaptiveProfile) available.sort(compareJourneyActions);
    const activity = available[0];
    if (activity) {
      const action = activity.reviewState === 'pending' ? 'review'
        : activity.state === 'needs_revision' || activity.reviewState === 'changes_requested' ? 'revise' : 'work';
      const dependent = input.activities.find(a => !a.skipped && !isJourneyActivityComplete(a)
        && a.waitingOn.some(d => d.id === activity.id && d.required !== false));
      const reason = action === 'review' ? 'The work is ready for a workspace owner or admin to review.'
        : action === 'revise' ? activity.reviewNote || activity.missingEvidence?.[0] || 'Update this work to address the requested changes.'
        : [activity.completionPolicy?.why, activity.missingEvidence?.[0],
            dependent && `“${dependent.title}” needs this step.`].filter(Boolean).join(' ') || activity.description;
      nextAction = { activityId: activity.id, stageId: stage.id, stageName: stage.name, title: activity.title, kind: activity.kind, action, reason };
    }
    if (nextAction) break;
  }

  const upcomingMilestones: JourneyMilestone[] = stages
    .flatMap((stage) => stage.activities)
    .filter((a) => a.kind === 'milestone' && !isJourneyActivityComplete(a) && !a.skipped)
    .sort((a, b) => {
      if (!a.dueAt && !b.dueAt) return 0;
      if (!a.dueAt) return 1;
      if (!b.dueAt) return -1;
      return a.dueAt.localeCompare(b.dueAt);
    })
    .slice(0, 3)
    .map((a) => ({ activityId: a.id, title: a.title, dueAt: a.dueAt }));

  return {
    journey: {
      ...input.journey,
      templateLabel: template.label,
      description: template.description
    },
    stages,
    summary: {
      percent: totalUnits === 0 ? 0 : Math.min(completedUnits === totalUnits ? 100 : 99, Math.round((completedUnits / totalUnits) * 100)),
      stagesTotal: stages.filter((stage) => stage.state !== 'not_applicable').length,
      stagesCompleted: stages.filter((s) => s.state === 'completed').length,
      activitiesTotal,
      activitiesCompleted,
      blockers,
      pendingApprovals,
      nextAction,
      upcomingMilestones,
      readiness: deriveReadiness(input.activities, input.openRequirements ?? [])
    }
  };
}

function isJourneyActivityComplete(activity: JourneyActivity): boolean {
  return activity.state ? activity.state === 'completed' : activity.status === 'completed';
}

const actionPriority: Record<IssuePriority, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

function compareJourneyActions(left: JourneyActivity, right: JourneyActivity): number {
  const rank = (activity: JourneyActivity) => {
    if (activity.reviewState === 'pending') return 0;
    if (activity.state === 'needs_revision' || activity.reviewState === 'changes_requested') return 1;
    if (activity.status === 'in_progress') return 2;
    return 3;
  };
  return rank(left) - rank(right) || actionPriority[left.priority] - actionPriority[right.priority]
    || (left.dueAt ?? '9999').localeCompare(right.dueAt ?? '9999') || left.position - right.position
    || left.id.localeCompare(right.id);
}

function deriveReadiness(activities: JourneyActivity[], openRequirements: JourneyReadiness['blockers']): JourneyReadiness {
  const releasePrerequisites = new Set(activities
    .filter(activity => activity.kind === 'milestone' && JOURNEY_RELEASE_TITLES.includes(activity.title))
    .flatMap(activity => (activity.dependencies ?? activity.waitingOn).filter(dependency => dependency.required !== false))
    .map(dependency => dependency.id));
  const required = activities.filter(({ completionPolicy: policy, skipped, kind, id }) => {
    if (skipped || policy?.optional) return false;
    return kind === 'approval' || releasePrerequisites.has(id) || Boolean(policy && (
      policy.reviewRequired || policy.readinessRequired || ['requirement', 'design', 'prototype', 'test', 'file'].includes(policy.evidence)
    ));
  });
  const blockers = [...openRequirements];
  let satisfied = 0;
  for (const activity of required) {
    if (isJourneyActivityComplete(activity) && activity.reviewState !== 'pending' && activity.reviewState !== 'changes_requested') {
      satisfied++;
      continue;
    }
    const reason = activity.waitingOn.length ? 'Finish ' + activity.waitingOn.map((dependency) => dependency.title).join(', ') + ' first.'
      : activity.blockedReason || activity.missingEvidence?.[0] || (activity.reviewState === 'pending'
        ? 'Waiting for approval.' : activity.reviewState === 'changes_requested'
          ? 'Address the requested changes and submit for review again.' : 'Complete this required step.');
    blockers.push({ activityId: activity.id, title: activity.title, reason });
  }
  return {
    state: blockers.length ? 'not_ready' : required.length ? 'ready' : 'insufficient_data',
    checksTotal: required.length,
    checksSatisfied: satisfied,
    blockers
  };
}
