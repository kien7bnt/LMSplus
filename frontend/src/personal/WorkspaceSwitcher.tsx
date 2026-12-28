import React, { useEffect, useRef, useState } from 'react';
import { getActiveWorkspaceId, setActiveWorkspaceId } from '../api/elearningClient';
import { WorkspaceInfo, personalApi } from './api';

interface WorkspaceSwitcherProps {
  onWorkspaceChanged?: (ws: WorkspaceInfo | null) => void;
}

export const WorkspaceSwitcher: React.FC<WorkspaceSwitcherProps> = ({ onWorkspaceChanged }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<WorkspaceInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(getActiveWorkspaceId());
  const wrapRef = useRef<HTMLDivElement>(null);

  const load = () => {
    personalApi
      .listWorkspaces()
      .then((res) => {
        const list = res.items || [];
        setItems(list);
        const cur = getActiveWorkspaceId();
        const found = list.find((w) => w.id === cur);
        if (!found && list.length > 0) {
          // Preserve personal workspace as default only if explicitly chosen before; else pick org or personal
          const preferred = list.find((w) => w.workspace_type === 'PERSONAL') || list[0];
          setActiveId(preferred.id);
          setActiveWorkspaceId(preferred.id, preferred.workspace_type);
          onWorkspaceChanged?.(preferred);
        } else if (found) {
          setActiveId(found.id);
          onWorkspaceChanged?.(found);
        }
      })
      .catch(() => {
        // non-blocking
      });
  };

  useEffect(() => {
    load();
    const onExt = () => setActiveId(getActiveWorkspaceId());
    window.addEventListener('lmsplus:workspace-changed', onExt);
    return () => window.removeEventListener('lmsplus:workspace-changed', onExt);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (items.length === 0) return null;
  const current = items.find((w) => w.id === activeId) || items[0];

  // Standalone independent teacher with only a personal workspace: crisp static label, zero center clutter
  if (items.length === 1 && current.workspace_type === 'PERSONAL') {
    return (
      <span
        style={{
          height: 34,
          padding: '0 10px',
          fontSize: 12.5,
          fontWeight: 600,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          color: 'var(--text-secondary)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--bg-surface)',
          whiteSpace: 'nowrap',
        }}
        title={current.name}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 9999,
            background: 'var(--status-success)',
            flexShrink: 0,
          }}
        />
        Không gian cá nhân
      </span>
    );
  }

  // Only one organization workspace and no other granted workspaces: hide switcher entirely
  if (items.length <= 1) return null;

  const selectWs = (ws: WorkspaceInfo) => {
    setActiveId(ws.id);
    setActiveWorkspaceId(ws.id, ws.workspace_type);
    setOpen(false);
    onWorkspaceChanged?.(ws);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Chuyển không gian làm việc"
        className="t-btn t-btn--secondary"
        style={{
          height: 36,
          padding: '0 10px',
          fontSize: 13,
          fontWeight: 600,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          maxWidth: 200,
          whiteSpace: 'nowrap',
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 9999,
            background: current.workspace_type === 'PERSONAL' ? 'var(--status-success)' : 'var(--brand-primary)',
            flexShrink: 0,
          }}
        />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {current.workspace_type === 'PERSONAL' ? 'Cá nhân' : current.name}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            minWidth: 240,
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-floating)',
            padding: 6,
            zIndex: 80,
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', padding: '6px 10px 4px', textTransform: 'uppercase' }}>
            Không gian làm việc
          </div>
          {items.map((ws) => {
            const isSel = ws.id === current.id;
            return (
              <button
                key={ws.id}
                type="button"
                role="menuitem"
                onClick={() => selectWs(ws)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  cursor: 'pointer',
                  background: isSel ? 'var(--brand-tint)' : 'transparent',
                  color: isSel ? 'var(--brand-ink)' : 'var(--text-primary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: isSel ? 700 : 500 }}>{ws.name}</span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {ws.workspace_type === 'PERSONAL' ? 'Giảng dạy cá nhân' : 'Trung tâm / Tổ chức'}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
