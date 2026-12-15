// Simulate a pre-containment record only in the isolated integration database.
import assert from 'node:assert/strict';
import pg from 'pg';

export async function historicalFile(projectId, activityId, filename, contents) {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /_test$/);
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    const result = await client.query(`
      WITH record AS (
        INSERT INTO journey_records (project_id, activity_id, kind, label)
        SELECT project_id, id, 'file', $3 FROM journey_activities WHERE project_id=$1 AND id=$2
        RETURNING id
      )
      INSERT INTO journey_file_versions (record_id, filename, bytes)
      SELECT id, $3, $4 FROM record RETURNING id`, [projectId, activityId, filename, Buffer.from(contents)]);
    assert.equal(result.rowCount, 1);
    return result.rows[0].id;
  } finally {
    await client.end();
  }
}
