import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely';
import type { IssuePriority, IssueStatus, IssueType, Role, StageId, TaskStatus } from '@sv/shared';

/** Kysely table types. Keep in sync with the SQL in ./migrations. */

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type CreatedAt = ColumnType<Date, Date | string | undefined, never>;
/** numeric columns are parsed to JS numbers in db/index.ts */
type Numeric = ColumnType<number, number | string, number | string>;
/** numeric column with a database default */
type NumericDefault = ColumnType<number, number | string | undefined, number | string>;

export interface UsersTable {
  id: Generated<string>;
  email: string;
  name: string;
  password_hash: string;
  is_admin: Generated<boolean>;
  is_disabled: Generated<boolean>;
  failed_logins: Generated<number>;
  locked_until: Date | null;
  last_login_at: Date | null;
  /** When the account confirmed control of its email address; NULL if never requested. */
  email_verified_at: Date | null;
  verification_pending: Generated<boolean>;
  /** When a self-registered account accepted the Terms of Service and Privacy Policy. */
  terms_accepted_at: Date | null;
  /** When the user confirmed the recovery pack was saved (never implies email verification). */
  recovery_pack_ack_at: Date | null;
  /** DashboardSettings from @sv/shared; write with JSON.stringify. */
  dashboard_layout: ColumnType<unknown, string | null | undefined, string | null>;
  /** Per-account workspace shell preferences. */
  app_layout: ColumnType<unknown, string | null | undefined, string | null>;
  created_at: CreatedAt;
}

export type FounderRole = 'owner' | 'admin' | 'operations';
export type FounderStatus = 'pending' | 'active' | 'suspended' | 'disabled';

export interface FounderAccountsTable {
  id: Generated<string>;
  name: string;
  email: string;
  password_hash: string;
  role: FounderRole;
  status: Generated<FounderStatus>;
  password_rotation_required: Generated<boolean>;
  mfa_enrolled_at: Date | null;
  totp_ciphertext: ColumnType<string | null, string | null | undefined, string | null>;
  totp_last_step: ColumnType<number | null, number | null | undefined, number | null>;
  created_at: CreatedAt;
  last_login_at: Date | null;
  last_failed_login_at: Date | null;
  password_changed_at: Date | null;
  failed_logins: Generated<number>;
  locked_until: Date | null;
  session_version: Generated<number>;
}

export interface FounderAuthFlowsTable {
  token_hash: string;
  founder_id: string;
  session_version: number;
  stage: 'enroll' | 'verify' | 'rotate';
  expires_at: Date;
  created_at: CreatedAt;
}
export interface FounderSessionsTable {
  token_hash: string;
  founder_id: string;
  session_version: number;
  created_at: CreatedAt;
  idle_expires_at: Date;
  absolute_expires_at: Date;
  last_seen_at: Timestamp;
}
export interface FounderRecoveryCodesTable {
  founder_id: string;
  code_hash: string;
  used_at: Date | null;
}
export interface FounderPasswordRecoveriesTable {
  token_hash: string;
  founder_id: string;
  expires_at: Date;
  used_at: Date | null;
  created_at: CreatedAt;
}

export interface FounderRateLimitsTable {
  bucket_key: string;
  window_started_at: Date;
  attempts: number;
  blocked_until: Date | null;
  updated_at: Date;
}

export interface FounderBootstrapStateTable {
  singleton: Generated<boolean>;
  consumed_at: Date | null;
  founder_id: string | null;
}

export type FounderSecurityEvent = 'bootstrap' | 'bootstrap_rate_limited' | 'login_password' | 'mfa_enrollment_started' | 'mfa_enrolled' | 'mfa_verification' | 'session_created' | 'session_revoked' | 'logout' | 'password_changed' | 'password_recovery_requested' | 'password_recovery_issued' | 'password_recovery_denied' | 'password_recovery_completed' | 'mfa_reset' | 'role_changed' | 'account_suspended' | 'account_disabled' | 'customer_created' | 'customer_suspended' | 'customer_reactivated';

