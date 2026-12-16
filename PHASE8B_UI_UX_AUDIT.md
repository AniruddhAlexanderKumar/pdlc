# Baseline review · b09b380

Active React router declarations before edits. Findings include inspection targets, not confirmed browser failures. AGENTS excludes historical Next routes from the running app. Server pre-launch holding page takes precedence. Check gate and separate product-designer.html frame independently.

| Route | Component | Finding or review target |
|---|---|---|
| /login | AuthPage | Guest redirect and login focus |
| /signup | AuthPage | Password feedback during registration |
| /register | AuthPage | Registration alias shares errors |
| /join/:token | JoinPage | Invalid invitation recovery |
| /reset | ResetPage | Missing reset token guidance |
| /reset/:token | ResetPage | Password reveal missing |
| /forgot-password | ForgotPasswordPage | Pending reset delivery |
| /verify-email | VerifyEmailPage | Expired verification announcement |
| /terms | TermsPage | Long legal text |
| /privacy | PrivacyPage | Policy links and contrast |
| /request-access | RequestAccessPage | Request validation |
| /pricing | Navigate | Home redirect |
| /pricing/* | Navigate | Nested redirect |
| /review | ReviewRoute | Review link expiry |
| /founders/* | FoundersUnavailable | Experimental unavailable state |
| /contact | Navigate | Contact redirect |
| /demo | Navigate | Demo redirect |
| /try-demo | TryDemoPage | Loading and exit |
| /admin | AdminDashboard | Restricted dashboard |
| /admin/help | HelpAdminPage | Article editor controls |
| /admin/assistant | AssistantAdminPage | Operator controls |
| /intelligence | SvIntelligencePage | Wide analytics tables |
| /analytics | AdminDashboard | Dashboard alias |
| / | JourneyPage | Guest landing menu or Journey stage navigation hidden on mobile |
| /workspace-entry | WorkspaceEntry | Workspace choice context |
| /workspace | PersonalWorkspacePage | Active count and last destination unclear |
| /projects/new | NewPersonalProjectPage | Description limit hidden |
| /projects/:projectId | ProjectFrame | Frame and project home share path |
| /projects/:projectId/journey | JourneyPage | Mobile stage access and buried dependencies |
| /projects/:projectId/design | DesignStudioHomePage | Kit and starter discoverability |
| /projects/:projectId/design/:id | DesignEditorPage | Tablet preview cramped and external revision rules hidden |
| /projects/:projectId/design/:id/review | DesignReviewPage | Version comparison table overflow |
| /projects/:projectId/design/cad/:id | CadDocumentPage | Experimental canvas boundaries |
| /projects/:projectId/design/sketches | StudioHomePage | Sketch tool focus |
| /projects/:projectId/orbit | AssistantPage | Short transcript and code overflow |
| /dashboard | DashboardPage | Layout actions compete with onboarding |
| /products | ProductsPage | Grid wrapping |
| /projects | ProjectsPage | Team ownership visibility |
| /projects/manage | ManageProjectsPage | Team project search and edit dialog |
| /designs | DesignStudioHomePage | Category guidance |
| /designs/sketches | StudioHomePage | Sketch controls |
| /designs/diagrams | DesignStudioPage | Diagram documentation limits |
| /designs/:id/review | DesignReviewPage | Revision table width |
| /designs/:id | DesignEditorPage | Selection and zoom visibility |
| /designs/cad | CadDocumentsPage | Model list states |
| /designs/cad/:id | CadDocumentPage | CAD canvas sizing |
| /assistant | AssistantPage | Transcript height and code overflow |
| /help | HelpCentrePage | Help search |
| /help/:slug | HelpCentrePage | Article navigation |
| /external-reviews | ExternalReviewsPage | Review status and expiry |
| /teamwork-graph | TeamworkGraphPage | Graph keyboard operation |
| /projects/:projectId | ProjectHomePage | Project frame overlap |
| /projects/:projectId/issues | ProjectIssuesPage | Assignment controls |
| /products/:id | ProductPage | Product summary navigation |
| /products/:id/:tab | ProductPage | Journey, overview, discover, improve, costs, tasks, materials and CAD tab overflow |
| /materials | MaterialsPage | Table scrolling |
| /suppliers | SuppliersPage | Supplier modal focus |
| /achievements | AchievementsPage | Progress labels |
| /settings | SettingsPage | Failed member fetch resembles empty list |
| /settings/notifications | NotificationSettings | Failed load leaves spinner |
| /workspace-setup | WorkspaceSetupPage | Profile form wrapping |
| /onboarding | OnboardingPage | First action clarity |
| * | Navigate | Fallback redirect |

Project settings are card disclosures. Check notification switches and shell menus alongside settings. Shared icon targets are small, dialog focus may select disabled inputs and dark outlines need contrast. Journey has separate records, dependencies and review disclosures. Check without assuming a stage count.

Physical and mechanical need clear part and unit context. Electronics needs explicit simulation limits. Software, digital and marketplace need screen and selection feedback. Service and research rely on diagram records. Hybrid and Other retain multiple editor choices. Inspect all three levels, saved versions and external attachment boundaries.

## Follow-up by workflow

| Area | Baseline and effect | Intervention and evidence |
|---|---|---|
| Public access | Marketing anchors disappeared below desktop. Reset password lacked the reveal control used at login. | Mobile anchor strip, larger password targets and reset reveal. Login toggled with Space. Expired links checked. The gated holding page remains separate. |
| Workspace | Progress existed but Continue did not identify where it would take the user. | Active count, explicit Journey, Design Studio or Orbit destination, last access, retry and existing archived section. Verified cross-session resume and restore. |
| New product | Prompt left classification implicit and hid the limit. | Guidance on audience, problem and classification plus a live character count. Interrupted creation retry tested. |
| Dashboard and product | Layout reset competed with primary tasks. Horizontal product tabs hid sections. | Secondary layout actions inside a disclosure. Native mobile selector reuses the same tab navigation. Eight product sections scanned including Journey. |
| Team | Failed member query resembled an empty team. Long email addresses were truncated. | Retry, wrapping, invite role reminder and clearer settings contrast. Workspace permissions and invitation regression passed. |
| Journey | Jump navigation was desktop only. Feedback blended into step instructions. | Mobile and tablet selector built from returned stages, heading focus, current status and highlighted review notes. Existing evidence, blockers, dependencies and history remain available. |
| Studio home | Creation buttons and vendor boundary were difficult to distinguish. | Grouped format actions and explicit manual revision guidance. Tested category-dependent visibility at 120 combinations. |
| Model | Preview lost context while editing. Long part clipped on a narrow canvas. | Responsive stacking, sticky wide preview, unit and part readout, camera fit, keyboard and touch zoom. Rechecked a 140 × 25 × 12 mm part at 390 px. Engineering data and exports unchanged. |
| Screens and diagrams | Unclear selected control, scale and coordinate system. Diagram records lacked field preview. | Selection state, Space activation, dimensions, position, zoom percent, record hints and electronics boundary. Tested persistent typography, style and links. |
| External review | Requirements appeared late and raw action codes were hard to interpret. | Up-front lengths, local version history recovery, human status labels, current version guidance and scrollable comparison. Tested upload, download, comment and submission. |
| Orbit | Short mobile thread, forced scroll on streaming updates and weak distinction between project and title. | More reading room, explicit project label, return to latest messages, keyboard-scrollable code and tables. Controlled conversations and isolation tested. Live streaming quality remains open. |
| Shared controls | Loading, icon size and initial modal focus varied. Several muted labels lacked contrast. | Busy semantics, larger targets, focus skips disabled fields, dark outlines, typography and color fixes. Keyboard dialog test and sampled automated accessibility checks recorded separately. |

## Browser coverage boundaries

The initial Chromium sweep used 340 × 740, 390 × 844, 768 × 1024, 1280 × 800 and 1440 × 900. It resized a loaded page and checked document width. This detects layout overflow but cannot establish usability by itself. The interaction suites and follow-up tests in PHASE8B_ACCEPTANCE.md provide separate evidence.

- Guest sweep covered landing, login, signup, register, invalid join, reset with and without an invalid token, forgot password, invalid verification, terms, privacy, request access, both pricing patterns, review without a valid invite, founders unavailable, contact and demo redirects. Demo reached a sample Journey.
- Personal sweep covered empty workspace, populated workspace, new project, Journey, design home, Orbit and notifications. Editor sweep covered a mechanical model, software welcome form and research external record.
- Team sweep covered manage projects, dashboard, projects, products, project landing redirect, issues, materials, suppliers, account and both settings query sections, setup, onboarding, achievements, graph, external reviews, help index and article, designs, diagrams, sketches, CAD unavailable, assistant, workspace entry, unknown route and all product tabs. No page-level horizontal overflow recorded in those sampled states.
- Admin, admin help, admin assistant, analytics and intelligence redirected for the ordinary team account. This checks the redirect only. Review links, experimental CAD, design editor subroutes and the product designer have separate fixture coverage. Authenticated administrator layouts, the experimental founder UI and all possible permission or error combinations were not verified. The pre-launch gate was tested with a second isolated process.
