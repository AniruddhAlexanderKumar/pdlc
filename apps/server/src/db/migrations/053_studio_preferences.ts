import {sql,type Kysely} from 'kysely';
export async function up(db:Kysely<unknown>){
  await sql`CREATE TABLE studio_preferences (
    project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
    user_id uuid REFERENCES users(id) ON DELETE CASCADE,
    level text NOT NULL CHECK(level IN ('beginner','intermediate','advanced')),
    PRIMARY KEY(project_id,user_id)
  )`.execute(db);
}
