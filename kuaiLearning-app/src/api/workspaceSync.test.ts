import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db';
import type { Workspace } from '../types';
import { synchronizeWorkspaceCache } from './workspaceSync';
import {
  listRemoteWorkspaces,
  currentWorkspaceOwner,
  upsertRemoteWorkspace,
  type RemoteWorkspace,
} from './workspaces';

vi.mock('./workspaces', async importOriginal => {
  const original = await importOriginal<typeof import('./workspaces')>();
  return {
    ...original,
    listRemoteWorkspaces: vi.fn(),
    currentWorkspaceOwner: vi.fn(),
    upsertRemoteWorkspace: vi.fn(),
  };
});

const localWorkspace: Workspace = {
  id: 'workspace-1',
  name: '旧浏览器副本',
  mission: {
    topic: 'Python',
    why: '',
    successLooksLike: [],
    constraints: '',
    outOfScope: '',
  },
  notes: '',
  createdAt: 1000,
  updatedAt: 2000,
};

const deletedRemote: RemoteWorkspace = {
  id: 'workspace-1',
  title: '已删除',
  learning_goal: 'Python',
  status: 'deleted',
  context_snapshot: null,
  content_payload: {
    schema_version: 1,
    mission: {
      topic: 'Python',
      why: '',
      success_looks_like: [],
      constraints: '',
      out_of_scope: '',
    },
    notes: '',
  },
  client_updated_at_ms: 2000,
  created_at: '2026-08-23T00:00:00Z',
  updated_at: '2026-08-23T00:01:00Z',
};

beforeEach(async () => {
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map(table => table.clear()));
  });
  vi.clearAllMocks();
  vi.mocked(currentWorkspaceOwner).mockResolvedValue('account-a');
});

describe('workspace synchronization', () => {
  it('retries a pending creation belonging to the current account', async () => {
    const pending = { ...localWorkspace, ownerSubject: 'account-a', pendingCreation: true };
    await db.workspaces.add(pending);
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([]);
    vi.mocked(upsertRemoteWorkspace).mockResolvedValue({ ...deletedRemote, status: 'active' });
    const result = await synchronizeWorkspaceCache([pending]);
    expect(upsertRemoteWorkspace).toHaveBeenCalledWith(pending);
    expect(result).toHaveLength(1);
    expect((await db.workspaces.get(pending.id))?.pendingCreation).toBeFalsy();
  });

  it('keeps a pending creation visible when retry fails', async () => {
    const pending = { ...localWorkspace, ownerSubject: 'account-a', pendingCreation: true };
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([]);
    vi.mocked(upsertRemoteWorkspace).mockRejectedValue(new Error('offline'));
    expect(await synchronizeWorkspaceCache([pending])).toEqual([pending]);
    await expect(db.workspaces.get(pending.id)).resolves.toEqual(pending);
  });

  it('never uploads or displays another account pending creation', async () => {
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([]);
    expect(await synchronizeWorkspaceCache([{ ...localWorkspace, ownerSubject: 'account-b', pendingCreation: true }])).toEqual([]);
    expect(upsertRemoteWorkspace).not.toHaveBeenCalled();
  });

  it('honors tombstones even for pending creations', async () => {
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([deletedRemote]);
    expect(await synchronizeWorkspaceCache([{ ...localWorkspace, ownerSubject: 'account-a', pendingCreation: true }])).toEqual([]);
    expect(upsertRemoteWorkspace).not.toHaveBeenCalled();
  });

  it('keeps an unclaimed local workspace private when the account has no server copy', async () => {
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([]);
    await db.workspaces.add(localWorkspace);

    const result = await synchronizeWorkspaceCache([localWorkspace]);

    expect(upsertRemoteWorkspace).not.toHaveBeenCalled();
    expect(result).toEqual([]);
    await expect(db.workspaces.get(localWorkspace.id)).resolves.toBeDefined();
  });

  it('uploads a newer local copy only after the server confirms ownership', async () => {
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([{ ...deletedRemote, status: 'active', client_updated_at_ms: 1000 }]);
    vi.mocked(upsertRemoteWorkspace).mockResolvedValue({ ...deletedRemote, status: 'active', title: localWorkspace.name });

    const result = await synchronizeWorkspaceCache([localWorkspace]);

    expect(upsertRemoteWorkspace).toHaveBeenCalledWith(localWorkspace);
    expect(result).toHaveLength(1);
  });

  it('honors a server tombstone instead of resurrecting a stale browser copy', async () => {
    await db.workspaces.add(localWorkspace);
    vi.mocked(listRemoteWorkspaces).mockResolvedValue([deletedRemote]);

    const result = await synchronizeWorkspaceCache([localWorkspace]);

    expect(result).toEqual([]);
    expect(upsertRemoteWorkspace).not.toHaveBeenCalled();
    await expect(db.workspaces.get(localWorkspace.id)).resolves.toBeUndefined();
  });
});
