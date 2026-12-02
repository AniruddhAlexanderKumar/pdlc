import {
  ADAPTIVE_LIFECYCLE,
  adaptivePlanSchema,
  inferAdaptiveCategory,
  type AdaptiveActivity,
  type AdaptiveCategory,
  type AdaptiveCompletionPolicy,
  type AdaptiveLifecycle,
  type AdaptivePlan,
  type AdaptiveProfile
} from './adaptiveJourney.js';

type Evidence = AdaptiveCompletionPolicy['evidence'];
type Guidance = Pick<AdaptiveCompletionPolicy, 'instructions' | 'example' | 'criteria' | 'effortMinutes'>;

const evidenceGuidance: Record<Evidence, Guidance> = {
  note: {
    instructions: ['Write a short answer in your own words.', 'List anything you know and what you still need to find out.'],
    example: 'A short note naming the people affected, what happens today and what you still need to check.',
    criteria: 'Save a written response that addresses this task.', effortMinutes: 20
  },
  research: {
    instructions: ['Choose a few reliable sources or people to learn from.', 'Save what you heard or read, where it came from and what changed your mind.'],
    example: 'A summary of an interview or source with its date and a takeaway you can follow up on.',
    criteria: 'Record your findings and their sources in the step notes.', effortMinutes: 45
  },
  file: {
    instructions: ['Prepare the document or gather the relevant file.', 'Attach it here so someone else can find it.'],
    example: 'A short PDF checklist with the date and instructions for someone seeing it for the first time.',
    criteria: 'Attach the completed file to this step.', effortMinutes: 35
  },
  requirement: {
    instructions: ['List only what the first version must do.', 'Write each item as something you can demonstrate or check.'],
    example: 'A new user can complete the main action in three steps.',
    criteria: 'Save at least one measurable requirement.', effortMinutes: 35
  },
  budget: {
    instructions: ['List what you already have and what you need to buy or borrow.', 'Record a rough estimate or mark costs you still need to check.'],
    example: 'A list of tools, materials or hosting costs with estimates and dates to check them.',
    criteria: 'Save your resource and cost notes for the next build.', effortMinutes: 30
  },
  design: {
    instructions: ['Sketch how the main parts or screens work together.', 'Create a Design Studio artifact or attach a design from another tool.'],
    example: 'An annotated drawing, diagram or screen flow that shows the important parts and how they connect.',
    criteria: 'Link a design from this project or attach a design file.', effortMinutes: 60
  },
  prototype: {
    instructions: ['Build the smallest version that demonstrates the main idea.', 'Link a design showing the prototype you built or attach a file documenting the build.'],
    example: 'A build note with the main function you can demonstrate and a link or reference to the prototype.',
    criteria: 'Link a project design or attach a file documenting a prototype you built or tried.', effortMinutes: 120
  },
  test: {
    instructions: ['Choose what you will test and decide what a passing result looks like.', 'Run the test and record what happened, including any problems to fix.'],
    example: 'The task took two minutes on a fresh device. The goal was under three minutes. Retest after the next change.',
    criteria: 'Record the test result and whether it passed. Fix failures and record the retest.', effortMinutes: 60
  },
  decision: {
    instructions: ['Compare the options against what matters most to the project.', 'Record the choice you made and why you made it.'],
    example: 'We will try the simpler option first because it meets the main requirement with the tools we have.',
    criteria: 'Save a decision with the reasoning behind it.', effortMinutes: 25
  }
};

type Topic = [name: string, task: string, evidence: Evidence, description: string, why: string];

const commonDiscover: Topic = [
  'Problem discovery', 'Describe the problem and who has it', 'note',
  'Explain what you want to make, who it helps and what happens without it today.',
  'A clear problem helps you choose what to build first.'
];

const commonImprove: Topic = [
  'Improve', 'Choose the next improvement', 'decision',
  'Compare what you learned in testing and launch with your original goal. Pick one change to try next.',
  'One clear change is easier to test and learn from.'
];

type CategoryTopics = Record<Exclude<AdaptiveLifecycle, 'discover' | 'improve'>, Topic>;

