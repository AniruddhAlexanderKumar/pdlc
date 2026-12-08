import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    CREATE TABLE studio_concepts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      author_id uuid REFERENCES users(id) ON DELETE SET NULL,
      title text NOT NULL,
      notes text NOT NULL,
      image text,
      color text NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
      lane text NOT NULL CHECK (lane IN ('ideas','review','selected')),
      design_id uuid,
      revision integer,
      CHECK ((design_id IS NULL) = (revision IS NULL)),
      FOREIGN KEY (design_id, revision) REFERENCES design_revisions(document_id, revision) ON DELETE CASCADE,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ON studio_concepts (project_id, updated_at DESC, id);
    CREATE TABLE studio_revision_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      design_id uuid NOT NULL,
      revision integer NOT NULL,
      FOREIGN KEY (design_id, revision) REFERENCES design_revisions(document_id, revision) ON DELETE CASCADE,
      author_id uuid REFERENCES users(id) ON DELETE SET NULL,
      body text NOT NULL,
      x numeric(8,6),
      y numeric(8,6),
      CHECK ((x IS NULL AND y IS NULL) OR (x IS NOT NULL AND y IS NOT NULL AND x BETWEEN 0 AND 1 AND y BETWEEN 0 AND 1)),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ON studio_revision_notes (design_id, revision, created_at, id);
  `.execute(db);
}
