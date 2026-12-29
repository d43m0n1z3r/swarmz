import fs from 'node:fs';
import path from 'node:path';
import { matchesLease, normalizeLeasePath } from '../lib/leases.mjs';

const PROTECTED_STATE_FILES = new Set([
  '.swarmz/manifest.json',
  '.swarmz/tasks.json',
  '.swarmz/events.jsonl',
]);

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: 'deny', reason }) + '\n');
}

function extractTargetPath(args) {
  if (!args || typeof args !== 'object') return null;
  return args.Path ?? args.TargetFile ?? args.path ?? args.file_path ?? null;
}

function toRepoRelative(targetPath, cwd) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return null;
  if (path.isAbsolute(targetPath)) {
    const rel = path.relative(cwd, targetPath).replace(/\\/g, '/');
    return rel;
  }
  return targetPath.replace(/\\/g, '/');
}

function isProtectedSwarmzFile(relPath) {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (PROTECTED_STATE_FILES.has(norm)) return true;
  if (norm.startsWith('.swarmz/manifest.json') || norm.startsWith('.swarmz/tasks.json') || norm.startsWith('.swarmz/events.jsonl')) {
    return true;
  }
  return false;
}

async function main() {
  let payload;
  try {
    const raw = await readStdin();
    if (!raw.trim()) return allow();
    payload = JSON.parse(raw);
  } catch {
    process.stderr.write('pre-tool-lease-guard: invalid stdin JSON\n');
    return allow();
  }

  const cwd = payload?.cwd || process.cwd();
  const swarmzDir = path.join(cwd, '.swarmz');
  const manifestPath = path.join(swarmzDir, 'manifest.json');
  const tasksPath = path.join(swarmzDir, 'tasks.json');

  let manifest;
  try {
    manifest = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8'));
  } catch {
    return allow();
  }
  if (!manifest || manifest.status !== 'running') {
    return allow();
  }

  const toolName = payload?.toolCall?.name ?? '';
  if (!['write_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content'].includes(toolName)) {
    return allow();
  }

  const rawTarget = extractTargetPath(payload?.toolCall?.args);
  if (!rawTarget) return allow();

  const rel = toRepoRelative(rawTarget, cwd);
  if (!rel) return allow();

  // Always forbid direct edits to core .swarmz/ ledger files by workers
  if (isProtectedSwarmzFile(rel)) {
    return deny('Direct mutation of .swarmz/ state is forbidden; use scripts/swarmz.mjs CLI');
  }

  let tasksDoc;
  try {
    tasksDoc = JSON.parse(await fs.promises.readFile(tasksPath, 'utf8'));
  } catch {
    return allow();
  }
  const tasks = Array.isArray(tasksDoc?.tasks) ? tasksDoc.tasks : [];

  // Resolve active agent task via SWARMZ_AGENT env or conversationId
  const agentName = process.env.SWARMZ_AGENT || null;
  const convId = payload?.conversationId || null;
  let activeTask = null;

  if (agentName) {
    activeTask = tasks.find((t) => t.owner === agentName && ['claimed', 'running', 'repair'].includes(t.status)) ?? null;
  } else if (convId) {
    try {
      const agentsDir = path.join(swarmzDir, 'agents');
      for (const entry of await fs.promises.readdir(agentsDir)) {
        if (!entry.endsWith('.json')) continue;
        const ag = JSON.parse(await fs.promises.readFile(path.join(agentsDir, entry), 'utf8'));
        if (ag?.handle?.conversation_id === convId) {
          activeTask = tasks.find((t) => t.owner === ag.name && ['claimed', 'running', 'repair'].includes(t.status)) ?? null;
          break;
        }
      }
    } catch {
      // No agents dir
    }
  }

  if (!activeTask) return allow();
  const leases = Array.isArray(activeTask.leases) ? activeTask.leases : [];

  let normRel;
  try {
    normRel = normalizeLeasePath(rel);
  } catch {
    return deny(`Path ${rel} is outside assigned lease [${leases.join(', ')}]`);
  }

  // Allow task artifact directory writes
  if (normRel.startsWith(`.swarmz/artifacts/${activeTask.id}/`)) {
    return allow();
  }

  const matched = leases.some((pattern) => {
    try {
      return matchesLease(normRel, pattern);
    } catch {
      return false;
    }
  });
  if (!matched) {
    return deny(`Path ${normRel} is outside assigned lease [${leases.join(', ')}]`);
  }

  return allow();
}

main().catch(() => allow());
