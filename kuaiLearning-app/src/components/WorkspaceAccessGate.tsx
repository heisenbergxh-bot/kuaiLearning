import { useEffect } from 'react';
import { Navigate, Outlet, useParams } from 'react-router-dom';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';
import { LibrarySyncProvider } from './LibrarySyncProvider';

export function WorkspaceAccessGate() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const { workspaces, activeId, initialized, setActive } = useWorkspaceStore();
  const accessibleId = workspaces.find(workspace => workspace.id === workspaceId)?.id;
  useEffect(() => {
    if (accessibleId && activeId !== accessibleId) setActive(accessibleId);
  }, [accessibleId, activeId, setActive]);

  if (!initialized) {
    return <div className="py-16 text-center text-sm text-[var(--color-text-muted)]">正在加载当前账号的工作区…</div>;
  }

  if (accessibleId) {
    return activeId === accessibleId ? <LibrarySyncProvider key={accessibleId} workspaceId={accessibleId}><Outlet /></LibrarySyncProvider> : null;
  }

  const target = activeId || workspaces[0]?.id;
  return <Navigate to={target ? `/workspace/${target}/mission` : '/learn'} replace />;
}
