import type { Agent, InspectorTarget, Task } from '../lib/types';
import { getShimmerDelayStyle } from '../lib/theme';

export interface FleetRailProps {
  agents: Agent[];
  tasks: Task[];
  selectedTarget: InspectorTarget | null;
  onSelectAgent: (agent: Agent) => void;
}

const ACTIVE_STATUSES = new Set(['working', 'running', 'claimed', 'verifying', 'repair']);

function driverPillClass(driver: string): string {
  const d = driver.toLowerCase();
  if (d === 'claude') return 'sw-driver-pill sw-driver-claude';
  if (d === 'codex') return 'sw-driver-pill sw-driver-codex';
  if (d === 'gemini') return 'sw-driver-pill sw-driver-gemini';
  if (d === 'opencode') return 'sw-driver-pill sw-driver-opencode';
  return 'sw-driver-pill';
}

function statusSquareClass(status: string, taskStatus?: string): string {
  if (status === 'failed' || status === 'orphaned' || taskStatus === 'failed') {
    return 'sw-status-sq sw-sq-danger';
  }
  if (
    status === 'verifying' ||
    status === 'waiting_on_human' ||
    status === 'stalled' ||
    status === 'paused' ||
    taskStatus === 'hitl_gate' ||
    taskStatus === 'verifying'
  ) {
    return 'sw-status-sq sw-sq-warning';
  }
  if (ACTIVE_STATUSES.has(status) || taskStatus === 'running') {
    return 'sw-status-sq sw-sq-success';
  }
  if (status === 'done' || taskStatus === 'done') {
    return 'sw-status-sq sw-sq-primary';
  }
  return 'sw-status-sq';
}

function formatIsolationTag(agent: Agent, task: Task | null): string {
  const branch = agent.isolation?.branch ?? task?.isolation?.branch ?? null;
  const wt = agent.isolation?.worktree_path ?? task?.isolation?.worktree_path ?? null;
  if (wt) {
    const leaf = wt.split('/').filter(Boolean).pop();
    if (leaf) return `wt/${leaf}`;
  }
  if (branch) {
    const leaf = branch.split('/').filter(Boolean).pop();
    if (leaf) return `wt/${leaf}`;
  }
  if (agent.role === 'verifier' || (task && (!task.leases || task.leases.length === 0))) {
    return 'read-only';
  }
  if (task?.leases && task.leases.length > 0) {
    const first = task.leases[0]!;
    return first.length > 18 ? first.slice(0, 17) + '…' : first;
  }
  if (agent.isolation?.mode === 'inherit') return 'inherit';
  return 'cli';
}

export function FleetRail({ agents, tasks, selectedTarget, onSelectAgent }: FleetRailProps) {
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  const selectedAgentName =
    selectedTarget?.kind === 'agent'
      ? selectedTarget.id
      : selectedTarget?.kind === 'task' || selectedTarget?.kind === 'gate'
        ? taskById.get(selectedTarget.id)?.owner ?? null
        : null;

  return (
    <aside className="sw-panel sw-fleet-column" aria-label="Fleet">
      <div className="sw-panel-header">
        <span>FLEET ({agents.length})</span>
      </div>

      <div className="sw-fleet-list">
        {agents.length === 0 ? (
          <div className="sw-fleet-empty">
            No agents registered yet. Run <code>swarmz run</code> or <code>swarmz claim</code>.
          </div>
        ) : (
          agents.map((agent) => {
            const task = agent.current_task_id ? taskById.get(agent.current_task_id) ?? null : null;
            const driver = agent.handle?.driver ?? agent.handle?.adapter ?? 'cli';
            const isSelected = selectedAgentName === agent.name;
            const isActiveStep = Boolean(agent.activity?.is_active_step) || ACTIVE_STATUSES.has(agent.status);
            const activityLabel =
              agent.activity?.label ??
              (task ? `${task.status === 'verifying' ? 'Verifying' : 'Working'} ${task.id}` : agent.status);
            const isoTag = formatIsolationTag(agent, task);

            return (
              <button
                key={agent.name}
                type="button"
                className={`sw-fleet-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelectAgent(agent)}
                aria-pressed={isSelected}
              >
                <div className="sw-fleet-card-top">
                  <strong className="sw-fleet-name">{agent.name}</strong>
                  <span className={driverPillClass(driver)}>{driver}</span>
                </div>

                <div className="sw-fleet-card-mid">
                  <span className={statusSquareClass(agent.status, task?.status)} />
                  <span
                    className={
                      isActiveStep && agent.status !== 'done' && agent.status !== 'idle'
                        ? 'sw-fleet-activity animate-shimmer-text'
                        : 'sw-fleet-activity'
                    }
                    style={isActiveStep ? getShimmerDelayStyle() : undefined}
                  >
                    {activityLabel}
                  </span>
                </div>

                <div className="sw-fleet-card-bottom">
                  <span className="sw-iso-tag">{isoTag}</span>
                  {agent.last_seq ? <span className="sw-fleet-seq">#{agent.last_seq}</span> : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
