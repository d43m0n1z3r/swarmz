import { detectQuotaError, normalizeUsage } from '../base.mjs';

export const opencodeDriver = {
  id: 'opencode',
  binary: 'opencode',
  supportsStreamJson: true,
  usageMode: 'delta',

  buildArgs({ prompt, model, extraArgs = [] } = {}) {
    const args = ['run', '--format', 'json'];
    if (model) args.push('--model', model);
    if (Array.isArray(extraArgs) && extraArgs.length > 0) args.push(...extraArgs);
    if (prompt) args.push(prompt);
    return args;
  },

  extractUsage(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    const part = parsed.part ?? parsed;
    const tokens = part.tokens ?? parsed.tokens ?? null;
    const hasCost = typeof part.cost === 'number' || typeof parsed.cost === 'number';
    if (!tokens && !hasCost) return null;

    return normalizeUsage({
      input_tokens: tokens?.input ?? 0,
      output_tokens: tokens?.output ?? 0,
      cache_read_tokens: tokens?.cache?.read ?? 0,
      cost_usd:
        typeof part.cost === 'number'
          ? part.cost
          : typeof parsed.cost === 'number'
            ? parsed.cost
            : null,
      steps: 1,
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

    const sessionId = parsed.sessionID ?? parsed.session_id ?? null;
    const usage = this.extractUsage(parsed);
    const type = parsed.type ?? '';
    const part = parsed.part ?? {};

    if (type === 'step_start') {
      return {
        kind: 'init',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'text') {
      const text = part.text ?? parsed.text ?? '';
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
      const state = part.state ?? {};
      const toolName = part.tool ?? parsed.tool ?? 'tool_use';
      const inputPath = state.input?.path ?? state.input?.filePath ?? null;
      return {
        kind: 'tool_step',
        tool: toolName,
        summary: state.title ?? `${toolName}${inputPath ? ` ${inputPath}` : ''}`,
        path: inputPath,
        ok: state.status !== 'error',
        usage,
        usageScope: 'delta',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'step_finish') {
      return {
        kind: 'result',
        text: part.reason ?? '',
        ok: true,
        usage,
        usageScope: 'delta',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'error') {
      const msg = parsed.error?.data?.message ?? parsed.error?.message ?? parsed.message ?? JSON.stringify(parsed);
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

export default opencodeDriver;
