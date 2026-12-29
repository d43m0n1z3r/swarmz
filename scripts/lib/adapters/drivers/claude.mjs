import { detectQuotaError, normalizeUsage } from '../base.mjs';

function extractTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
}

export const claudeDriver = {
  id: 'claude',
  binary: 'claude',
  supportsStreamJson: true,
  usageMode: 'cumulative',

  buildArgs({ prompt, model, extraArgs = [] } = {}) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose'];
    if (model) args.push('--model', model);
    if (Array.isArray(extraArgs) && extraArgs.length > 0) args.push(...extraArgs);
    if (prompt) args.push(prompt);
    return args;
  },

  extractUsage(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    const rawUsage = parsed.usage ?? parsed.message?.usage ?? null;
    const hasCost = typeof parsed.total_cost_usd === 'number' || typeof parsed.cost_usd === 'number';
    if (!rawUsage && !hasCost) return null;

    return normalizeUsage({
      input_tokens: rawUsage?.input_tokens ?? 0,
      output_tokens: rawUsage?.output_tokens ?? 0,
      cache_read_tokens: rawUsage?.cache_read_input_tokens ?? rawUsage?.cache_read_tokens ?? 0,
      cost_usd:
        typeof parsed.total_cost_usd === 'number'
          ? parsed.total_cost_usd
          : typeof parsed.cost_usd === 'number'
            ? parsed.cost_usd
            : null,
      steps: parsed.num_turns ?? 1,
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

    if (type === 'assistant') {
      const content = parsed.message?.content;
      const toolBlocks = Array.isArray(content)
        ? content.filter((b) => b?.type === 'tool_use')
        : [];
      if (toolBlocks.length > 0) {
        const first = toolBlocks[0];
        return {
          kind: 'tool_step',
          tool: first.name ?? 'tool_use',
          summary: `${first.name ?? 'tool_use'}${first.input?.path ? ` ${first.input.path}` : ''}`,
          path: first.input?.path ?? first.input?.file_path ?? null,
          ok: true,
          usage,
          usageScope: 'delta',
          sessionId,
          raw: parsed,
        };
      }
      const text = extractTextFromContent(content);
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
        tool: parsed.name ?? parsed.tool ?? 'tool_use',
        summary: parsed.summary ?? `${parsed.name ?? 'tool_use'}`,
        path: parsed.input?.path ?? parsed.path ?? null,
        ok: true,
        usage,
        usageScope: 'delta',
        sessionId,
        raw: parsed,
      };
    }

    if (type === 'tool_result') {
      const text = typeof parsed.content === 'string' ? parsed.content : JSON.stringify(parsed.content ?? '');
      return {
        kind: 'tool_step',
        tool: parsed.name ?? 'tool_result',
        summary: parsed.is_error ? 'tool_result error' : 'tool_result ok',
        ok: !parsed.is_error,
        usage,
        usageScope: 'delta',
        sessionId,
        isQuotaError: Boolean(parsed.is_error && detectQuotaError(text)),
        raw: parsed,
      };
    }

    if (type === 'result') {
      const text = typeof parsed.result === 'string' ? parsed.result : '';
      const isErr = Boolean(parsed.is_error);
      return {
        kind: 'result',
        text,
        ok: !isErr,
        usage,
        usageScope: 'cumulative',
        sessionId,
        isQuotaError: isErr && detectQuotaError(text),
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

export default claudeDriver;
