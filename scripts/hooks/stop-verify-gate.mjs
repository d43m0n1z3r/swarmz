import fs from 'node:fs';
import path from 'node:path';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
}

function cont(reason) {
  process.stdout.write(JSON.stringify({ decision: 'continue', reason }) + '\n');
}

async function main() {
  let payload;
  try {
    const raw = await readStdin();
    if (!raw.trim()) return allow();
    payload = JSON.parse(raw);
  } catch {
    process.stderr.write('stop-verify-gate: invalid stdin JSON\n');
    return allow();
  }

  // CRITICAL loop guard: never re-emit "continue" inside an active hook continuation
  if (payload?.continuationActive === true) {
    return allow();
  }

  if (payload?.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL') {
    return allow();
  }

  const cwd = payload?.cwd || process.cwd();
  const swarmzDir = path.join(cwd, '.swarmz');
  const manifestPath = path.join(swarmzDir, 'manifest.json');
  const tasksPath = path.join(swarmzDir, 'tasks.json');

  let manifest;
  let tasksDoc;
  try {
    manifest = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8'));
    tasksDoc = JSON.parse(await fs.promises.readFile(tasksPath, 'utf8'));
  } catch {
    return allow();
  }

  if (!manifest || manifest.status !== 'running') {
    return allow();
  }

  const tasks = Array.isArray(tasksDoc?.tasks) ? tasksDoc.tasks : [];
  const agentName = process.env.SWARMZ_AGENT || null;
  const convId = payload?.conversationId || null;

  let activeTask = null;
  if (agentName) {
    activeTask = tasks.find((t) => t.owner === agentName && t.status === 'running') ?? null;
  } else if (convId) {
    try {
      const agentsDir = path.join(swarmzDir, 'agents');
      for (const entry of await fs.promises.readdir(agentsDir)) {
        if (!entry.endsWith('.json')) continue;
        const ag = JSON.parse(await fs.promises.readFile(path.join(agentsDir, entry), 'utf8'));
        if (ag?.handle?.conversation_id === convId) {
          activeTask = tasks.find((t) => t.owner === ag.name && t.status === 'running') ?? null;
          break;
        }
      }
    } catch {
      // No agents dir
    }
  } else {
    activeTask = tasks.find((t) => t.status === 'running') ?? null;
  }

  if (!activeTask) return allow();
  const cmd = activeTask.verification?.command;
  if (!cmd) return allow();
  const exitCode = activeTask.verification?.last_exit_code;
  const attempts = activeTask.attempts ?? 0;
  const maxAttempts = activeTask.max_attempts ?? 2;

  if (exitCode === 0 || attempts >= maxAttempts) {
    return allow();
  }

  return cont(
    `Task ${activeTask.id} has not passed verification check: ${cmd}. Run verification and emit artifact before stopping.`,
  );
}

main().catch(() => allow());
