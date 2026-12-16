import {
  adaptivePlanSchema,
  inferAdaptiveCategory, productSignals,
  interpretAdaptiveProfile,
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

const discovery: Partial<Record<AdaptiveCategory, Topic>> = {
  physical: ['Use setting', 'Describe where someone would use the product', 'note',
    'Name the user, the task, the surroundings and what is awkward about existing products.',
    'Real use conditions guide size, material and durability choices.'],
  electronics: ['System purpose', 'Describe what the electronics should detect or control', 'note',
    'Name the user, input, expected response and conditions that might interfere.',
    'A clear input and response help you judge component options.'],
  mechanical: ['Engineering need', 'Describe the movement or support someone needs', 'note',
    'Record the task, what must move or stay fixed, and the space available. Mark unknown limits.',
    'The intended motion and fit guide the choice of mechanism.'],
  software: ['User workflow', 'Describe a task the application should simplify', 'note',
    'Name the user, their current steps and where they lose time or make errors.',
    'An observed difficulty gives the first screen a purpose.'],
  digital: ['Platform value', 'Identify the outcome people need from the platform', 'note',
    'Describe who provides information, who uses the result and what a poor result would cost them.',
    'The cost of errors helps set access and quality checks.'],
  hybrid: ['Connected experience', 'Describe what the device and software do together', 'note',
    'Record the user action, the device response and what the software should show, including when offline.',
    'A shared scenario tells each subsystem what it must provide.']
};

const commonImprove: Topic = [
  'Improve', 'Choose the next improvement', 'decision',
  'Compare what you learned in testing and launch with your original goal. Pick one change to try next.',
  'One clear change is easier to test and learn from.'
];

type CategoryTopics = Record<Exclude<AdaptiveLifecycle, 'discover' | 'improve'>, Topic>;

const categoryTopics: Record<Exclude<AdaptiveCategory, 'digital' | 'marketplace' | 'service' | 'other'>, CategoryTopics> = {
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

const reviewScope: Topic = [
  'Professional review', 'Have a qualified professional review the scope and risks', 'file',
  'Document the intended use, unresolved safety concerns and questions about local rules. Ask a qualified professional to review what work is appropriate before going further.',
  'A qualified review sets the boundaries for safe work and identifies decisions that need specialist judgement.'
];

const tradeoffs: Topic = [
  'Resource constraints', 'Compare what fits the budget and tools you have', 'decision',
  'Choose a smaller first trial and record what you will borrow, postpone or ask someone to help with.',
  'An early trade-off keeps work achievable with the resources available.'
];

const coordination: Topic = [
  'Team coordination', 'Agree who owns each part of the project', 'decision',
  'Record an owner for each workstream and agree who will check that the parts work together.',
  'Clear ownership lets several people work at the same time without losing decisions.'
];

const transfer: Topic = [
  'Work already done', 'Check which earlier work still applies', 'file',
  'Attach a record of what already exists, what has been checked and what still needs attention.',
  'Evidence from earlier work helps you start where you are without repeating it.'
];

const beginnerTrial: Topic = [
  'Practice', 'Try one small example first', 'note',
  'Pick a small part you can explain or demonstrate using a familiar tool. Record what you tried and what you still need to learn.',
  'A short practice run makes the full task easier to approach.'
];

const appliedTopics = {
  marketplace: {
    validate: ['Both sides of the market', 'Talk to hirers and people looking for work', 'research', 'Compare what both groups need from a match and where their expectations differ.', 'A marketplace needs a useful exchange for both groups.'],
    design: ['Matching rules', 'Agree how a match and a dispute will be handled', 'decision', 'Describe how someone can accept, decline or ask for help with a match.', 'Clear rules help you test the service before building software.'],
    prototype: ['Manual matching pilot', 'Document a small manual matching trial', 'file', 'Use sample listings or consenting participants to check the handoff. Save a record of what happened.', 'A manual pilot tests whether a match is useful before you automate it.'],
    test: ['Match quality', 'Check whether a match meets both sides’ needs', 'test', 'Record what each side expected and whether the trial met it.', 'Match quality matters even when a listing receives a quick response.']
  },
  clothing: {
    plan: ['Garment brief', 'Write requirements for fit, use and materials', 'requirement', 'Decide how the garment should fit and what you need to verify about its materials.', 'Checkable requirements help compare samples and supplier claims.'],
    design: ['Fabric and pattern choices', 'Compare patterns and fabric samples', 'file', 'Attach swatch or pattern notes, including what you know about where the materials come from.', 'Fit and material choices affect how the garment feels and holds up.'],
    prototype: ['Sample garment', 'Record a fitting with a sample garment', 'file', 'Save fitting notes and what should change before another sample.', 'A fitting lets you find problems before placing an order.'],
    test: ['Wear and care', 'Check fit, comfort and care instructions', 'test', 'Record how the sample fits and what changes after ordinary use and care.', 'A sample can look right and still be impractical to wear or care for.']
  },
  service: {
    design: ['Service handoff', 'Walk through what happens from request to delivery', 'decision', 'Describe what the customer and the person delivering the service each do, including where to ask for help.', 'A clear handoff helps avoid delays and confusion.'],
    prototype: ['Small service trial', 'Save notes from a short trial of the service', 'file', 'Run a small rehearsal and capture where participants needed help.', 'A rehearsal exposes unclear roles before a wider launch.']
  },
  nonprofit: {
    validate: ['Community needs', 'Ask learners and partners what would help', 'research', 'Record what people already use, who is left out and what a suitable session could offer.', 'Community input keeps the work focused on a real need.'],
    design: ['Session plan', 'Outline a session and check who can access it', 'decision', 'Describe the activities, materials and help participants might need.', 'An accessible session is easier to try with a varied group.'],
    deliver: ['Programme handover', 'Prepare facilitator and partner notes', 'file', 'Summarise the session, materials and how someone can run it again.', 'Clear materials let a partner repeat a successful session.']
  },
  food: {
    validate: ['Restaurant demand', 'Find out when and why diners would visit', 'research', 'Compare occasions, price expectations and alternatives in the intended area.', 'Demand depends on the occasion as well as the menu.'],
    plan: ['Menu and service scope', 'Define the menu and service you want to offer', 'requirement', 'Write down the number of dishes, service hours and what customers must be told.', 'A narrow menu is easier to plan and review.'],
    design: ['Service rehearsal', 'Plan the order-to-table experience', 'decision', 'Describe ordering, handoffs and the information diners need. Ask a qualified local professional about food safety and permits.', 'A rehearsal plan reveals gaps before serving anyone.'],
    prototype: ['Rehearse the service', 'Record a tabletop service rehearsal', 'file', 'Walk through sample orders on paper and record questions for a qualified reviewer.', 'A rehearsal exposes handoff problems without requiring a live service.']
  },
  computation: {
    validate: ['Prior research', 'Choose a published result to compare against', 'research', 'Record a source, what it measured and the limits of the comparison.', 'An independent reference makes it easier to spot modelling mistakes.'],
    plan: ['Study protocol', 'Specify inputs, assumptions and success measures', 'requirement', 'Write down the study boundaries and what you will consider a usable result.', 'An agreed protocol makes comparisons reproducible.'],
    design: ['Reproducibility', 'Document how someone can repeat the analysis', 'file', 'Record input versions, the analysis environment and what outputs you expect to keep.', 'A reproducible setup helps separate real differences from setup errors.'],
    prototype: ['Reference run', 'Record a small reference run', 'file', 'Save the inputs and output from one small run with its assumptions.', 'A small run can uncover setup errors before a larger study.'],
    test: ['Check the results', 'Compare against a reference and report uncertainty', 'test', 'Record differences from the reference, assumptions and what the result does not establish.', 'Uncertainty matters when interpreting a computational study.']
  },
  robotics: {
    design: ['Interfaces', 'Document how the main modules connect', 'design', 'Record the interfaces between software, sensing and mechanical parts for review.', 'Interface mistakes can undermine otherwise successful parts.'],
    prototype: ['Simulation', 'Document a safe simulated behaviour check', 'file', 'Record the intended behaviour and a simulated example for review.', 'A simulation makes assumptions visible before physical work.'],
    test: ['Integration review', 'Review evidence from the subsystem checks', 'test', 'Compare documented observations across modules and note unresolved risks for a qualified reviewer.', 'Separate module checks do not establish that the combined system is safe.']
  }
} satisfies Record<string, Partial<Record<AdaptiveLifecycle, Topic>>>;

function classify(input: AdaptiveProfile) {
  const text = [input.idea, input.audience, input.objective, input.industry, input.technology].filter(Boolean).join(' ');
  const specialist = /\b(?:hazardous materials?|medtech|high[- ]?voltage|life.support|surgical|prescription|radiation|explosives?|firearms?|weapons?|pathogens?|toxic chemicals?|mains.powered|industrial pressure vessels?)\b/i.test(text);
  const signals = {
    learning: /\b(education(al)?|learning|tutoring|lessons?)\b/i.test(text) && /\b(applications?|apps?|software|websites?|platforms?)\b/i.test(text),
    packaging: /\b(packaging|reusable cartons?|shipping boxes)\b/i.test(text),
    clothing: /\b(clothing|fashion|garment|apparel|textiles?)\b/i.test(text),
    nonprofit: /\b(nonprofit|non.profit|charity|community programme|education(al)? program)\b/i.test(text),
    food: /\b(restaurant|food|beverage|cafe|café|menu|bakery|catering)\b/i.test(text),
    computation: !specialist && /\b(simulat\w*|computational|numerical study|literature review)\b/i.test(text) && /\b(research|study|analysis|aerospace|thesis)\b/i.test(text),
    robotics: /\b(robot\w*|actuators?|autonomous system)\b/i.test(text),
    regulated: specialist || /\b(medical|clinical|diagnos\w*|therapeutic|implant\w*|pacemaker|patient\w*|safety.critical|aircraft|aerospace|drone|aviation|rocket\w*|high.voltage|food|beverage|restaurant|bakery|catering|cafe|robot\w*)\b/i.test(text),
    noBuild: specialist || /\b(medical|clinical|diagnos\w*|therapeutic|implant\w*|pacemaker|patient\w*|high.voltage|safety.critical|aircraft|aerospace|drone|aviation|rocket\w*)\b/i.test(text),
    complex: /\b(multidisciplinary|integrat\w*|multiple|sensor\w*|partner\w*|hardware and software)\b/i.test(text)
  };
  return signals;
}

export const ADAPTIVE_FOCUS = ['accessibility', 'supplier', 'privacy', 'handover'] as const;
type Focus = typeof ADAPTIVE_FOCUS[number];

const followUpTopics: Record<Focus, Topic> = {
  accessibility: ['Accessibility', 'Check who may have trouble using it', 'research',
    'Record one access barrier and how you could check it with someone affected.', 'Early accessibility checks help more people use the result.'],
  supplier: ['Supply options', 'Compare a second source for a key resource', 'decision',
    'Consider availability, cost and lead time, then write down when you would switch.', 'A backup option makes a supply change easier to handle.'],
  privacy: ['Privacy', 'Check what information the project actually needs', 'decision',
    'Write down the information you plan to collect, who needs it, and what can be left out.', 'Collecting less information makes it easier to protect and explain.'],
  handover: ['Handover', 'Check what a new owner needs to pick up the work', 'file',
    'Save a short set of handover notes and ask someone unfamiliar with the project to read it.', 'A clear handover reduces delays when someone else takes over.']
};

export function makeAdaptivePlan(rawProfile: AdaptiveProfile, options: { requireReleaseReview?: boolean; requireStudio?: boolean; focus?: readonly Focus[] } = {}): AdaptivePlan {
  const input = interpretAdaptiveProfile(rawProfile);
  const fit = classify(input);
  const category = input.category ?? inferAdaptiveCategory(input.idea) ?? 'other';
  const profile = { ...input, category, ...productSignals(input, category) };
  for (const key of ['industry', 'technology', 'businessModel'] as const) {
    profile.provenance = { ...profile.provenance, [key]: input[key] ? 'explicit' : profile[key] ? 'inferred' : 'unknown' };
  }
  if (category === 'other') {
    profile.assumptions = ['The product format is unclear. Check whether a service, a physical item or software fits the idea.', ...(input.assumptions ?? []).slice(0, 5)];
    if (!input.category) profile.provenance = { ...profile.provenance, category: 'unknown' };
  }
  const research = category === 'research';
  const digital = category === 'software' || category === 'digital';
  const domain = category === 'marketplace' ? 'marketplace'
    : category === 'service' ? fit.nonprofit ? 'nonprofit' : fit.food ? 'food' : 'service'
    : category === 'physical' && fit.clothing ? 'clothing'
    : research && fit.computation ? 'computation'
    : category === 'mechanical' && fit.robotics ? 'robotics' : undefined;
  fit.packaging &&= category === 'physical';
  fit.learning &&= digital;
  fit.computation &&= research;
  const operational = Boolean(domain && !research || category === 'other');
  const advanced = Boolean(input.stage && !['discover', 'validate', 'plan'].includes(input.stage));
  const pastPrototype = input.stage && ['test', 'deliver', 'launch', 'improve'].includes(input.stage);
  const resourced = Boolean(input.budget || input.resources);
  const teamSize = input.teamSize ?? 1;
  const team = teamSize > 1;
  const budget = input.budget?.replace(/(?<=\d),(?=\d{3}\b)/g, '') ?? '';
  const budgetAmount = Number(budget.match(/\d+(?:\.\d+)?/)?.[0]);
  const budgetInRupees = /₹|\b(?:inr|rupees?)\b/i.test(budget);
  const budgetInMajorCurrency = /[$€£]|\b(?:usd|cad|eur|gbp|aud)\b/i.test(budget);
  // These cutoffs select a planning exercise. They do not estimate project costs.
  const costConstrained = /\b(?:tight|limited|zero|no budget|borrow|bootstrapped)\b/i.test(budget)
    || (Number.isFinite(budgetAmount) && !/\b(?:thousand|million|lakh|crore)\b|\d\s*k\b/i.test(budget)
      && (budgetAmount === 0 || budgetInRupees && budgetAmount <= 5000 || budgetInMajorCurrency && budgetAmount <= 100));
  const guided = input.guidance ? input.guidance === 'guided' : /new|beginner|first|none|learn/i.test(input.experience ?? '');
  const complex = category === 'hybrid' || fit.complex || domain === 'robotics' || category === 'electronics' || category === 'mechanical';
  const base = category === 'digital' ? 'software'
    : ['service', 'marketplace', 'other'].includes(category) ? 'hybrid' : category as keyof typeof categoryTopics;
  const topics = { discover: discovery[category] ?? categoryTopics[base].validate, ...categoryTopics[base], improve: commonImprove };
  if (category === 'service') Object.assign(topics, {
    discover: ['Customer needs', 'Describe a request you could fulfil', 'note', 'Record the customer, the occasion and the outcome they want.', 'This sets the boundaries of the service.'],
    validate: ['Demand', 'Interview potential customers', 'research', 'Record the last time someone needed help, how they arranged it and what was missing.', 'Past requests show which problems recur.'],
    plan: ['Service promise', 'Define what a booking includes', 'requirement', 'List the promised result, exclusions and response time.', 'Staff and customers need the same expectations.'],
    ...appliedTopics.service,
    test: ['Service quality', 'Compare customer feedback with the promise', 'test', 'Record actual waiting times, missed commitments and customer comments.', 'A trial can expose hidden delays.'],
    deliver: ['Operations', 'Prepare a repeatable delivery guide', 'file', 'Save the booking workflow, escalation contacts and cover arrangements.', 'Consistent handoffs protect service quality.'],
    launch: ['Capacity', 'Decide when to accept more bookings', 'decision', 'Record capacity limits and when to add staff.', 'Demand can exceed available time.']
  } satisfies Partial<Record<AdaptiveLifecycle, Topic>>);
  if (category === 'other') Object.assign(topics, {
    discover: ['Intended outcome', 'Describe one situation that should change', 'note', 'Who needs this, and what would be different for them?', 'An example keeps the format open.'],
    plan: ['Possible formats', 'Compare two ways to meet the need', 'decision', 'Record two options, the main uncertainty and what would settle it.', 'A format choice affects later work.'],
    design: ['First scenario', 'Describe the experience in one example', 'note', 'Write the starting situation and expected outcome.', 'A concrete example is easier to discuss.'],
    prototype: ['Exploration', 'Share a low-cost example', 'research', 'Record reactions, unanswered questions and a possible format.', 'Feedback can narrow the choices.'],
    test: ['Learning review', 'Compare reactions with the original need', 'decision', 'Record supporting and conflicting feedback and what remains unknown.', 'Exploration can rule out an unsuitable format.'],
    deliver: ['Next decision', 'Choose a direction or request more evidence', 'decision', 'Record the proposed format and any unresolved risks.', 'Evidence should guide the next commitment.'],
    launch: ['Follow-up', 'Agree on the next investigation', 'note', 'Name an open question and who could answer it.', 'Keep unresolved assumptions visible.']
  } satisfies Partial<Record<AdaptiveLifecycle, Topic>>);
  if (research && !fit.computation) Object.assign(topics, {
    design: ['Methodology', 'Document how observations will be made', 'file', 'Attach the method, sampling rules, consent needs and conditions for excluding data.', 'A written method reduces bias.'],
    prototype: ['Pilot study', 'Try the method on a small sample', 'research', 'Record missing values, unclear instructions and any changes to the protocol.', 'A pilot identifies collection issues early.'],
    test: ['Analysis', 'Compare observations with the research question', 'file', 'Attach your analysis including negative or inconclusive results and possible sources of bias.', 'Evidence can contradict the initial hypothesis.']
  } satisfies Partial<Record<AdaptiveLifecycle, Topic>>);
  if (domain) Object.assign(topics, appliedTopics[domain]);
  if (domain === 'marketplace') {
    if (!/staffing|hirers/i.test(input.idea)) topics.validate = ['Supply discovery', 'Check who can fulfil a request', 'research', 'Record provider availability, coverage and constraints.', 'Requests need willing providers.'];
    topics.plan = ['Liquidity', 'Set a target for successful matches', 'requirement', 'Specify the area, acceptable waiting time and minimum share of requests fulfilled.', 'Both sides need reliable matches.'];
    topics.launch = ['Expansion', 'Decide where to expand matching', 'decision', 'Compare match rates and costs by area before expanding.', 'Expansion can reduce local availability.'];
  }
  if (domain === 'clothing') topics.discover = [
    'First collection', 'Choose a wearer and an occasion', 'note',
    'Describe a garment, who would wear it and what makes existing options uncomfortable or hard to find.',
    'An occasion gives you a way to judge fit, fabric and price.'
  ];
  if (domain === 'marketplace') topics.discover = [
    'First exchange', 'Describe one request and who could fulfil it', 'note',
    'Name both sides, where the exchange happens and what each side needs before agreeing.',
    'A marketplace depends on both sides having a reason to participate.'
  ];
  if (research) topics.discover = [
    'Research question', 'Describe a question your study could answer', 'note',
    'Write what is uncertain, who could use the findings and what observations could change your view.',
    'An answerable question helps separate evidence from expectations.'
  ];
  if (fit.learning && !domain && !research && !fit.noBuild) Object.assign(topics, {
    discover: ['Learning goal', 'Identify one task learners find difficult', 'note', 'Name the learners, the task and the point where they get stuck. Separate observations from guesses.', 'A concrete difficulty gives you a way to judge whether the lesson helps.'],
    validate: ['Learner observations', 'Observe a learner trying the task', 'research', 'With consent, record where help was needed without collecting identifying details.', 'Observed difficulties help you choose what to teach first.'],
    test: ['Accessible lesson', 'Try the lesson with keyboard navigation and error recovery', 'test', 'Record where focus moves, what happens after an error and whether progress is saved.', 'Learners need to recover from mistakes without losing work.']
  } satisfies Partial<Record<AdaptiveLifecycle, Topic>>);
  if (fit.packaging && !domain && !fit.noBuild) Object.assign(topics, {
    discover: ['Use conditions', 'Describe what the package must protect', 'note', 'Record the contents, handling conditions and intended reuse. Mark unknown conditions for follow-up.', 'A material that works in storage may fail during delivery.'],
    plan: ['Packaging requirements', 'Define acceptable protection and reuse', 'requirement', 'Record a measurable acceptance condition for each handling risk and the limits of any environmental claim.', 'These limits let you compare samples fairly.'],
    test: ['Protection checks', 'Compare the sample with its intended use', 'test', 'Record actual conditions, damage and how the sample compares with each acceptance condition.', 'A material claim alone cannot demonstrate protection.']
  } satisfies Partial<Record<AdaptiveLifecycle, Topic>>);
  if (pastPrototype && digital) topics.plan = ['Release gaps', 'Identify unresolved needs in the current version', 'requirement', 'Compare the existing flow with user feedback. Write one check for each release blocker.', 'The current version gives you a starting point for deciding what still needs attention.'];
  if (fit.noBuild && !fit.computation) {
    Object.assign(topics, {
      discover: ['Scope for review', 'Describe the intended purpose for a qualified reviewer', 'note', 'Record who could be affected, the intended outcome and questions for independent review. Keep this at concept level.', 'A qualified reviewer needs this context to assess limits and risks.'],
      validate: ['Existing evidence', 'Collect public background and open questions', 'research', 'Summarise public references and questions to take to a qualified professional.', 'A review starts with a clear account of what you know and what is uncertain.'],
      plan: ['Intended use', 'Document the proposed use and its limits', 'requirement', 'Describe the proposed use, who it affects and questions for qualified review.', 'A clear scope lets reviewers assess what further work is appropriate.'],
      design: ['Concept review', 'Record options for professional review', 'decision', 'Compare proposed concepts at a high level and save questions for a qualified reviewer.', 'Early review can clarify risks and limits before implementation.'],
      deliver: ['Review handover', 'Prepare a brief for a qualified reviewer', 'file', 'Attach the concept, intended use and unresolved questions. Record the reviewer’s advice separately.', 'A review brief lets a specialist assess what can be done safely.']
    } satisfies Partial<Record<AdaptiveLifecycle, Topic>>);
  }

  const stages: AdaptivePlan['stages'] = [];
  function group(key: string, name: string, ...steps: AdaptiveActivity[]) {
    stages.push({ key, name, description: steps[0].description, activities: steps });
  }
  function phase(key: AdaptiveLifecycle, prerequisites: string[]) {
    const step = activity(`${key}-work`, topics[key], prerequisites);
    if (guided) step.completionPolicy.effortMinutes = Math.min(480, step.completionPolicy.effortMinutes + 10);
    if (key === 'discover' && !fit.regulated) {
      step.completionPolicy.criteria = 'Save a note in your own words. ' + step.description;
      if (input.audience) step.completionPolicy.instructions.push(`Check whether this fits the audience you described (“${input.audience.slice(0, 135)}”).`);
      else if (!research) step.completionPolicy.instructions.push('Who would use this first? Record what you know or mark it as an open question.');
    }
    if (key === 'plan' && profile.industry && !fit.regulated) {
      step.completionPolicy.instructions.push('Check which constraints apply in “' + profile.industry.slice(0, 120) + '”. Record unknowns instead of assuming a standard.');
    }
    if (key === 'plan' && !input.objective && !fit.regulated) step.completionPolicy.instructions.push('What result would tell you this worked? Use that result to choose what matters most.');
    if (key === 'plan' && input.objective) step.completionPolicy.instructions.push('Check each requirement against your stated goal.');
    return step;
  }

  let start: string[] = [];
  if (advanced) {
    group('resume', transfer[0], activity('resume-evidence', transfer, []));
    start = ['resume-evidence'];
  } else {
    group('discover', topics.discover[0], phase('discover', []));
    start = ['discover-work'];
  }
  if (fit.regulated) {
    group('professional-review', reviewScope[0], activity('scope-review', reviewScope, start, {
      reviewRequired: true, readinessRequired: true,
      instructions: ['Attach the qualified reviewer’s assessment and record unresolved safety or compliance questions.', 'Ask a workspace reviewer to confirm the assessment is recorded. This approval is a project record and does not certify compliance.'],
      criteria: 'Attach a qualified professional’s review of the proposed scope and obtain workspace approval.'
    }));
    start = ['scope-review'];
  }

  if (!advanced) {
    const validation = [phase('validate', start)];
    if (category === 'marketplace' && !fit.noBuild) validation.push(activity('buyer-demand', [
      'Demand', 'Collect examples of buyer requests', 'research', 'Record frequency, urgency and what buyers would accept.', 'Provider availability alone cannot establish demand.'
    ], start));
    group('validate', topics.validate[0], ...validation);
    start = validation.map(step => step.key);
  }
  const plan = phase('plan', start);
  const planning = [plan];
  if (input.schedule) planning.push(activity('schedule-scope', [
    'Time available', 'Choose what fits the stated schedule', 'decision',
    `For “${input.schedule}”, list essential work, review time and what can wait. Record any conflict.`,
    'Reducing scope protects time for checks that cannot be skipped.'
  ], start, { criteria: 'Record the time constraint, the scope you chose and what will wait.' }));
  if (domain === 'clothing' && !fit.regulated) planning.push(activity('fabric-supply', [
    'Fabric supply', input.resources && /supplier/i.test(input.resources) ? 'Check what your supplier can provide' : 'Compare sources for sample fabric', 'research',
    'Record fabric availability, minimum order size and sample costs. Label estimates and confirm them before ordering.',
    'A material that fits your design may be unavailable in the quantity you need.'
  ], start));
  if (fit.packaging && !fit.regulated && !domain) planning.push(activity('material-options', [
    'Material options', 'Compare materials and sourcing limits', 'research',
    'Record supplier sources, sample availability and evidence for reuse or disposal claims. Flag missing information.',
    'Availability and documented properties narrow the options worth sampling.'
  ], [], { criteria: 'Save material alternatives with sources and unresolved limitations.' }));
  if (resourced) {
    planning.push(activity('plan-budget', budgetTopic, start));
    if (costConstrained) planning.push(activity('plan-tradeoff', tradeoffs, ['plan-work', 'plan-budget']));
  }
  if (guided && !fit.noBuild) planning.push(activity('plan-practice', beginnerTrial, ['plan-work']));
  if (team) planning.push(activity('plan-ownership', coordination, start));
  if (teamSize >= 5) planning.push(activity('plan-handoffs', [
    'Team handoffs', 'Agree how the workstreams will hand work over', 'decision',
    'Record one shared check and when each team needs results from the others.',
    'Agreed handoffs help several people work in parallel.'
  ], ['plan-ownership']));
  if (domain === 'nonprofit') planning.push(activity('plan-partner', [
    'Partner commitment', 'Confirm a venue or programme partner', 'note',
    'Record who can host the first session and what access or support they can offer.',
    'A confirmed partner makes the first session possible.'
  ], start));
  group('plan', topics.plan[0], ...planning.slice(0, 8));
  if (planning.length > 8) group('coordination', 'Coordination', ...planning.slice(8));
  let prior = [
    ...(costConstrained ? ['plan-tradeoff'] : resourced ? ['plan-work', 'plan-budget'] : ['plan-work']),
    ...(domain === 'clothing' && !fit.regulated ? ['fabric-supply'] : []),
    ...(input.schedule ? ['schedule-scope'] : []),
    ...(fit.packaging && !fit.regulated && !domain ? ['material-options'] : []),
    ...(guided && !fit.noBuild ? ['plan-practice'] : []),
    ...(team ? [teamSize >= 5 ? 'plan-handoffs' : 'plan-ownership'] : []),
    ...(domain === 'nonprofit' ? ['plan-partner'] : [])
  ];

  if (fit.noBuild && !fit.computation) {
    group('design', topics.design[0], phase('design', prior));
    group('deliver', topics.deliver[0], phase('deliver', ['design-work']), activity('deliver-review', reviewTopic, ['deliver-work'], { reviewRequired: true, readinessRequired: true }));
    return adaptivePlanSchema.parse({ name: localName(profile.idea), profile, stages });
  }

  // Each parallel record gates the next outcome through the existing dependency graph.
  function record(key: string, title: string, evidence: Evidence, result: string, why: string, deps = prior) {
    return activity(key, [title, title, evidence, result, why], deps, { criteria: result });
  }
  function checkpoint(key: string, name: string, ...steps: AdaptiveActivity[]) {
    group(key, name, ...steps);
    prior = steps.map(step => step.key);
  }
  if (!pastPrototype && !fit.regulated) {
    if (category === 'physical' && !domain && !fit.packaging) checkpoint('sourcing', 'Materials and supply',
      record('supply-limits', 'Compare materials and component suppliers', 'research', 'Save two options with dimensions, availability, cost and supplier references.', 'Supply limits affect the shape and price of a sample.'));
    if (category === 'electronics') checkpoint('architecture', 'System architecture',
      record('signal-map', 'Map components and firmware interfaces', 'file', 'Attach a block diagram with inputs, outputs and any firmware responsibilities.', 'Interfaces determine which parts can work together.'),
      record('parts', 'Check component supply', 'research', 'Record availability and a compatible alternative for critical parts.', 'A missing component can delay integration.'));
    if (category === 'mechanical') checkpoint('fabrication-options', 'Assembly constraints',
      record('process', 'Choose materials and a fabrication process', 'decision', 'Record the material, process, achievable tolerances and how they affect assembly fit.', 'Parts must fit after fabrication.'));
    if (digital) {
      checkpoint('architecture', 'User stories and architecture',
        record('stories', 'Describe one user story and its acceptance checks', 'requirement', 'Record who does what, the expected result and one failure case.', 'The same examples can guide debugging.'),
        record('security', 'Map data flow and access controls', 'decision', 'Record system boundaries, stored data, access rules and recovery steps.', 'Unnecessary data increases exposure.'));
      if (category === 'digital') checkpoint('platform', 'Platform boundaries',
        /\b(ai|machine learning|artificial intelligence)\b/i.test([input.idea, input.technology].join(' '))
          ? record('model-evaluation', 'Define model evaluation cases', 'file', 'Attach representative cases, unacceptable outputs and a human fallback.', 'An average score can hide harmful errors.')
          : record('roles', 'Define access across platform roles', 'requirement', 'List allowed and denied operations for each role.', 'Different groups share the platform.'));
    }
    if (category === 'service') checkpoint('capacity', 'Staffing and pricing',
      record('staff', 'Assign coverage for each service step', 'decision', 'Record roles, tools, available hours and backup coverage.', 'A booking needs a responsible person.'),
      record('price', 'Estimate the cost of one booking', 'budget', 'Record time, expenses and a proposed price or funding source.', 'A trial should reveal whether delivery is sustainable.'));
    if (category === 'marketplace') checkpoint('trust', 'Trust and fulfilment',
      record('disputes', 'Set payment and dispute rules', 'decision', 'Record payment timing, failed fulfilment, refunds and escalation.', 'Both sides need a way to resolve failures.'),
      record('trust-rules', 'Define participant safeguards', 'requirement', 'Record eligibility, reporting and review rules for unsafe listings.', 'A pilot needs safeguards before matching begins.'));
    if (research) checkpoint('protocol', 'Study design',
      record('hypothesis', 'State the hypothesis or exploratory objective', 'note', 'Record the expected result or open question and what would challenge it.', 'This separates predictions from later observations.'));
  }
  if (category === 'hybrid' && !fit.regulated) {
    topics.design = ['Connected system', 'Diagram the device and app boundaries', 'design', 'Show the data path, handoffs and recovery when the connection fails.', 'Interfaces can be checked before integration.'];
    topics.prototype = ['First integration', 'Connect the device and software in a limited trial', 'prototype', 'Save a record of one complete exchange across the agreed interfaces.', 'A working exchange exposes incompatible assumptions.'];
    const outputs = {
      device: 'Record physical constraints and connection points.',
      mechanics: 'Attach an assembly drawing with fit and clearance checks.',
      electronics: 'Attach a block diagram showing signal boundaries.',
      firmware: 'Record supported messages and recovery states.',
      software: 'Record the app flow for connection, data exchange and offline recovery.'
    };
    checkpoint('subsystems', 'Subsystem interfaces', ...profile.subsystems.map(part =>
      record('part-' + part, 'Review the ' + part + ' interface', ['electronics','mechanics'].includes(part) ? 'file' : 'requirement',
        outputs[part], 'The connected system depends on agreement across interfaces.')));
    checkpoint('integration', 'Integration agreement',
      record('interface-contract', 'Reconcile subsystem interfaces', 'decision', 'Compare each handoff, resolve mismatched formats and assign an owner for each remaining gap.', 'Independent parts can disagree at their boundaries.'));
    topics.test = ['Integrated trial', 'Test the connected system end to end', 'test', 'Record observed data transfer, disconnection and recovery against the agreed interfaces.', 'Subsystem checks alone cannot demonstrate recovery.'];
  }

  const studioRequired = options.requireStudio && !fit.regulated && !research
    && !(pastPrototype && digital) && !['service', 'marketplace', 'other'].includes(category);
  function studioDesign(step: AdaptiveActivity) {
    step.completionPolicy.studioRequired = true;
    step.completionPolicy.instructions = [
      'Open Design Studio. ' + step.description.slice(0, 215),
      'Save your design on this step and mark the design task complete.'
    ];
    step.completionPolicy.criteria = 'Save an eligible native design or attach a documented external design revision in Studio, then finish this step.';
    return step;
  }
  function standaloneStudioDesign() {
    return studioDesign(activity('studio-design', [
      'Design Studio', 'Save your project design in Design Studio', 'design',
      'Show the main parts, screens or steps of your idea in a diagram, sketch or 3D model.',
      'A saved design gives you and your team one place to see how the idea works.'
    ], []));
  }
  if (!pastPrototype) {
    const useStudioForDesign = studioRequired && topics.design[2] === 'design';
    const design = phase('design', useStudioForDesign ? [] : prior);
    const extraStudio = studioRequired && !useStudioForDesign ? [standaloneStudioDesign()] : [];
    if (useStudioForDesign) studioDesign(design);
    const prototype = phase('prototype', ['design-work', ...(useStudioForDesign ? prior : extraStudio.map(step => step.key))]);
    if (useStudioForDesign && digital && !prototype.dependencies.includes('plan-work')) prototype.dependencies.push('plan-work');
    if (complex) {
      const integration = activity('design-integration', [
        'Parallel checks', 'Document what must work together', 'requirement',
        'Write a checkable requirement for each handoff between the parts and identify which ones can be checked independently.',
        'Interface checks let work advance in parallel and give the team a shared target.'
      ], prior);
      prototype.dependencies.push(integration.key);
      group('design', topics.design[0], design, ...extraStudio, integration);
      group('prototype', topics.prototype[0], prototype);
    } else if (operational || research) {
      group('prototype', topics.prototype[0], design, ...extraStudio, prototype);
    } else {
      group('design', 'Design and first version', design, ...extraStudio, prototype);
    }
    prior = ['prototype-work'];
  } else if (studioRequired) {
    const design = standaloneStudioDesign();
    group('studio-design', 'Design Studio', design);
    prior = [...prior, design.key];
  }

  if (research && !fit.regulated) checkpoint('observations', 'Data collection',
    record('dataset', 'Collect observations using the agreed method', 'file', 'Attach a permitted dataset or an anonymised collection log with exclusions.', 'The analysis needs a traceable source.'));
  const checks = [...new Set(options.focus ?? [])];
  if (domain === 'clothing' && checks.includes('supplier')) checks.splice(checks.indexOf('supplier'), 1);
  if (domain === 'marketplace' && !checks.includes('privacy')) checks.push('privacy');
  if (checks.length && !fit.regulated) group('extra-checks', 'Extra checks for this project', ...checks.map(focus =>
    activity(`focus-${focus}`, followUpTopics[focus], prior, { optional: true })));
  group('test', topics.test[0], phase('test', prior));
  let deliveryGate = 'test-work';
  if (fit.learning && !fit.regulated && !domain && !research) {
    group('pilot', 'Learning pilot', activity('pilot-results', [
      'Learning pilot', 'Check whether learners can complete the task', 'test',
      'Invite a small consenting group to try the lesson. Compare attempts before and after, noting where help was needed.',
      'A working interface alone cannot show whether the lesson helped.'
    ], ['test-work'], { criteria: 'Record anonymised observations, limitations and one improvement based on the pilot.' }));
    deliveryGate = 'pilot-results';
  } else if (fit.packaging && !fit.regulated && !domain) {
    group('sourcing', 'Pilot feasibility', activity('sourcing-decision', [
      'Pilot feasibility', 'Decide whether to order a pilot batch', 'decision',
      'Compare sample results, supplier limits and applicable compliance questions. Refer unresolved claims to a qualified reviewer.',
      'A successful sample may still be hard to source consistently.'
    ], ['test-work', 'material-options']));
    deliveryGate = 'sourcing-decision';
  }
  prior = [deliveryGate];
  if (!fit.regulated) {
    if (category === 'electronics') checkpoint('system', 'System verification',
      record('system-test', 'Check the integrated system beyond the bench', 'test', 'Record observed behaviour under intended conditions and any interface failures.', 'Individual measurements can miss system faults.'));
    if (category === 'mechanical') checkpoint('iteration', 'Drawing revision',
      record('tolerances', 'Review measured dimensions against the CAD assembly', 'decision', 'Record deviations, drawing revision and required retests before fabrication.', 'Inspection needs current dimensions.'));
    if (category === 'marketplace') checkpoint('economics', 'Transaction economics',
      record('margin', 'Calculate the cost of a completed match', 'budget', 'Record revenue, support costs, failed matches and cost per fulfilled request.', 'Transaction volume can conceal losses.'));
    if (research) checkpoint('replication', 'Reproducibility',
      record('replicate', 'Check whether the analysis can be repeated', 'file', 'Record repeat results, differences, limitations and unresolved uncertainty.', 'A reader needs to understand the limits of the findings.'));
    if (digital && !fit.learning) checkpoint('operations', 'Maintenance',
      record('monitor', 'Plan monitoring and bug triage', 'decision', 'Name failure signals, who investigates them and how fixes will be retested.', 'Maintenance needs an owner after deployment.'));
  }
  deliveryGate = prior[0];
  const delivery = phase('deliver', [deliveryGate]);
  const finalSteps = [delivery];
  if (category === 'physical' && !fit.regulated && !domain) {
    topics.launch = ['Distribution and support', 'Plan first deliveries and after-sales support', 'note',
      'Record shipping checks, return handling and how you will track recurring faults after delivery.',
      'Early returns can reveal problems missed during sample testing.'];
  }
  const needsReview = options.requireReleaseReview || fit.regulated;
  const review: Topic = research ? ['Study review', 'Review the research record', 'note',
    'Check the method, evidence and limitations before sharing findings.', 'Review keeps unsupported claims out of the report.']
    : category === 'other' ? ['Direction review', 'Review the proposed direction', 'note',
      'Summarise remaining uncertainties for review.', 'The format still needs confirmation.'] : reviewTopic;
  if (needsReview) finalSteps.push(activity('deliver-review', review, ['deliver-work'], {
    reviewRequired: true, readinessRequired: Boolean(fit.regulated)
  }));
  const gate = needsReview ? 'deliver-review' : 'deliver-work';
  if (research) {
    finalSteps.push(activity('share-findings', topics.launch, [gate], { optional: true }));
  } else if (operational || complex) {
    group('deliver', topics.deliver[0], ...finalSteps);
    const launch = phase('launch', [gate]);
    group('launch', topics.launch[0], launch, activity('improve-work', commonImprove, [launch.key], { optional: true }));
    return adaptivePlanSchema.parse({ name: localName(profile.idea), profile, stages });
  } else {
    finalSteps.push(phase('launch', [gate]));
    finalSteps.push(activity('improve-work', commonImprove, ['launch-work'], { optional: true }));
  }
  group('deliver', topics.deliver[0], ...finalSteps);
  return adaptivePlanSchema.parse({ name: localName(profile.idea), profile, stages });
}
