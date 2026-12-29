const QUOTA_ERROR_RE =
  /\b429\b|rate[\s._-]*limit|quota[\s._-]*exceed|insufficient_quota|resource_exhausted/i;

export function validateAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') {
    throw new Error('Adapter must be an object');
  }
  if (typeof adapter.id !== 'string' || adapter.id.trim().length === 0) {
    throw new Error('Adapter must have a non-empty string id');
  }
  for (const fnName of ['spawnWorker', 'pollWorker', 'stopWorker', 'getAttachCommand']) {
    if (typeof adapter[fnName] !== 'function') {
      throw new Error(`Adapter "${adapter.id}" is missing required method ${fnName}()`);
    }
  }
  return adapter;
}

export function validateDriver(driver) {
  if (!driver || typeof driver !== 'object') {
    throw new Error('Driver must be an object');
  }
  if (typeof driver.id !== 'string' || driver.id.trim().length === 0) {
    throw new Error('Driver must have a non-empty string id');
  }
  if (typeof driver.binary !== 'string' || driver.binary.trim().length === 0) {
    throw new Error(`Driver "${driver.id}" must have a non-empty binary name`);
  }
  if (typeof driver.supportsStreamJson !== 'boolean') {
    throw new Error(`Driver "${driver.id}" must declare boolean supportsStreamJson`);
  }
  for (const fnName of ['buildArgs', 'parseLine', 'extractUsage']) {
    if (typeof driver[fnName] !== 'function') {
      throw new Error(`Driver "${driver.id}" is missing required method ${fnName}()`);
    }
  }
  return driver;
}

export function createNormalizedEvent({
  type,
  actor,
  taskId = null,
  refs = [],
  provenance = 'system',
  data = {},
} = {}) {
  return {
    type,
    actor,
    task_id: taskId,
    refs: Array.isArray(refs) ? [...refs] : [],
    provenance,
    data: data && typeof data === 'object' && !Array.isArray(data) ? data : {},
  };
}

function toNonNegativeInt(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.round(val);
  }
  return 0;
}

function toOptionalCost(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return val;
  }
  return null;
}

export function normalizeUsage(raw = {}) {
  if (!raw || typeof raw !== 'object') {
    return {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cost_usd: null,
      steps: 0,
      telemetry_mode: 'steps_only',
    };
  }

  const input_tokens = toNonNegativeInt(raw.input_tokens);
  const output_tokens = toNonNegativeInt(raw.output_tokens);
  const cache_read_tokens = toNonNegativeInt(raw.cache_read_tokens);
  const cost_usd = toOptionalCost(raw.cost_usd);
  const steps = toNonNegativeInt(raw.steps);

  const hasTokens = input_tokens > 0 || output_tokens > 0 || cache_read_tokens > 0;
  let telemetry_mode = 'steps_only';
  if (hasTokens && cost_usd !== null) {
    telemetry_mode = 'tokens_and_cost';
  } else if (hasTokens) {
    telemetry_mode = 'tokens_only';
  }

  return {
    input_tokens,
    output_tokens,
    cache_read_tokens,
    cost_usd,
    steps,
    telemetry_mode,
  };
}

export function detectQuotaError(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  return QUOTA_ERROR_RE.test(text);
}
