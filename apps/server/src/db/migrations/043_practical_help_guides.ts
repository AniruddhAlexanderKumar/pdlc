import { sql, type Kysely } from 'kysely';

const guides = [
  {
    slug: 'start-with-journey', title: 'Start a project from an idea', category: 'Getting Started',
    summary: 'Describe what you want to build, preview the plan and start your first step.',
    keywords: ['first project', 'beginner', 'walkthrough', 'setup'],
    body: `1. Open Journey and choose New project. In a team workspace, an owner or admin creates the project.
2. Describe what you want to build in a sentence. For example, “I want to make a desk lamp for students who share a room.”
3. Choose See my plan. If you know who will use the product or how far along you are, share that under Add project details.
4. Review the proposed stages and give the project a name. Choose Create project to save it.
5. In Journey, select Continue to open the next step. Save notes as you go, and use Save and finish step when you have done the requested work.

From Help Centre, choose Get a quick overview to see how Journey, Design Studio and AI Assistant fit together.`
  },
  {
    slug: 'save-work-in-journey', title: 'Save work and check what comes next', category: 'Journey',
    summary: 'Attach a file or design to a step, finish the step and check what is holding up work.',
    keywords: ['notes', 'files', 'upload', 'checklist', 'blocked', 'progress'],
    body: `1. Open Journey and choose a project. Select Continue or open a step in the plan.
2. Read what the step asks you to do. For example, if the step asks you to find out who needs your idea, record what you learned from the people you spoke to.
3. Save your notes. If the step calls for a drawing or test result, use its files and designs area to attach it.
4. When the work is ready, finish it or send it for review if the step asks for approval.
5. Look at the next step at the top of Journey. If a step is locked, check the work it depends on. In a team workspace, check who is assigned to it as well.`
  },
  {
    slug: 'make-and-share-a-design', title: 'Make a diagram or simple 3D model', category: 'Design Studio',
    summary: 'Make an editable design, link it to a Journey step and download a saved 3D model.',
    keywords: ['drawing', 'cad', 'stl', 'prototype', 'version', 'shape'],
    body: `1. Open Design Studio and select a project. Under Link new work to, choose the Journey step the design belongs to, or choose Project only.
2. Enter a name. Choose Create diagram to sketch how parts fit together, or Create 3D model to make a simple solid shape.
3. For a 3D model, pick a box, cylinder or triangular prism and enter the dimensions in millimetres. Drag the preview to turn the model.
4. Choose Save a version. Use Version history to reopen an older version as a new one, or Download STL to share a saved mesh.
5. Return to the Journey step to find the linked design. In a team workspace, the assigned person can attach work to that step.`
  },
  {
    slug: 'chat-with-ai-assistant', title: 'Ask the AI Assistant for help', category: 'AI Assistant',
    summary: 'Send a message, ask about a particular step and find your past chats.',
    keywords: ['bot', 'message', 'draft', 'suggestion', 'source', 'history'],
    body: `1. Open AI Assistant. Type a question and choose Send. Enter sends the message, and Shift+Enter adds a new line.
2. To ask about a saved project, choose it under Chat details before sending your first message. You can also open the Assistant directly from a Journey step or a design.
3. Try “What should I work on next?” Use the source links under a reply to check the work it refers to.
4. Open Chats to find a previous conversation. To talk about a different project, choose New chat.
5. Review drafts before using them. When AI generation is unavailable, saved project summaries and some help answers can still work. Keep passwords and sensitive information out of messages.`
  },
  {
    slug: 'assign-journey-steps', title: 'Assign and review team steps', category: 'Team Collaboration',
    summary: 'Give each Journey step an owner and see how work moves through review.',
    keywords: ['teammate', 'admin', 'role', 'permission', 'responsibility', 'approval'],
    body: `1. Create or switch to a team workspace. An owner or admin can invite teammates from Settings & team.
2. Open the project in Journey and expand the step you want to assign. Use Assign this step to choose a teammate.
3. Have that person open the step and save their work. The assigned teammate is the one who can finish the step.
4. If the step needs approval, an owner or admin reviews it. They can approve the work or ask for changes.
5. If someone cannot finish a step, check the assignment, whether earlier work is still blocking it, and whether the step is waiting for review.`
  },
  {
    slug: 'find-a-project-or-design', title: 'Find missing work or get support', category: 'Troubleshooting',
    summary: 'Check the workspace, project and step filters, then contact support if you are still stuck.',
    keywords: ['missing', 'lost', 'cannot find', 'error', 'ticket'],
    body: `1. Open the account menu and check which workspace you are in. Personal and team workspaces keep separate projects.
2. In Journey or Design Studio, check the project picker. In Design Studio, clear the step filter by choosing Project only and look under Other project designs when it appears.
3. If a teammate created the project, ask them to check that you joined the same workspace. Some actions are available only to the assigned teammate or a workspace admin.
4. If the issue continues, open Help Centre and choose Contact support. Describe what you tried, what happened and which project was affected. Leave out passwords and other sensitive information.`
  }
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const guide of guides) {
    await sql`
      WITH added AS (
        INSERT INTO help_articles (slug, title, summary, category, body, keywords, audience, status)
        VALUES (${guide.slug}, ${guide.title}, ${guide.summary}, ${guide.category}, ${guide.body}, ${guide.keywords}, 'everyone', 'published')
        ON CONFLICT (slug) DO NOTHING
        RETURNING *
      )
      INSERT INTO help_article_revisions (article_id, actor_id, snapshot)
      SELECT id, NULL, jsonb_build_object(
        'slug', slug, 'title', title, 'summary', summary, 'category', category, 'body', body,
        'keywords', keywords, 'audience', audience, 'status', status
      ) FROM added
    `.execute(db);
  }
}
