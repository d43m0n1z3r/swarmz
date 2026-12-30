import { useState } from 'react';
import type { DiffPage, StudioViewProps, Task, TaskStatus } from '../lib/types';
import type { StudioTransport } from '../transport/sse-client';

export type KanbanColumnId =
  | 'queued'
  | 'running'
  | 'verifying'
  | 'ready_to_merge'
  | 'done'
  | 'failed_blocked';

export interface ParsedDiffRow {
  oldLine: number | null;
  newLine: number | null;
  type: 'context' | 'add' | 'del' | 'hunk';
  oldText: string;
  newText: string;
}

export interface ParsedDiffFile {
  path: string;
  added: number;
  deleted: number;
  rows: ParsedDiffRow[];
}

export function classifyTaskColumn(task: Task): KanbanColumnId {
  const status: TaskStatus = task.status;
  if (status === 'pending' || status === 'ready' || status === 'claimed') return 'queued';
  if (status === 'running' || status === 'repair' || status === 'paused') return 'running';
  if (status === 'done') return 'done';
  if (status === 'hitl_gate') {
    const isPreMerge =
      task.hitl_gate?.gate_type === 'pre_merge' || task.hitl_gate?.required_on === 'pre_merge';
    return isPreMerge ? 'ready_to_merge' : 'failed_blocked';
  }
  if (status === 'verifying') {
    if (task.verification?.last_exit_code === 0 && task.verification?.verifier_verdict === 'pass') {
      return 'ready_to_merge';
    }
    return 'verifying';
  }
  return 'failed_blocked';
}

export function parseUnifiedDiffToSideBySide(rawDiff: string): ParsedDiffFile[] {
  if (!rawDiff || !rawDiff.trim()) return [];
  const lines = rawDiff.split('\n');
  const files: ParsedDiffFile[] = [];
  let current: ParsedDiffFile | null = null;
  let oldLn = 0;
  let newLn = 0;

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      const m = line.match(/b\/(.+)$/);
      current = { path: m?.[1] ?? 'file', added: 0, deleted: 0, rows: [] };
      files.push(current);
      continue;
    }
    if (!current) {
      current = { path: 'diff', added: 0, deleted: 0, rows: [] };
      files.push(current);
    }
    if (line.startsWith('@@')) {
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      oldLn = m ? Number(m[1]) : 1;
      newLn = m ? Number(m[2]) : 1;
      current.rows.push({ oldLine: null, newLine: null, type: 'hunk', oldText: line, newText: line });
      continue;
    }
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('index ') || line.startsWith('rename ')) {
      continue;
    }
    if (line.startsWith('+')) {
      current.added += 1;
      current.rows.push({ oldLine: null, newLine: newLn++, type: 'add', oldText: '', newText: line.slice(1) });
    } else if (line.startsWith('-')) {
      current.deleted += 1;
      current.rows.push({ oldLine: oldLn++, newLine: null, type: 'del', oldText: line.slice(1), newText: '' });
    } else {
      const text = line.startsWith(' ') ? line.slice(1) : line;
      current.rows.push({ oldLine: oldLn++, newLine: newLn++, type: 'context', oldText: text, newText: text });
    }
  }

  return files;
}

