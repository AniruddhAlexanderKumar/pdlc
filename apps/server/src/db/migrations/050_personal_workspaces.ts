import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    ALTER TABLE projects
      ADD COLUMN original_idea text,
      ADD COLUMN initialization_key uuid,
      ADD COLUMN journey_source text CHECK (journey_source IN ('ai','template')),
      ADD COLUMN archived_at timestamptz,
      ADD CONSTRAINT projects_workspace_identity UNIQUE (workspace_id,id),
      ADD CONSTRAINT projects_initialization_request UNIQUE (workspace_id,created_by,initialization_key);
    ALTER TABLE products ADD COLUMN project_id uuid UNIQUE,
      ADD CONSTRAINT products_project_workspace_fk FOREIGN KEY (workspace_id,project_id)
        REFERENCES projects(workspace_id,id);
    CREATE TABLE personal_project_resume (
      workspace_id uuid NOT NULL,
      project_id uuid NOT NULL,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      destination text NOT NULL CHECK (destination IN ('journey','design','orbit')),
      step_id uuid REFERENCES journey_activities(id) ON DELETE SET NULL,
      accessed_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id,project_id),
      FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ON DELETE CASCADE
    );
  `.execute(db);
}