const categoryTopics: Record<AdaptiveCategory, CategoryTopics> = {
  physical: {
    validate: ['Customer validation', 'Find out whether people need it', 'research', 'Talk to likely customers about the last time they had the problem. Compare how existing products handle it.', 'Real examples tell you which problems are worth solving.'],
    plan: ['Product requirements', 'Decide what the product needs to do', 'requirement', 'Choose the necessary functions, user constraints and target cost for the first version.', 'Testable requirements make it easier to choose a design and tell when it works.'],
    design: ['Product design', 'Sketch how the product should fit and work', 'design', 'Try a few shapes. Show the key dimensions, materials and the parts people will touch.', 'A sketch lets you notice usability and build problems early.'],
    prototype: ['Physical prototype', 'Build a simple physical prototype', 'prototype', 'Use inexpensive materials to check the most important shape or function before investing in tooling.', 'A simple prototype makes uncertain design choices easier to test.'],
    test: ['Product testing', 'Try the prototype in normal use', 'test', 'Check fit, usability and durability against the requirements. Document what people did and what happened.', 'Observed use helps you catch problems before you make more units.'],
    deliver: ['Manufacturing', 'Prepare a build and quality checklist', 'file', 'Record materials, quantities, assembly steps and checks for a small production batch.', 'A repeatable process helps the next unit match the prototype.'],
    launch: ['Product launch', 'Plan how your first customers will get it', 'note', 'Write how you will package, explain and distribute the first units and collect feedback.', 'A small launch helps you learn with fewer commitments.']
  },
  software: {
    validate: ['User validation', 'Observe how users solve the problem today', 'research', 'Compare existing options and describe the workarounds real users rely on.', 'Seeing the existing workflow helps you choose where software can help.'],
    plan: ['Software specifications', 'List the first version’s user-facing requirements', 'requirement', 'Define the main user actions, the data they need and how you will know each action works.', 'A short, testable scope keeps the first version manageable.'],
    design: ['Interface design', 'Draw the steps people will take', 'design', 'Sketch the main screen flow, including what users see when the main action succeeds or fails.', 'A screen flow reveals gaps before you write code.'],
    prototype: ['First working build', 'Build a minimal usable version', 'prototype', 'Implement one complete user flow and record how to run the build.', 'One complete flow gives you something real to test.'],
    test: ['Software testing', 'Test the main flow and common errors', 'test', 'Run the app through realistic inputs, empty states and failures. Record the results and fixes.', 'Repeatable tests build confidence that the app works when people try it.'],
    deliver: ['Deployment', 'Write a deployment and recovery checklist', 'file', 'Document the release steps, required settings, how to check a deployment and how to roll back.', 'Release instructions reduce surprises and help you recover if something breaks.'],
    launch: ['Software launch', 'Invite people to try the first release', 'note', 'Plan how testers will find the app, what they should try and where they can report problems.', 'A focused first launch gives you feedback you can act on.']
  },
  electronics: {
    validate: ['Feasibility', 'Check whether the key electronics can meet the goal', 'research', 'Compare documented component capabilities, power needs and size constraints. Record which assumptions need a test.', 'Early feasibility checks prevent buying parts that cannot meet the design goal.'],
    plan: ['Electronics requirements', 'Specify power, signals and operating conditions', 'requirement', 'List the behaviour you need and measurable limits for size, supply voltage and operating conditions.', 'Clear limits help you choose compatible components and design useful tests.'],
    design: ['Circuit and enclosure design', 'Map the circuit and enclosure', 'design', 'Show how the main modules connect and how the electronics fit inside the enclosure.', 'A diagram catches connection and fit problems before assembly.'],
    prototype: ['Bench prototype', 'Build the smallest working bench prototype', 'prototype', 'Assemble and document a version that demonstrates the main signal or control path.', 'Testing one path first makes faults easier to isolate.'],
    test: ['Electronics validation', 'Measure the prototype against its limits', 'test', 'Record expected and observed behaviour for the key signals, power needs and normal operating conditions.', 'Measurements show which requirements the real build meets.'],
    deliver: ['Production preparation', 'Prepare the parts list and assembly checks', 'file', 'Write the current part numbers, build steps and measurements needed to check each unit.', 'A build pack helps others repeat assembly and spot defects.'],
    launch: ['Pilot launch', 'Plan a small monitored pilot', 'note', 'Agree where the first units will be used and what failures or feedback you will record.', 'A monitored pilot exposes operating problems while changes are still manageable.']
  },
  mechanical: {
    validate: ['Engineering feasibility', 'Compare feasible mechanisms', 'research', 'Find candidate mechanisms and compare the expected range of movement, forces and environments.', 'A feasibility comparison helps you choose which concept is worth testing.'],
    plan: ['Engineering requirements', 'Define the key loads, fit and movement', 'requirement', 'Write limits you can measure, including interfaces and the conditions under which it must work.', 'Numerical limits give you a clear basis for design and tests.'],
    design: ['Mechanical design', 'Draw the assembly and important joints', 'design', 'Show how parts fit and move together and label the key dimensions.', 'An assembly drawing helps you catch clashes and misunderstandings.'],
    prototype: ['Engineering prototype', 'Build or mock up the critical mechanism', 'prototype', 'Demonstrate the main motion or interface with a prototype you can inspect and adjust.', 'A mechanism prototype reveals fit and movement issues early.'],
    test: ['Engineering tests', 'Measure fit, movement and repeatability', 'test', 'Test the prototype under known conditions and compare actual measurements with the requirements.', 'Measured results are more useful than assumptions about the design.'],
    deliver: ['Fabrication', 'Prepare the fabrication and inspection pack', 'file', 'Attach the drawing, assembly notes and dimensions to verify for the current design.', 'Clear fabrication instructions make parts easier to check and repeat.'],
    launch: ['Engineering handover', 'Document how to install and care for it', 'note', 'Prepare user and maintenance notes, including conditions where the design has been tested.', 'Handover notes help users work within the design’s tested limits.']
  },
  research: {
    validate: ['Prior work', 'Find relevant research or teaching examples', 'research', 'Read a few credible sources. Record what is already known and what question remains open.', 'Prior work helps you refine your question and avoid repeating known work.'],
    plan: ['Research plan', 'Define your question and what you will measure', 'requirement', 'State the research or learning objective and the observations needed to answer it.', 'Clear measures help you interpret results when you collect them.'],
    design: ['Method design', 'Draw the experiment or lesson flow', 'design', 'Map the steps, materials, comparison conditions and places where you will collect observations.', 'A visual method makes it easier for someone else to repeat your work.'],
    prototype: ['Pilot run', 'Try the method on a small scale', 'prototype', 'Run a short pilot and record what changed before collecting the full set of observations.', 'A pilot helps you find confusing steps and measurement issues.'],
    test: ['Results and interpretation', 'Record observations and compare them', 'test', 'Run the study or activity. Record actual results, unexpected outcomes and anything that limits the conclusion.', 'A record of observations separates what happened from your interpretation.'],
    deliver: ['Research materials', 'Package your methods and findings', 'file', 'Save a report or resource another person could use to understand or repeat the work.', 'Organized materials allow other people to learn from the project.'],
    launch: ['Share the results', 'Choose how to share the findings', 'note', 'Decide whether a class presentation, report, demonstration or internal archive fits your project.', 'Sharing a concise account helps others give useful feedback.']
  },
  hybrid: {
    validate: ['Feasibility and demand', 'Check the riskiest assumption', 'research', 'Find evidence for whether the audience needs it and whether the main idea is feasible with your resources.', 'A small check can prevent spending time on a direction that will not work.'],
    plan: ['Project plan', 'Write the first version’s must-haves', 'requirement', 'List the outcomes your first version needs to demonstrate and how to check them.', 'A short list of must-haves helps you choose what to do first.'],
    design: ['Design', 'Sketch how the pieces work together', 'design', 'Show the important steps, components or screens and their connections.', 'A visual design helps you find gaps before building.'],
    prototype: ['Prototype', 'Build a small version of the core idea', 'prototype', 'Create just enough to demonstrate the main function and record what it does.', 'A small testable build gives you feedback sooner.'],
    test: ['Testing', 'Check whether the prototype meets its goal', 'test', 'Try a realistic case and record the result compared with the goal or requirement.', 'Testing shows which changes matter before you release.'],
    deliver: ['Delivery preparation', 'Write the release or handover checklist', 'file', 'Record the steps and resources needed to reproduce or share the current version.', 'A checklist makes the first release repeatable.'],
    launch: ['Launch', 'Share it with a small first group', 'note', 'Write who will receive the first version, how they will use it and how you will collect feedback.', 'Early feedback helps you improve the parts people care about.']
  }
};