export function SideBySideDiffViewer({
  diffPage,
  loading,
  error,
  mode,
  onLoadMore,
  onToggleMode,
}: {
  diffPage: DiffPage | null;
  loading: boolean;
  error: string | null;
  mode: 'side-by-side' | 'unified';
  onLoadMore: () => void;
  onToggleMode: () => void;
}) {
  if (loading && !diffPage) return <div style={{ color: 'var(--sw-muted-fg)' }}>Loading diff...</div>;
  if (error) return <div className="sw-pill sw-pill-danger">{error}</div>;
  if (!diffPage) return null;

  const files = parseUnifiedDiffToSideBySide(diffPage.diff);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="sw-header-row" style={{ fontSize: 11 }}>
        <span>
          +{diffPage.counts.added} ~{diffPage.counts.modified} -{diffPage.counts.deleted}
          {diffPage.diff_base ? ` (vs ${diffPage.diff_base.slice(0, 7)})` : ''}
        </span>
        <button className="sw-btn" onClick={onToggleMode}>
          {mode === 'side-by-side' ? 'Unified' : 'Side-by-Side'}
        </button>
      </div>

      {diffPage.out_of_lease.length > 0 && (
        <div className="sw-pill sw-pill-warning" style={{ whiteSpace: 'normal' }}>
          out_of_lease: {diffPage.out_of_lease.join(', ')}
        </div>
      )}

      {files.length === 0 ? (
        <div style={{ color: 'var(--sw-muted-fg)', fontSize: 12 }}>
          No uncommitted or branch changes against {diffPage.diff_base ?? 'base commit'}.
        </div>
      ) : (
        files.map((file, idx) => (
          <div key={`${file.path}-${idx}`} style={{ border: '1px solid var(--sw-border)', overflowX: 'auto' }}>
            <div
              style={{
                padding: '4px 8px',
                background: 'var(--sw-secondary)',
                fontSize: 11,
                borderBottom: '1px solid var(--sw-border)',
              }}
            >
              <strong>{file.path}</strong>{' '}
              <span style={{ color: 'var(--sw-success)' }}>+{file.added}</span>{' '}
              <span style={{ color: 'var(--sw-danger)' }}>-{file.deleted}</span>
            </div>
            <table className="sw-diff-table">
              <tbody>
                {file.rows.map((row, rIdx) => {
                  if (row.type === 'hunk') {
                    return (
                      <tr key={rIdx} style={{ background: 'var(--sw-accent)', color: 'var(--sw-primary)' }}>
                        <td colSpan={mode === 'side-by-side' ? 4 : 3}>{row.oldText}</td>
                      </tr>
                    );
                  }
                  if (mode === 'unified') {
                    const cls = row.type === 'add' ? 'sw-diff-add' : row.type === 'del' ? 'sw-diff-del' : '';
                    return (
                      <tr key={rIdx} className={cls}>
                        <td className="sw-diff-ln">{row.oldLine ?? ''}</td>
                        <td className="sw-diff-ln">{row.newLine ?? ''}</td>
                        <td>{row.type === 'del' ? `-${row.oldText}` : row.type === 'add' ? `+${row.newText}` : ` ${row.oldText}`}</td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={rIdx}>
                      <td className={`sw-diff-ln ${row.type === 'del' ? 'sw-diff-del' : ''}`}>{row.oldLine ?? ''}</td>
                      <td className={row.type === 'del' ? 'sw-diff-del' : ''}>{row.oldText}</td>
                      <td className={`sw-diff-ln ${row.type === 'add' ? 'sw-diff-add' : ''}`}>{row.newLine ?? ''}</td>
                      <td className={row.type === 'add' ? 'sw-diff-add' : ''}>{row.newText}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))
      )}

      {diffPage.has_more && (
        <button className="sw-btn" disabled={loading} onClick={onLoadMore}>
          {loading ? 'Loading...' : 'Load next chunk'}
        </button>
      )}
    </div>
  );
}

const COLUMNS: Array<{ id: KanbanColumnId; title: string }> = [
  { id: 'queued', title: 'Queued' },
  { id: 'running', title: 'Running' },
  { id: 'verifying', title: 'Verifying' },
  { id: 'ready_to_merge', title: 'Ready to Merge' },
  { id: 'done', title: 'Done' },
];

export function KanbanDiffView({
  activeTasks,
  onSelectInspector,
  onJumpToSeq,
  transport,
}: StudioViewProps & { transport: StudioTransport }) {
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [diffMap, setDiffMap] = useState<Record<string, DiffPage>>({});
  const [loadingTaskId, setLoadingTaskId] = useState<string | null>(null);
  const [errorMap, setErrorMap] = useState<Record<string, string>>({});
  const [diffMode, setDiffMode] = useState<'side-by-side' | 'unified'>(
    typeof window !== 'undefined' && window.innerWidth < 520 ? 'unified' : 'side-by-side',
  );
  const [showFailedLane, setShowFailedLane] = useState(true);

  const grouped: Record<KanbanColumnId, Task[]> = {
    queued: [],
    running: [],
    verifying: [],
    ready_to_merge: [],
    done: [],
    failed_blocked: [],
  };
  for (const t of activeTasks) {
    grouped[classifyTaskColumn(t)].push(t);
  }

  const loadDiff = async (taskId: string, offset = 0, append = false) => {
    setLoadingTaskId(taskId);
    setErrorMap((prev) => ({ ...prev, [taskId]: '' }));
    try {
      const page = await transport.fetchDiff(taskId, { offset, limit: 131072 });
      setDiffMap((prev) => {
        const existing = prev[taskId];
        if (append && existing) {
          return { ...prev, [taskId]: { ...page, diff: existing.diff + page.diff } };
        }
        return { ...prev, [taskId]: page };
      });
    } catch (err) {
      setErrorMap((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setLoadingTaskId(null);
    }
  };

  const togglePreview = (task: Task) => {
    onSelectInspector({ kind: 'task', id: task.id, highlightSeq: task.last_seq ?? undefined });
    if (expandedTaskId === task.id) {
      setExpandedTaskId(null);
      return;
    }
    setExpandedTaskId(task.id);
    if (!diffMap[task.id]) {
      loadDiff(task.id, 0, false);
    }
  };

  const renderCard = (task: Task) => {
    const isExpanded = expandedTaskId === task.id;
    const diffPage = diffMap[task.id] ?? null;
    const exitCode = task.verification?.last_exit_code;
    const isRepair = task.status === 'repair';

    return (
      <article
        key={task.id}
        className="sw-card"
        style={{
          padding: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          borderLeft: isRepair ? '3px solid var(--sw-warning)' : undefined,
        }}
      >
        <div
          style={{ cursor: 'pointer' }}
          onClick={() => onSelectInspector({ kind: 'task', id: task.id, highlightSeq: task.last_seq ?? undefined })}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
            <strong style={{ fontSize: 12 }}>{task.id}</strong>
            <span className="sw-pill">W{task.wave}</span>
          </div>
          <div style={{ fontSize: 12, marginTop: 2 }}>{task.title}</div>
        </div>

        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', fontSize: 11 }}>
          {isRepair && <span className="sw-pill sw-pill-warning">repair</span>}
          {task.owner && <span className="sw-pill">{task.owner}</span>}
          <span className="sw-pill">{task.isolation?.mode ?? 'inherit'}</span>
          {exitCode !== null && exitCode !== undefined && (
            <span className={`sw-pill ${exitCode === 0 ? 'sw-pill-success' : 'sw-pill-danger'}`}>
              exit {exitCode}
            </span>
          )}
          {diffPage?.out_of_lease && diffPage.out_of_lease.length > 0 && (
            <span className="sw-pill sw-pill-warning">out_of_lease</span>
          )}
          {task.last_seq && (
            <button className="sw-seq-pill" onClick={() => onJumpToSeq(task.last_seq!)}>
              #{task.last_seq}
            </button>
          )}
        </div>

        <button className="sw-btn" onClick={() => togglePreview(task)}>
          {isExpanded ? 'Hide Diff' : 'Preview Diff'}
        </button>

        {isExpanded && (
          <SideBySideDiffViewer
            diffPage={diffPage}
            loading={loadingTaskId === task.id}
            error={errorMap[task.id] || null}
            mode={diffMode}
            onLoadMore={() => {
              if (diffPage?.next_offset !== null && diffPage?.next_offset !== undefined) {
                loadDiff(task.id, diffPage.next_offset, true);
              }
            }}
            onToggleMode={() => setDiffMode((m) => (m === 'side-by-side' ? 'unified' : 'side-by-side'))}
          />
        )}
      </article>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="sw-kanban-board" role="region" aria-label="Kanban Board">
        {COLUMNS.map((col) => (
          <section key={col.id} className="sw-kanban-col">
            <div className="sw-header-row">
              <strong>{col.title}</strong>
              <span className="sw-pill">{grouped[col.id].length}</span>
            </div>
            {grouped[col.id].map(renderCard)}
          </section>
        ))}
      </div>

      {grouped.failed_blocked.length > 0 && (
        <section className="sw-card">
          <div className="sw-header-row" style={{ marginBottom: showFailedLane ? 8 : 0 }}>
            <strong>Failed / Blocked ({grouped.failed_blocked.length})</strong>
            <button className="sw-btn" onClick={() => setShowFailedLane((v) => !v)}>
              {showFailedLane ? 'Collapse' : 'Expand'}
            </button>
          </div>
          {showFailedLane && (
            <div className="sw-agent-grid">{grouped.failed_blocked.map(renderCard)}</div>
          )}
        </section>
      )}
    </div>
  );
}
