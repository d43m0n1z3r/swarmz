import { useEffect, useState } from 'react';
import type { Agent, Task } from '../lib/types';
import type { ControlRequest, ControlResponse } from '../transport/sse-client';
import type { ContextBlock, McpHostCapabilities } from '../transport/mcp-client';

export interface SteeringBarProps {
  mode: 'live' | 'replay';
  replaySeq: number | null;
  latestSeq: number;
  readOnlyRemote: boolean;
  revision: number;
  selectedTask: Task | null;
  selectedAgent: Agent | null;
  draftText: string;
  capabilities?: McpHostCapabilities;
  onDraftChange: (targetKey: string, text: string) => void;
  onSendControl: (cmd: ControlRequest) => Promise<ControlResponse>;
  onSendMessage?: (text: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateModelContext?: (blocks: ContextBlock[]) => Promise<{ ok: boolean; error?: string }>;
  onJumpToLive: () => void;
}

export function assertSteeringAllowed(
  mode: 'live' | 'replay',
  readOnlyRemote: boolean,
): { allowed: true } | { allowed: false; code: 'replay_locked' | 'remote_readonly'; message: string } {
  if (readOnlyRemote) {
    return {
      allowed: false,
      code: 'remote_readonly',
      message: 'Connected via --remote-readonly (ADR-010); steering disabled.',
    };
  }
  if (mode === 'replay') {
    return {
      allowed: false,
      code: 'replay_locked',
      message: 'Cannot steer while in Replay mode. Return to Live first.',
    };
  }
  return { allowed: true };
}

type ModalKind = 'approve' | 'reject' | 'kill' | 'raise_budget' | 'retry' | null;

export function ConfirmActionModal({
  title,
  description,
  confirmLabel,
  danger = false,
  children,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6, 9, 18, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
        padding: 16,
      }}
      onClick={onCancel}
    >
      <div
        className="sw-card"
        style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 10 }}
        onClick={(e) => e.stopPropagation()}
      >
        <strong style={{ fontSize: 14 }}>{title}</strong>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--sw-muted-fg)' }}>{description}</p>
        {children}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button className="sw-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            className={`sw-btn ${danger ? 'sw-pill-danger' : 'sw-btn-active'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SteeringBar({
  mode,
  replaySeq,
  readOnlyRemote,
  revision,
  selectedTask,
  selectedAgent,
  draftText,
  capabilities,
  onDraftChange,
  onSendControl,
  onSendMessage,
  onUpdateModelContext,
  onJumpToLive,
}: SteeringBarProps) {
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warning' | 'danger'; text: string } | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [budgetTokens, setBudgetTokens] = useState('750000');

  const targetKey = selectedTask?.id ?? selectedAgent?.name ?? 'global';
  const guard = assertSteeringAllowed(mode, readOnlyRemote);
  const disabled = !guard.allowed || pendingKey !== null;

  const dispatch = async (cmd: Omit<ControlRequest, 'expected_revision' | 'idempotency_key'>) => {
    const check = assertSteeringAllowed(mode, readOnlyRemote);
    if (!check.allowed) {
      setNotice({ tone: 'warning', text: check.message });
      return null;
    }

    const key = pendingKey ?? `ui-${crypto.randomUUID().slice(0, 12)}`;
    setPendingKey(key);
    setNotice(null);
    try {
      const res = await onSendControl({
        ...cmd,
        expected_revision: revision,
        idempotency_key: key,
      });
      if (res.conflict) {
        setNotice({
          tone: 'warning',
          text: `State changed (rev ${revision} -> ${res.current_revision}). Refreshed snapshot — review before retrying.`,
        });
      } else if (!res.ok) {
        setNotice({ tone: 'danger', text: res.message ?? 'Control request failed' });
      } else {
        setNotice({
          tone: 'info',
          text: res.deduplicated
            ? `Action deduplicated (${cmd.action})`
            : `Queued ${cmd.action}${cmd.action === 'steer' ? ' (next_turn)' : ''}`,
        });
      }
      return res;
    } finally {
      setPendingKey(null);
    }
  };

  const dirty = selectedAgent?.isolation?.dirty_files;
  const dirtyText = dirty
    ? `+${dirty.added} ~${dirty.modified} -${dirty.deleted}`
    : 'unknown dirty count';

  return (
    <div
      className="sw-card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '8px 12px',
        borderTop: '2px solid var(--sw-border)',
      }}
      aria-label="Trusted Steering Bar"
    >
      {readOnlyRemote && (
        <div className="sw-pill sw-pill-warning" style={{ alignSelf: 'flex-start' }}>
          Read-Only Remote View — Connected via --remote-readonly (ADR-010); steering disabled.
        </div>
      )}

      {!readOnlyRemote && mode === 'replay' && (
        <div className="sw-header-row">
          <span className="sw-pill sw-pill-warning">
            Viewing historical #{replaySeq} — Steering locked.
          </span>
          <button className="sw-btn sw-btn-active" onClick={onJumpToLive}>
            Return to Live
          </button>
        </div>
      )}

      {/* Tier 1 + Tier 2 Controls */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          className="sw-btn"
          disabled={disabled}
          onClick={() =>
            dispatch({
              action: 'pause',
              target: { task_id: selectedTask?.id, agent: selectedAgent?.name },
            })
          }
        >
          Pause
        </button>
        <button
          className="sw-btn"
          disabled={disabled}
          onClick={() =>
            dispatch({
              action: 'resume',
              target: { task_id: selectedTask?.id, agent: selectedAgent?.name },
            })
          }
        >
          Resume
        </button>

        <input
          type="text"
          value={draftText}
          disabled={disabled}
          placeholder="Steer next turn... (logged in control.jsonl)"
          aria-label="Steer next turn instruction"
          onChange={(e) => onDraftChange(targetKey, e.target.value)}
          style={{
            flex: '1 1 200px',
            background: 'var(--sw-bg)',
            color: 'var(--sw-fg)',
            border: '1px solid var(--sw-border)',
            borderRadius: 2,
            padding: '4px 8px',
            font: 'inherit',
            fontSize: 12,
          }}
        />
        <button
          className="sw-btn sw-btn-active"
          disabled={disabled || !draftText.trim()}
          onClick={async () => {
            const res = await dispatch({
              action: 'steer',
              target: { task_id: selectedTask?.id, agent: selectedAgent?.name },
              payload: { instruction: draftText.trim(), timing: 'next_turn' },
            });
            if (res?.ok) onDraftChange(targetKey, '');
          }}
        >
          Steer
        </button>

        {/* Tier 3 Confirmation-Gated Actions */}
        <button className="sw-btn" disabled={disabled || !selectedTask} onClick={() => setModal('approve')}>
          Approve Merge
        </button>
        <button className="sw-btn" disabled={disabled || !selectedTask} onClick={() => setModal('reject')}>
          Reject
        </button>
        <button className="sw-btn" disabled={disabled} onClick={() => setModal('raise_budget')}>
          Raise Budget
        </button>
        <button className="sw-btn" disabled={disabled || !selectedTask} onClick={() => setModal('retry')}>
          Retry
        </button>
        <button
          className="sw-btn sw-pill-danger"
          disabled={disabled || (!selectedAgent && !selectedTask)}
          onClick={() => setModal('kill')}
        >
          Kill
        </button>

        {capabilities?.canSendMessage && onSendMessage && (
          <button
            className="sw-btn"
            disabled={!selectedTask && !selectedAgent}
            onClick={() =>
              onSendMessage(
                `Inspect swarmz ${selectedTask ? `task ${selectedTask.id} (${selectedTask.status})` : `agent ${selectedAgent?.name}`}.`,
              )
            }
          >
            Ask Host Agent
          </button>
        )}
        {capabilities?.canUpdateModelContext && onUpdateModelContext && selectedTask && (
          <button
            className="sw-btn"
            onClick={() =>
              onUpdateModelContext([
                {
                  type: 'text',
                  text: `Task ${selectedTask.id}: ${selectedTask.title} (status=${selectedTask.status})`,
                  label: selectedTask.id,
                  description: selectedTask.title,
                  groupLabel: 'Swarmz',
                },
              ])
            }
          >
            Attach Context
          </button>
        )}
      </div>

      {notice && (
        <div
          className={`sw-pill ${
            notice.tone === 'danger'
              ? 'sw-pill-danger'
              : notice.tone === 'warning'
                ? 'sw-pill-warning'
                : 'sw-pill-primary'
          }`}
          style={{ whiteSpace: 'normal' }}
        >
          {notice.text}
        </div>
      )}

      {modal === 'approve' && selectedTask && (
        <ConfirmActionModal
          title={`Approve Merge: ${selectedTask.id}`}
          description={`Branch: ${selectedTask.isolation?.branch ?? 'none'} | exit_code: ${selectedTask.verification?.last_exit_code ?? 'pending'} | verifier: ${selectedTask.verification?.verifier_verdict ?? 'pending'}`}
          confirmLabel="Approve Merge"
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({
              action: 'approve',
              target: { task_id: selectedTask.id },
            });
          }}
        >
          {selectedTask.verification?.verifier_verdict !== 'pass' && (
            <div className="sw-pill sw-pill-warning">
              Warning: verifier verdict is not "pass"
            </div>
          )}
        </ConfirmActionModal>
      )}

      {modal === 'reject' && selectedTask && (
        <ConfirmActionModal
          title={`Reject Task: ${selectedTask.id}`}
          description="Task stays on its isolated branch; worktree will NOT be auto-deleted."
          confirmLabel="Reject"
          danger
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({
              action: 'reject',
              target: { task_id: selectedTask.id },
              payload: { note: rejectNote },
            });
            setRejectNote('');
          }}
        >
          <input
            type="text"
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Optional rejection rationale"
            style={{
              background: 'var(--sw-bg)',
              color: 'var(--sw-fg)',
              border: '1px solid var(--sw-border)',
              padding: '5px 8px',
              font: 'inherit',
            }}
          />
        </ConfirmActionModal>
      )}

      {modal === 'kill' && (
        <ConfirmActionModal
          title={`Kill Worker: ${selectedAgent?.name ?? selectedTask?.owner ?? selectedTask?.id}`}
          description={`Dirty files: ${dirtyText}. Worktree is preserved (allow_auto_worktree_cleanup: false).`}
          confirmLabel="Kill Worker"
          danger
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({
              action: 'kill',
              target: { task_id: selectedTask?.id, agent: selectedAgent?.name },
            });
          }}
        />
      )}

      {modal === 'raise_budget' && (
        <ConfirmActionModal
          title="Raise Token Budget"
          description="Includes input + output + cache_read_tokens."
          confirmLabel="Raise Budget"
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            const val = Number(budgetTokens);
            setModal(null);
            if (Number.isFinite(val) && val > 0) {
              await dispatch({
                action: 'raise_budget',
                payload: { max_total_tokens: val },
              });
            }
          }}
        >
          <input
            type="number"
            min={1000}
            value={budgetTokens}
            onChange={(e) => setBudgetTokens(e.target.value)}
            style={{
              background: 'var(--sw-bg)',
              color: 'var(--sw-fg)',
              border: '1px solid var(--sw-border)',
              padding: '5px 8px',
              font: 'inherit',
            }}
          />
        </ConfirmActionModal>
      )}

      {modal === 'retry' && selectedTask && (
        <ConfirmActionModal
          title={`Retry from Checkpoint: ${selectedTask.id}`}
          description={`Attempts: ${selectedTask.attempts}/${selectedTask.max_attempts}. Branch: ${selectedTask.isolation?.branch ?? 'none'}.`}
          confirmLabel="Retry Task"
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({
              action: 'retry_from_checkpoint',
              target: { task_id: selectedTask.id },
            });
          }}
        />
      )}
    </div>
  );
}