const activityKinds: Record<Evidence, AdaptiveActivity['kind']> = {
  note: 'document', research: 'document', file: 'deliverable', requirement: 'requirement',
  budget: 'document', design: 'deliverable', prototype: 'milestone', test: 'deliverable', decision: 'decision'
};

function activity(
  key: string,
  topic: Topic,
  dependencies: string[],
  options: Partial<AdaptiveCompletionPolicy> = {}
): AdaptiveActivity {
  const [, title, evidence, description, why] = topic;
  return {
    key,
    kind: activityKinds[evidence],
    title,
    description,
    priority: ['requirement', 'test'].includes(evidence) ? 'High' : 'Medium',
    dependencies,
    completionPolicy: {
      ...evidenceGuidance[evidence], evidence, why, reviewRequired: false, optional: false, ...options,
      instructions: [...(options.instructions ?? evidenceGuidance[evidence].instructions)]
    }
  };
}

function localName(idea: string) {
  const cleaned = idea.replace(/^(?:i (?:want|plan|would like) to|we (?:want|plan|would like) to)\s+/i, '')
    .replace(/^(?:build|make|create|develop|design)\s+(?:(?:a|an|the)\s+)?/i, '').trim();
  const words = (cleaned || idea).split(/\s+/).slice(0, 8).join(' ').replace(/[.!?,;:]+$/, '') || 'New project';
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 120);
}

