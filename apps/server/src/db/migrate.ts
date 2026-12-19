import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';
import { sql } from 'kysely';
import { db } from './index.js';
import * as m001 from './migrations/001_init.js';
import * as m002 from './migrations/002_analytics.js';
import * as m003 from './migrations/003_dashboard_layout.js';
import * as m004 from './migrations/004_access_requests.js';
import * as m005 from './migrations/005_system_admins.js';
import * as m006 from './migrations/006_projects_issues.js';
import * as m007 from './migrations/007_teamwork_graph.js';
import * as m008 from './migrations/008_graph_search_indexes.js';
import * as m009 from './migrations/009_app_layout.js';
import * as m010 from './migrations/010_language.js';
import * as m011 from './migrations/011_workspace_mode.js';
import * as m012 from './migrations/012_demo_guests.js';
import * as m013 from './migrations/013_access_request_optional_fields.js';
import * as m014 from './migrations/014_access_pricing.js';
import * as m015 from './migrations/015_external_reviews.js';
import * as m016 from './migrations/016_pricing_proposals.js';
import * as m017 from './migrations/017_education_requests.js';
import * as m018 from './migrations/018_help_centre.js';
import * as m019 from './migrations/019_help_guide_correction.js';
import * as m020 from './migrations/020_assistant.js';
import * as m021 from './migrations/021_assistant_status.js';
import * as m022 from './migrations/022_assistant_priority.js';
import * as m023 from './migrations/023_workspace_profiles.js';
import * as m024 from './migrations/024_voice_import_integrity.js';
import * as m025 from './migrations/025_design_studio.js';
import * as m026 from './migrations/026_native_sketch_documents.js';
import * as m027 from './migrations/027_founder_identity_foundation.js';
import * as m028 from './migrations/028_founder_auth_foundation.js';
import * as m029 from './migrations/029_founder_rate_limits.js';
import * as m030 from './migrations/030_founder_audit_validation.js';
import * as m031 from './migrations/031_founder_customer_audit.js';
import * as m032 from './migrations/032_product_cad_models.js';
import * as m033 from './migrations/033_stage_gating_grandfather.js';
import * as m034 from './migrations/034_activity_collaboration.js';
import * as m035 from './migrations/035_open_registration.js';
import * as m036 from './migrations/036_gamified_journey.js';
import * as m037 from './migrations/037_journey_first.js';
import * as m038 from './migrations/038_journey_records.js';
import * as m039 from './migrations/039_native_designs.js';
import * as m040 from './migrations/040_adaptive_journey.js';
import * as m041 from './migrations/041_journey_progression.js';
import * as m042 from './migrations/042_journey_adaptations.js';
import * as m043 from './migrations/043_practical_help_guides.js';
import * as m044 from './migrations/044_assistant_workspace_batches.js';
import * as m045 from './migrations/045_assistant_operator.js';
import * as m046 from './migrations/046_orbit_project_assistant.js';
import * as m047 from './migrations/047_sv_ads.js';
import * as m048 from './migrations/048_sv_intelligence.js';
import * as m049 from './migrations/049_studio_concepts.js';
import * as m050 from './migrations/050_personal_workspaces.js';
import * as m051 from './migrations/051_design_artifacts.js';
import * as m052 from './migrations/052_pending_verification.js';
import * as m053 from './migrations/053_studio_preferences.js';
import * as m054 from './migrations/054_functional_unblock.js';
import * as m055 from './migrations/055_intelligence_licensing.js';

/**
 * Migrations are imported statically so they are bundled into the production build.
 * To add one: create migrations/NNN_name.ts and register it here. Never edit a migration
 * that has already run in production.
 */
const migrations: Record<string, Migration> = {
  '001_init': m001,
  '002_analytics': m002,
  '003_dashboard_layout': m003,
  '004_access_requests': m004,
  '005_system_admins': m005,
  '006_projects_issues': m006,
  '007_teamwork_graph': m007,
  '008_graph_search_indexes': m008,
  '009_app_layout': m009,
  '010_language': m010,
  '011_workspace_mode': m011,
  '012_demo_guests': m012,
  '013_access_request_optional_fields': m013,
  '014_access_pricing': m014,
  '015_external_reviews': m015,
  '016_pricing_proposals': m016,
  '017_education_requests': m017,
  '018_help_centre': m018,
  '019_help_guide_correction': m019,
  '020_assistant': m020,
  '021_assistant_status': m021,
  '022_assistant_priority': m022,
  '023_workspace_profiles': m023,
  '024_voice_import_integrity': m024,
  '025_design_studio': m025,
  '026_native_sketch_documents': m026,
  '027_founder_identity_foundation': m027,
  '028_founder_auth_foundation': m028,
  '029_founder_rate_limits': m029,
  '030_founder_audit_validation': m030,
  '031_founder_customer_audit': m031,
  '032_product_cad_models': m032,
  '033_stage_gating_grandfather': m033,
  '034_activity_collaboration': m034,
  '035_open_registration': m035,
  '036_gamified_journey': m036,
  '037_journey_first': m037,
  '038_journey_records': m038,
  '039_native_designs': m039,
  '040_adaptive_journey': m040,
  '041_journey_progression': m041,
  '042_journey_adaptations': m042,
  '043_practical_help_guides': m043,
  '044_assistant_workspace_batches': m044,
  '045_assistant_operator': m045,
  '046_orbit_project_assistant': m046,
  '047_sv_ads': m047,
  '048_sv_intelligence': m048,
  '049_studio_concepts': m049,
  '050_personal_workspaces': m050,
  '051_design_artifacts': m051,
  '052_pending_verification': m052,
  '053_studio_preferences': m053,
  '054_functional_unblock': m054,
  '055_intelligence_licensing': m055
};

const provider: MigrationProvider = { getMigrations: async () => migrations };

export async function migrateToLatest(log: (msg: string) => void = console.log): Promise<void> {
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateToLatest();
  // PostgreSQL applies pending migrations as one transaction. Never report an
  // earlier step as committed when a later step has rolled the transaction back.
  if (error) {
    for (const r of results ?? []) if (r.status === 'Error') log(`migration ${r.migrationName} failed; pending batch rolled back`);
    throw error;
  }
  for (const r of results ?? []) if (r.status === 'Success') log(`migration ${r.migrationName} applied`);
}

/** Read-only startup check for an independently migrated deployment. Missing,
 * unknown or out-of-order migrations fail closed; this performs no DDL. */
export async function requireCurrentMigrations(): Promise<void> {
  const records = await sql<{ name: string }>`select name from public.kysely_migration order by name`.execute(db);
  const expected = Object.keys(migrations).sort();
  const actual = records.rows.map((row) => row.name);
  if (actual.length !== expected.length || expected.some((name, index) => actual[index] !== name)) {
    throw new Error('Database migration history does not match this application build');
  }
}
