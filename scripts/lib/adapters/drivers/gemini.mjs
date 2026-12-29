import { detectQuotaError, normalizeUsage } from '../base.mjs';

export const geminiDriver = {
  id: 'gemini',
  binary: 'gemini',
  supportsStreamJson: true,
  usageMode: 'cumulative',

  buildArgs({ prompt, model, extraArgs = [] } = {}) {
    const args = ['--output-format', 'stream-json'];
    if (model) args.push('-m', model);
    if (Array.isArray(extraArgs) && extraArgs.length > 0) args.push(...extraArgs);
    if (prompt) args.push('-p', prompt);
    return args;
  },

  extractUsage(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    const stats = parsed.stats ?? parsed.usage ?? null;
    if (!stats) return null;

    return normalizeUsage({
      input_tokens: stats.input_tokens ?? stats.prompt_tokens ?? 0,
      output_tokens: stats.output_tokens ?? stats.candidates_tokens ?? 0,
      cache_read_tokens: stats.cached ?? stats.cache_read_tokens ?? 0,
      cost_usd: typeof stats.cost_usd === 'number' ? stats.cost_usd : null,
      steps: stats.tool_calls ?? stats.steps ?? 1,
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

    const sessionId = parsed.session_id ?? null;
    const usage = this.extractUsage(parsed);
    const type = parsed.type ?? '';

    if (type === 'init') {
      return {
        kind: 'init',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'message') {
      const text = typeof parsed.content === 'string' ? parsed.content : '';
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

    if (type === 'tool_use') {
      return {
        kind: 'tool_step',
        tool: parsed.tool_name ?? parsed.name ?? 'tool_use',
        summary: `${parsed.tool_name ?? parsed.name ?? 'tool_use'}${parsed.parameters?.path ? ` ${parsed.parameters.path}` : ''}`,
        path: parsed.parameters?.path ?? parsed.parameters?.file_path ?? null,
        ok: true,
        usage,
        usageScope: 'delta',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'tool_result') {
      const output = typeof parsed.output === 'string' ? parsed.output : '';
      const ok = parsed.status !== 'error';
      return {
        kind: 'tool_step',
        tool: parsed.tool_name ?? 'tool_result',
        summary: ok ? 'tool_result ok' : 'tool_result error',
        ok,
        usage,
        usageScope: 'delta',
        sessionId,
        isQuotaError: !ok && detectQuotaError(output),
        raw: parsed,
      };
    }

    if (type === 'result') {
      const ok = parsed.status !== 'error';
      const text = typeof parsed.response === 'string' ? parsed.response : '';
      return {
        kind: 'result',
        text,
        ok,
        usage,
        usageScope: 'cumulative',
        sessionId,
        isQuotaError: !ok && detectQuotaError(parsed.error?.message ?? text),
        raw: parsed,
      };
    }

    if (type === 'error') {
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

export default geminiDriver;