const budgetTopic: Topic = [
  'Plan', 'Set a budget and resource list', 'budget',
  'Write down what you can spend, what you already have and where you need a quote or some help.',
  'A resource list makes it easier to choose how much to build now.'
];

const reviewTopic: Topic = [
  'Review', 'Review the release evidence', 'note',
  'Save the checks you reviewed and remaining issues. Request a review of your release plan.',
  'A separate release decision helps the team consider what is safe or ready to share.'
];

export function makeAdaptivePlan(input: AdaptiveProfile, options: { requireReleaseReview?: boolean } = {}): AdaptivePlan {
  const category = input.category ?? inferAdaptiveCategory(input.idea) ?? 'hybrid';
  const profile = { ...input, category };
  const topics: Record<AdaptiveLifecycle, Topic> = {
    discover: commonDiscover, ...categoryTopics[category], improve: commonImprove
  };
  const startedAt = input.stage ? ADAPTIVE_LIFECYCLE.indexOf(input.stage) : -1;
  let precedingRequiredKey: string | undefined;
  const stages = ADAPTIVE_LIFECYCLE.map((stage, position) => {
    const topic = topics[stage];
    const key = `${stage}-work`;
    const optional = category === 'research' && stage === 'launch';
    const step = activity(key, topic, precedingRequiredKey ? [precedingRequiredKey] : [], { optional });
    if (!optional) precedingRequiredKey = key;
    const activities = [step];

    if (position < startedAt) {
      step.completionPolicy.instructions.unshift('If you already did this work, add the records you have and check they still apply.');
    }
    if (stage === 'discover' && profile.audience) {
      step.completionPolicy.instructions.push('Start with the audience you entered and confirm what they need before committing to it.');
    }
    if (stage === 'plan' && profile.objective) {
      step.completionPolicy.instructions.push('Compare your first set of requirements with the objective you entered.');
    }
    if (stage === 'prototype' && profile.resources) {
      step.completionPolicy.instructions.push('Pick a build approach you can try with the resources you entered.');
    }
    if (stage === 'prototype' && profile.experience && /new|beginner|first|none|learn/i.test(profile.experience)) {
      step.completionPolicy.instructions.unshift('Choose one small behaviour you can try with a familiar tool before learning a new one.');
    }
    if (stage === 'plan') {
      activities.push(activity('plan-budget', budgetTopic, [key], { optional: !profile.budget && !profile.resources }));
      if (profile.budget || profile.resources) precedingRequiredKey = 'plan-budget';
    }
    if (stage === 'deliver' && options.requireReleaseReview) {
      activities.push(activity('deliver-review', reviewTopic, [key], { reviewRequired: true }));
      precedingRequiredKey = 'deliver-review';
    }

    return { key: stage, name: topic[0], description: topic[3], activities };
  });
  return adaptivePlanSchema.parse({ name: localName(profile.idea), profile, stages });
}
