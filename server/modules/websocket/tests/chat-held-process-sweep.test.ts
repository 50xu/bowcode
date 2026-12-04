import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { closeConnection, initializeDatabase, sessionsDb } from '@/modules/database/index.js';
import { handleChatConnection } from '@/modules/websocket/services/chat-websocket.service.js';
import { chatRunRegistry } from '@/modules/websocket/services/chat-run-registry.service.js';
import { connectedClients } from '@/modules/websocket/services/websocket-state.service.js';

const ID = 'held-sweep-app';
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

async function checkSweep(live: boolean) {
  const previous = process.env.DATABASE_PATH;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'chat-held-sweep-'));
  closeConnection();
  process.env.DATABASE_PATH = path.join(directory, 'auth.db');
  await initializeDatabase();
  const socket = new EventEmitter() as EventEmitter & { readyState: number; send: (data: string) => void };
  socket.readyState = 1;
  socket.send = () => {};
  const terminated: number[] = [];
  const owned = { pid: 1234, sessionId: 'held-native' };
  try {
    const now = new Date().toISOString();
    sessionsDb.createSession(ID, 'claude', directory, 'Held', now, now, null);
    sessionsDb.assignProviderSessionId(ID, 'held-native');
    handleChatConnection(socket as never, { user: { id: 1 } } as never, {
      runtime: {
        hasRuntime: () => true,
        hasLiveProcess: (_provider: string, id: string) => id === ID && live,
        run: async () => {},
        abort: async () => true,
        stopBackgroundTask: async () => false,
      },
      findOwnedSessions: async () => [owned],
      terminateOwnedSession: async (session: { pid: number }) => { terminated.push(session.pid); },
    } as never);
    socket.emit('message', JSON.stringify({ type: 'chat.send', sessionId: ID, content: 'continue' }));
    for (let i = 0; i < 50 && !chatRunRegistry.getRun(ID); i += 1) await pause();
    await pause();
    assert.deepEqual(terminated, live ? [] : [1234]);
  } finally {
    connectedClients.clear();
    chatRunRegistry.clearAll();
    closeConnection();
    if (previous === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = previous;
    await rm(directory, { recursive: true, force: true });
  }
}

test('the leftover sweep preserves a runtime-owned process', async () => checkSweep(true));
test('the leftover sweep terminates an untracked process', async () => checkSweep(false));
