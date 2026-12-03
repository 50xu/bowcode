import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  closeConnection,
  getConnection,
  initializeDatabase,
  projectLinearLinksDb,
  projectsDb,
} from '@/modules/database/index.js';

test('stores one link per Bowcode project and cascades deletion', async () => {
  const previous = process.env.DATABASE_PATH;
  const directory = await mkdtemp(path.join(tmpdir(), 'linear-links-'));
  try {
    closeConnection();
    process.env.DATABASE_PATH = path.join(directory, 'auth.db');
    await writeFile(process.env.DATABASE_PATH, '');
    await initializeDatabase();
    const project = projectsDb.createProjectPath(
      path.join(directory, 'project'),
    ).project!;
    const input = {
      projectId: project.project_id,
      teamId: 'team',
      teamKey: 'ENG',
      teamName: 'Engineering',
      linearProjectId: null,
      linearProjectName: null,
    };
    assert.equal(projectLinearLinksDb.upsert(input).teamKey, 'ENG');
    assert.equal(
      projectLinearLinksDb.upsert({ ...input, teamKey: 'NEW' }).teamKey,
      'NEW',
    );
    assert.equal(
      (
        getConnection()
          .prepare('SELECT count(*) AS count FROM project_linear_links')
          .get() as { count: number }
      ).count,
      1,
    );
    getConnection()
      .prepare('DELETE FROM projects WHERE project_id = ?')
      .run(project.project_id);
    assert.equal(projectLinearLinksDb.get(project.project_id), null);
  } finally {
    closeConnection();
    if (previous === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
