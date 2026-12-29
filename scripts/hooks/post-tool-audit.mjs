import fs from 'node:fs';
import path from 'node:path';
import { appendEvent } from '../lib/state-store.mjs';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function ok() {
  process.stdout.write('{}\n');
}

async function main() {
  let payload;
  try {
    const raw = await readStdin();
    if (!raw.trim()) return ok();
    payload = JSON.parse(raw);
  } catch {
    process.stderr.write('post-tool-audit: invalid stdin JSON\n');
    return ok();
  }

  const cwd = payload?.cwd || process.cwd();
  const manifestPath = path.join(cwd, '.swarmz', 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return ok();
  }

  const toolName = payload?.toolCall?.name ?? 'unknown';
  const args = payload?.toolCall?.args ?? {};
  const targetPath = args.Path ?? args.TargetFile ?? args.path ?? null;
  const actor = process.env.SWARMZ_AGENT || payload?.conversationId || 'agent';
  const summary = `${toolName}${targetPath ? ` ${targetPath}` : ''}`.slice(0, 160);

  try {
    await appendEvent(cwd, {
      type: 'tool_step',
      actor,
      task_id: process.env.SWARMZ_TASK || null,
      refs: [],
      provenance: 'system',
      data: {
        tool: toolName,
        summary,
        ...(targetPath ? { path: String(targetPath).slice(0, 200) } : {}),
        ok: !payload?.error,
      },
    });
  } catch (err) {
    process.stderr.write(`post-tool-audit: ${err?.message ?? String(err)}\n`);
  }

  return ok();
}

main().catch(() => ok());
