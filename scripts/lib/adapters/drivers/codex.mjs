import { detectQuotaError, normalizeUsage } from '../base.mjs';

export const codexDriver = {
  id: 'codex',
  binary: 'codex',
  supportsStreamJson: true,
  usageMode: 'delta',

  buildArgs({ prompt, model, cwd, extraArgs = [] } = {}) {
    const args = ['exec', '--json'];
    if (model) args.push('--model', model);
    if (cwd) args.push('--cd', cwd);
    if (Array.isArray(extraArgs) && extraArgs.length > 0) args.push(...extraArgs);
    if (prompt) args.push(prompt);
    return args;
  },

  extractUsage(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    const rawUsage = parsed.usage ?? parsed.turn?.usage ?? null;
    if (!rawUsage) return null;

    return normalizeUsage({
      input_tokens: rawUsage.input_tokens ?? 0,
      output_tokens: rawUsage.output_tokens ?? 0,
      cache_read_tokens: rawUsage.cached_input_tokens ?? rawUsage.cache_read_tokens ?? 0,
      cost_usd: typeof rawUsage.cost_usd === 'number' ? rawUsage.cost_usd : null,
      steps: rawUsage.steps ?? 1,
    });
  },

  parseLine(line) {
    const trimmed = typeof line === 'string' ? line.trim() : '';
    if (!trimmed) return { kind: 'empty' };

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        kind: 'raw_text',
        text: trimmed,
        isQuotaError: detectQuotaError(trimmed),
      };
    }

    const sessionId = parsed.thread_id ?? parsed.session_id ?? null;
    const usage = this.extractUsage(parsed);
    const type = parsed.type ?? '';

    if (type === 'item.completed' || type === 'item.started') {
      const item = parsed.item ?? {};
      const itemType = item.type ?? '';

      if (itemType === 'agent_message') {
        const text = item.text ?? '';
        return {
          kind: 'message',
          text,
          usage,
          usageScope: 'delta',
          sessionId,
          isQuotaError: detectQuotaError(text),
          raw: parsed,
        };
      }

      if (itemType === 'command_execution') {
        return {
          kind: 'tool_step',
          tool: 'command_execution',
          summary: item.command ?? 'command_execution',
          path: null,
          ok: item.exit_code === undefined ? true : item.exit_code === 0,
          usage,
          usageScope: 'delta',
          sessionId,
          isQuotaError: detectQuotaError(item.aggregated_output ?? ''),
          raw: parsed,
        };
      }

      if (itemType === 'file_change') {
        const firstPath = Array.isArray(item.changes) ? item.changes[0]?.path ?? null : null;
        return {
          kind: 'tool_step',
          tool: 'file_change',
          summary: firstPath ? `file_change ${firstPath}` : 'file_change',
          path: firstPath,
          ok: item.status !== 'failed',
          usage,
          usageScope: 'delta',
          sessionId,
          raw: parsed,
        };
      }
    }

    if (type === 'turn.completed') {
      return {
        kind: 'result',
        text: parsed.text ?? '',
        ok: true,
        usage,
        usageScope: 'delta',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'turn.failed' || type === 'error') {
      const msg = parsed.error?.message ?? parsed.message ?? JSON.stringify(parsed);
      return {
        kind: 'error',
        error: msg,
        isQuotaError: detectQuotaError(msg),
        sessionId,
        raw: parsed,
      };
    }

    return {
      kind: 'unknown',
      usage,
      usageScope: 'delta',
      sessionId,
      raw: parsed,
    };
  },
};

export default codexDriver;
