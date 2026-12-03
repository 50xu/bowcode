import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { closeConnection, getConnection } from '@/modules/database/connection.js';
import { initializeDatabase } from '@/modules/database/init-db.js';
import { runMigrations } from '@/modules/database/migrations.js';
import { projectsDb } from '@/modules/database/repositories/projects.db.js';

async function withIsolatedDatabase(runTest: () => void | Promise<void>): Promise<void> {
  const previousDatabasePath = process.env.DATABASE_PATH;
  const tempDirectory = await mkdtemp(path.join(tmpdir(), 'projects-db-'));
  const databasePath = path.join(tempDirectory, 'auth.db');

  closeConnection();
  process.env.DATABASE_PATH = databasePath;
  await writeFile(databasePath, '');
  await initializeDatabase();

  try {
    await runTest();
  } finally {
    closeConnection();
    if (previousDatabasePath === undefined) {
      delete process.env.DATABASE_PATH;
    } else {
      process.env.DATABASE_PATH = previousDatabasePath;
    }
    await rm(tempDirectory, { recursive: true, force: true });
  }
}

test('projectsDb.createProjectPath returns created for fresh paths', async () => {
  await withIsolatedDatabase(() => {
    const created = projectsDb.createProjectPath('/workspace/new-project');

    assert.equal(created.outcome, 'created');
    assert.ok(created.project);
    assert.equal(created.project?.project_path, '/workspace/new-project');
    assert.equal(created.project?.isArchived, 0);
    assert.equal(created.project?.isUserAdded, 0);
  });
});

test('projectsDb.createProjectPath returns reactivated_archived for archived duplicates', async () => {
  await withIsolatedDatabase(() => {
    const initial = projectsDb.createProjectPath('/workspace/archived-project', 'Archived Project');
    assert.equal(initial.outcome, 'created');
    assert.ok(initial.project);

    projectsDb.updateProjectIsArchived('/workspace/archived-project', true);

    const reused = projectsDb.createProjectPath('/workspace/archived-project', 'Renamed Project');
    assert.equal(reused.outcome, 'reactivated_archived');
    assert.ok(reused.project);
    assert.equal(reused.project?.project_id, initial.project?.project_id);
    assert.equal(reused.project?.isArchived, 0);
  });
});

test('projectsDb.createProjectPath returns active_conflict for active duplicates', async () => {
  await withIsolatedDatabase(() => {
    const initial = projectsDb.createProjectPath('/workspace/active-project');
    assert.equal(initial.outcome, 'created');
    assert.ok(initial.project);

    const conflict = projectsDb.createProjectPath('/workspace/active-project');
    assert.equal(conflict.outcome, 'active_conflict');
    assert.ok(conflict.project);
    assert.equal(conflict.project?.project_id, initial.project?.project_id);
    assert.equal(conflict.project?.isArchived, 0);
  });
});

test('explicit additions promote discovered projects and then conflict', async () => {
  await withIsolatedDatabase(() => {
    const added = projectsDb.createProjectPath('/workspace/explicit', null, { userAdded: true });
    assert.equal(added.project?.isUserAdded, 1);
    assert.equal(added.outcome, 'created');
    const discovered = projectsDb.createProjectPath('/workspace/discovered');
    const promoted = projectsDb.createProjectPath('/workspace/discovered', null, { userAdded: true });
    assert.equal(promoted.outcome, 'promoted_discovered');
    assert.equal(promoted.project?.project_id, discovered.project?.project_id);
    assert.equal(promoted.project?.isUserAdded, 1);
    assert.equal(projectsDb.createProjectPath('/workspace/discovered', null, { userAdded: true }).outcome, 'active_conflict');
    projectsDb.updateProjectIsArchived('/workspace/discovered', true);
    assert.equal(projectsDb.createProjectPath('/workspace/discovered').project?.isUserAdded, 1);
    projectsDb.updateCustomProjectName('/workspace/discovered', 'Renamed');
    assert.equal(projectsDb.getProjectPath('/workspace/discovered')?.isUserAdded, 1);
    projectsDb.updateProjectIsArchived('/workspace/explicit', true);
    assert.equal(projectsDb.createProjectPath('/workspace/explicit', null, { userAdded: true }).outcome, 'reactivated_archived');
  });
});

test('migration backfills only existing user projects once, before discovering missing paths', async () => {
  await withIsolatedDatabase(() => {
    const db = getConnection();
    db.exec('ALTER TABLE projects DROP COLUMN isUserAdded');
    for (const name of ['starred', 'empty', 'app', 'unmapped', 'auto']) {
      db.prepare('INSERT INTO projects (project_id, project_path, isStarred) VALUES (?, ?, ?)')
        .run(name, '/' + name, name === 'starred' ? 1 : 0);
      if (name !== 'empty') {
        db.prepare('INSERT INTO sessions (session_id, provider, project_path, provider_session_id) VALUES (?, ?, ?, ?)')
          .run(name, 'codex', '/' + name, name === 'unmapped' ? null : name === 'app' ? 'native' : name);
      }
    }
    db.exec('PRAGMA foreign_keys = OFF');
    db.prepare('INSERT INTO sessions (session_id, provider, project_path, provider_session_id) VALUES (?, ?, ?, ?)')
      .run('missing', 'codex', '/missing', null);
    db.exec('PRAGMA foreign_keys = ON');
    runMigrations(db);
    for (const name of ['starred', 'empty', 'app', 'unmapped']) {
      assert.equal(projectsDb.getProjectPath('/' + name)?.isUserAdded, 1, name);
    }
    assert.equal(projectsDb.getProjectPath('/auto')?.isUserAdded, 0);
    assert.equal(projectsDb.getProjectPath('/missing')?.isUserAdded, 0);
    projectsDb.createProjectPath('/later-empty');
    runMigrations(db);
    assert.equal(projectsDb.getProjectPath('/later-empty')?.isUserAdded, 0);
    assert.equal(projectsDb.getProjectPath('/missing')?.isUserAdded, 0);
  });
});

test('project primary-key rebuild preserves user-added flags', async () => {
  await withIsolatedDatabase(() => {
    const db = getConnection();
    db.exec(`DROP TABLE IF EXISTS project_linear_links;
      DROP TABLE projects;
      CREATE TABLE projects (project_id TEXT, project_path TEXT UNIQUE, isUserAdded BOOLEAN DEFAULT 0);
      INSERT INTO projects VALUES ('kept', '/kept', 1), ('hidden', '/hidden', 0);`);
    runMigrations(db);
    assert.equal(projectsDb.getProjectPath('/kept')?.isUserAdded, 1);
    assert.equal(projectsDb.getProjectPath('/hidden')?.isUserAdded, 0);
  });
});