export interface FounderSecurityAuditTable {
  id: Generated<string>;
  event_type: FounderSecurityEvent;
  actor_id: string | null;
  actor_role: FounderRole | 'system';
  target_id: string | null;
  outcome: 'success' | 'denied' | 'failure';
  request_id: string;
  created_at: CreatedAt;
}

export interface WorkspacesTable {
  mode: Generated<'solo' | 'team'>;
  allow_unrestricted_reviews: Generated<boolean>;
  id: Generated<string>;
  name: string;
  currency: Generated<string>;
  /** Onboarding answers from @sv/shared; write with JSON.stringify. NULL for existing workspaces. */
  onboarding: ColumnType<unknown, string | null | undefined, string | null>;
  created_at: CreatedAt;
}

export interface EmailVerificationsTable {
  id: Generated<string>;
  user_id: string;
  token_hash: string;
  created_at: CreatedAt;
  expires_at: Date;
  used_at: Date | null;
}

export interface WorkspaceProfilesTable {
  workspace_id: string;
  schema_version: Generated<number>;
  revision: Generated<number>;
  profile: ColumnType<unknown, string, string>;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface PersonalProjectResumeTable {
  workspace_id: string;
  project_id: string;
  user_id: string;
  destination: 'journey' | 'design' | 'orbit';
  step_id: string | null;
  accessed_at: CreatedAt;
}

export interface ProjectsTable {
  original_idea: Generated<string | null>;
  initialization_key: Generated<string | null>;
  journey_source: Generated<'ai' | 'template' | null>;
  archived_at: Generated<Date | null>;
  id: Generated<string>;
  workspace_id: string;
  project_key: string;
  name: string;
  description: Generated<string>;
  next_issue_number: Generated<number>;
  workspace_root: Generated<string | null>;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface IssuesTable {
  id: Generated<string>;
  project_id: string;
  issue_number: number;
  type: IssueType;
  status: Generated<IssueStatus>;
  priority: Generated<IssuePriority>;
  summary: string;
  description: Generated<string>;
  labels: Generated<string[]>;
  reporter_id: string | null;
  assignee_id: string | null;
  /** Journey stage this task belongs to; NULL for tasks outside a journey. */
  stage_id: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface ProjectJourneysTable {
  id: Generated<string>;
  project_id: string;
  name: Generated<string>;
  template: Generated<'hardware' | 'software' | 'research' | 'general'>;
  adaptive_profile: ColumnType<unknown, string | null | undefined, string | null>;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface JourneyOnboardingProposalsTable {
  id: Generated<string>;
  workspace_id: string;
  user_id: string;
  proposal: ColumnType<unknown, string, never>;
  created_at: CreatedAt;
  expires_at: Timestamp;
}

export interface JourneyStagesTable {
  id: Generated<string>;
  journey_id: string;
  project_id: string;
  name: string;
  description: Generated<string>;
  position: number;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface JourneyActivitiesTable {
  id: Generated<string>;
  stage_id: string;
  project_id: string;
  kind: 'requirement' | 'milestone' | 'deliverable' | 'document' | 'approval' | 'decision' | 'risk';
  adaptive_key: Generated<string | null>;
  completion_policy: ColumnType<unknown, string | null | undefined, string | null>;
  title: string;
  description: Generated<string>;
  status: Generated<'not_started' | 'in_progress' | 'blocked' | 'in_review' | 'completed'>;
  priority: Generated<IssuePriority>;
  assignee_id: string | null;
  due_at: Timestamp | null;
  position: Generated<number>;
  blocked_reason: Generated<string>;
  review_state: Generated<'none' | 'pending' | 'approved' | 'changes_requested'>;
  reviewed_by: string | null;
  reviewed_at: Timestamp | null;
  review_note: Generated<string>;
  completed_at: Timestamp | null;
  skipped_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  skip_reason: Generated<string | null>;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface JourneyDependenciesTable {
  id: Generated<string>;
  project_id: string;
  activity_id: string;
  depends_on_id: string;
  is_required: Generated<boolean>;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface MembershipsTable {
  workspace_id: string;
  user_id: string;
  role: Role;
  created_at: CreatedAt;
}

export interface DemoGuestsTable {
  user_id: string;
  workspace_id: string;
  expires_at: Date;
}

export interface SessionsTable {
  id: string; // sha256(token)
  user_id: string;
  workspace_id: string;
  created_at: CreatedAt;
  last_seen_at: Timestamp;
  expires_at: Timestamp;
  user_agent: string | null;
  ip: string | null;
}

export interface InvitesTable {
  id: Generated<string>;
  workspace_id: string;
  token_hash: string;
  role: Role;
  created_by: string;
  created_at: CreatedAt;
  expires_at: Timestamp;
  used_at: Date | null;
  used_by: string | null;
}

export interface PasswordResetsTable {
  id: Generated<string>;
  user_id: string;
  token_hash: string;
  created_by: string | null;
  created_at: CreatedAt;
  expires_at: Timestamp;
  used_at: Date | null;
}

export interface SuppliersTable {
  id: Generated<string>;
  workspace_id: string;
  name: string;
  website: Generated<string>;
  contact: Generated<string>;
  notes: Generated<string>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface MaterialsTable {
  id: Generated<string>;
  workspace_id: string;
  name: string;
  category: string;
  unit: string;
  unit_price: Numeric;
  description: Generated<string>;
  source_url: Generated<string>;
  notes: Generated<string>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface MaterialQuotesTable {
  material_id: string;
  supplier_id: string;
  quoted_price: Numeric;
  moq: number | null;
}

export interface ProductsTable {
  project_id: Generated<string | null>;
  id: Generated<string>;
  workspace_id: string;
  name: string;
  category: string;
  stage: StageId;
  /** Lifecycle position at the moment gating was introduced (033), for grandfathering. */
  legacy_stage: StageId | null;
  image_url: Generated<string>;
  description: Generated<string>;
  notes: Generated<string>;
  target_price: Numeric | null;
  labour: NumericDefault;
  packaging: NumericDefault;
  overhead: NumericDefault;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface ProductMaterialsTable {
  product_id: string;
  material_id: string;
  quantity: Numeric;
  position: Generated<number>;
}

export interface TasksTable {
  id: Generated<string>;
  product_id: string;
  title: string;
  description: Generated<string>;
  status: TaskStatus;
  due_date: string | null;
  position: number;
  completed_at: Date | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface AnswersTable {
  product_id: string;
  question_key: string;
  value: ColumnType<unknown, string, string>;
  answered_by: string | null;
  answered_at: Timestamp;
}

export interface StageHistoryTable {
  id: Generated<string>;
  product_id: string;
  from_stage: string | null;
  to_stage: string;
  user_id: string | null;
  created_at: CreatedAt;
}

export interface XpEventsTable {
  id: Generated<string>;
  workspace_id: string;
  user_id: string;
  product_id: string | null;
  kind: string;
  ref: string;
  points: number;
  label: string;
  created_at: CreatedAt;
}

export interface AnalyticsEventsTable {
  id: Generated<string>;
  event_type: string;
  event_name: string;
  user_id: string | null;
  workspace_id: string | null;
  session_id: string | null;
  anonymous_id: string | null;
  page_path: string | null;
  page_title: string | null;
  referrer: string | null;
  user_agent: string | null;
  ip: string | null;
  metadata: ColumnType<Record<string, unknown> | null, string | Record<string, unknown> | null, string | Record<string, unknown> | null>;
  created_at: CreatedAt;
}

export interface AccessRequestsTable {
  id: Generated<string>;
  name: string;
  email: string;
  organization: string;
  role: string;
  industry: string;
  team_size: string | null;
  country: string | null;
  pricing_snapshot: ColumnType<import('@sv/shared').PricingQuote | null, string | null | undefined, string | null>;
  proposed_pricing_snapshot: ColumnType<import('@sv/shared').PricingQuote | null, string | null | undefined, string | null>;
  education_details: ColumnType<import('@sv/shared').EducationRequestDetails | null, string | null | undefined, string | null>;
  education_pricing_snapshot: ColumnType<import('@sv/shared').EducationPricingQuote | null, string | null | undefined, string | null>;
  proposed_education_pricing_snapshot: ColumnType<import('@sv/shared').EducationPricingQuote | null, string | null | undefined, string | null>;
  product_stage: string | null;
  current_tools: Generated<string>;
  goals: string;
  status: Generated<'pending' | 'reviewing' | 'needs_info' | 'approved' | 'declined'>;
  review_note: Generated<string>;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface IssueRelationshipsTable {
  id: Generated<string>; workspace_id: string; source_issue_id: string; target_issue_id: string;
  relationship_type: 'depends_on' | 'relates_to'; description: Generated<string>;
  created_by: string | null; created_at: CreatedAt;
}
export interface IssueRelationshipEventsTable {
  id: Generated<string>; workspace_id: string; relationship_id: string; source_issue_id: string;
  target_issue_id: string; relationship_type: string; description: string;
  action: 'created' | 'updated' | 'deleted'; actor_id: string | null; created_at: CreatedAt;
}

export interface HelpArticlesTable {id:Generated<string>;slug:string;title:string;summary:string;body:string;category:string;keywords:Generated<string[]>;audience:'everyone'|'workspace_admin';status:'draft'|'published'|'archived';created_at:CreatedAt;updated_at:Timestamp}
export interface HelpArticleRevisionsTable {id:Generated<string>;article_id:string;actor_id:string|null;snapshot:ColumnType<unknown,string,never>;created_at:CreatedAt}
export interface HelpProgressTable {user_id:string;workspace_id:string;guide_key:string;step:Generated<number>;completed:Generated<boolean>;updated_at:Timestamp}
export interface SupportTicketsTable {id:Generated<string>;workspace_id:string;user_id:string;project_id:string|null;category:string;feature:string;description:string;status:Generated<'open'|'in_progress'|'closed'>;created_at:CreatedAt;updated_at:Timestamp}

export interface AccessRequestEventsTable { id: Generated<string>; request_id: string; actor_id: string | null; old_status: string; new_status: string; proposal_snapshot: ColumnType<import('@sv/shared').PricingQuote | null, string | null, never>; created_at: CreatedAt }

export interface ExternalReviewsTable {
  id: Generated<string>; workspace_id: string; project_id: string; created_by: string | null; token_hash: string;
  title: string; instructions: Generated<string>; expires_at: Date | null; revoked_at: Date | null; reviewer_email: string | null;
  show_links: Generated<boolean>; access_count: Generated<number>; last_accessed_at: Date | null; created_at: CreatedAt; updated_at: Timestamp;
}
export interface ExternalReviewIssuesTable { review_id: string; issue_id: string }
export interface ExternalReviewEventsTable { id: Generated<string>; review_id: string; event_type: string; created_at: CreatedAt }
export interface ExternalReviewChallengesTable { review_id: string; code_hash: string; expires_at: Date; sent_at: Date; attempts: Generated<number> }
export interface ExternalReviewSessionsTable { id: string; review_id: string; expires_at: Date }

export interface VoiceImportReceiptsTable { workspace_id: string; user_id: string; request_id: string; payload_hash: string; product_id: string | null; project_id: string | null; created_at: CreatedAt }
export interface VoiceImportWorkItemsTable { task_id: string; issue_id: string; workspace_id: string; created_at: CreatedAt }

export interface ProductCadModelsTable {
  id: Generated<string>;
  workspace_id: string;
  product_id: string;
  owner_id: string | null;
  filename: string;
  format: Generated<'stl' | 'obj' | 'step'>;
  file_size: number;
  head_revision: Generated<number>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface ProductCadRevisionsTable {
  model_id: string;
  revision: number;
  stl_data: Buffer;
  byte_size: number;
  author_id: string | null;
  summary: Generated<string>;
  created_at: CreatedAt;
}

export interface ActivityRecordsTable {
  product_id: string;
  activity_key: string;
  status: 'not_started' | 'in_progress' | 'needs_review' | 'completed' | 'blocked';
  assignee_id: string | null;
  review_state: 'none' | 'pending' | 'approved' | 'changes_requested';
  review_requested_at: Date | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  review_note: string;
  started_at: Date | null;
  completed_at: Date | null;
  completed_by: string | null;
  updated_at: Date;
}

export interface ActivityCommentsTable {
  id: Generated<string>;
  product_id: string;
  activity_key: string;
  user_id: string | null;
  body: string;
  created_at: CreatedAt;
}

export interface ActivityDependenciesTable {
  id: Generated<string>;
  product_id: string;
  activity_key: string;
  depends_on_key: string;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface NotificationsTable {
  id: Generated<string>;
  workspace_id: string;
  user_id: string;
  kind: string;
  product_id: string | null;
  activity_key: string | null;
  title: string;
  body: string;
  created_at: CreatedAt;
  read_at: Date | null;
}

export interface NotificationPreferencesTable {
  user_id: string;
  assignments: boolean;
  reviews: boolean;
  blockers: boolean;
  stages: boolean;
  updated_at: Date;
}

// ── Gamified journey (migration 036) ─────────────────────────────────────

export interface LessonProgressTable {
  product_id: string;
  user_id: string;
  lesson_id: string;
  status: Generated<'in_progress' | 'completed' | 'needs_review' | 'legacy'>;
  evidence: Generated<string>;
  xp_awarded: Generated<number>;
  completed_at: Generated<Timestamp>;
  updated_at: Timestamp;
}

export interface LessonChecklistItemsTable {
  product_id: string;
  user_id: string;
  lesson_id: string;
  item_id: string;
  checked_at: Timestamp;
}

export interface JourneyCheckpointsTable {
  product_id: string;
  user_id: string;
  checkpoint_id: string;
  status: Generated<'submitted' | 'passed' | 'failed'>;
  /** jsonb: the criterion results captured at submission time. */
  results: ColumnType<unknown, string | undefined, string>;
  evidence: Generated<string>;
  submitted_at: Generated<Timestamp>;
  updated_at: Timestamp;
}

export interface ResearchEntriesTable {
  id: Generated<string>;
  workspace_id: string;
  product_id: string;
  kind: string;
  title: string;
  detail: Generated<string>;
  source: Generated<string>;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface RequirementsTable {
  id: Generated<string>;
  workspace_id: string;
  product_id: string;
  kind: string;
  text: string;
  detail: Generated<string>;
  priority: Generated<'must' | 'should' | 'could'>;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface TestResultsTable {
  id: Generated<string>;
  workspace_id: string;
  product_id: string;
  requirement_id: string | null;
  name: string;
  result: string;
  outcome: Generated<'pass' | 'fail' | 'partial'>;
  tested_at: Generated<Timestamp>;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface DecisionsTable {
  id: Generated<string>;
  workspace_id: string;
  product_id: string;
  kind: string;
  decision: string;
  rationale: Generated<string>;
  alternatives: Generated<string>;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface RecoveryCodesTable {
  id: Generated<string>;
  user_id: string;
  /** SHA-256 of the normalized code; plaintext is never stored. */
  code_hash: string;
  created_at: CreatedAt;
  used_at: Date | null;
  invalidated_at: Date | null;
}

export interface DeletionRequestsTable {
  user_id: string;
  state: Generated<'pending' | 'completed'>;
  requested_at: CreatedAt;
  completed_at: Date | null;
}

export interface FeedbackItemsTable {
  id: Generated<string>;
  workspace_id: string;
  product_id: string;
  kind: string;
  body: string;
  severity: Generated<'low' | 'normal' | 'high' | 'blocker'>;
  status: Generated<'open' | 'planned' | 'done' | 'wont_fix'>;
  created_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface Database {
  founder_accounts: FounderAccountsTable;
  founder_auth_flows: FounderAuthFlowsTable;
  founder_sessions: FounderSessionsTable;
  founder_recovery_codes: FounderRecoveryCodesTable;
  founder_password_recoveries: FounderPasswordRecoveriesTable;
  founder_rate_limits: FounderRateLimitsTable;
  founder_bootstrap_state: FounderBootstrapStateTable;
  founder_security_audit: FounderSecurityAuditTable;
  users: UsersTable;
  workspaces: WorkspacesTable;
  workspace_profiles: WorkspaceProfilesTable;
  voice_import_receipts: VoiceImportReceiptsTable;
  voice_import_work_items: VoiceImportWorkItemsTable;
  projects: ProjectsTable;
  personal_project_resume: PersonalProjectResumeTable;
  issues: IssuesTable;
  project_journeys: ProjectJourneysTable;
  journey_onboarding_proposals: JourneyOnboardingProposalsTable;
  journey_stages: JourneyStagesTable;
  journey_activities: JourneyActivitiesTable;
  journey_dependencies: JourneyDependenciesTable;
  issue_relationships: IssueRelationshipsTable;
  issue_relationship_events: IssueRelationshipEventsTable;
  memberships: MembershipsTable;
  sessions: SessionsTable;
  demo_guests: DemoGuestsTable;
  invites: InvitesTable;
  password_resets: PasswordResetsTable;
  email_verifications: EmailVerificationsTable;
  suppliers: SuppliersTable;
  materials: MaterialsTable;
  material_quotes: MaterialQuotesTable;
  products: ProductsTable;
  product_materials: ProductMaterialsTable;
  tasks: TasksTable;
  answers: AnswersTable;
  stage_history: StageHistoryTable;
  xp_events: XpEventsTable;
  analytics_events: AnalyticsEventsTable;
  access_requests: AccessRequestsTable;
  access_request_events: AccessRequestEventsTable;
  help_articles: HelpArticlesTable;
  help_article_revisions: HelpArticleRevisionsTable;
  help_progress: HelpProgressTable;
  support_tickets: SupportTicketsTable;
  external_reviews: ExternalReviewsTable;
  external_review_issues: ExternalReviewIssuesTable;
  external_review_events: ExternalReviewEventsTable;
  external_review_challenges: ExternalReviewChallengesTable;
  external_review_sessions: ExternalReviewSessionsTable;
  product_cad_models: ProductCadModelsTable;
  product_cad_revisions: ProductCadRevisionsTable;
  activity_records: ActivityRecordsTable;
  activity_comments: ActivityCommentsTable;
  activity_dependencies: ActivityDependenciesTable;
  notifications: NotificationsTable;
  notification_preferences: NotificationPreferencesTable;
  lesson_progress: LessonProgressTable;
  lesson_checklist_items: LessonChecklistItemsTable;
  journey_checkpoints: JourneyCheckpointsTable;
  research_entries: ResearchEntriesTable;
  requirements: RequirementsTable;
  test_results: TestResultsTable;
  decisions: DecisionsTable;
  feedback_items: FeedbackItemsTable;
  recovery_codes: RecoveryCodesTable;
  deletion_requests: DeletionRequestsTable;
}

export type UserRow = Selectable<UsersTable>;
export type ProductRow = Selectable<ProductsTable>;
export type NewProduct = Insertable<ProductsTable>;
export type ProductUpdate = Updateable<ProductsTable>;
