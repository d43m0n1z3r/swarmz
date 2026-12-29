import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const TOKEN_FILENAME = 'daemon.token';

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export async function ensureTokenFile(swarmzDir, { rotate = false } = {}) {
  await fs.promises.mkdir(swarmzDir, { recursive: true });
  const tokenPath = path.join(swarmzDir, TOKEN_FILENAME);

  if (!rotate) {
    try {
      const raw = (await fs.promises.readFile(tokenPath, 'utf8')).trim();
      if (/^[0-9a-f]{64}$/.test(raw)) {
        try {
          const stat = await fs.promises.stat(tokenPath);
          if ((stat.mode & 0o077) !== 0) {
            await fs.promises.chmod(tokenPath, 0o600);
          }
        } catch {
          // Filesystem may ignore POSIX chmod bits
        }
        return { token: raw, tokenPath, created: false };
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  const token = generateSessionToken();
  const tmpPath = path.join(
    swarmzDir,
    `.${TOKEN_FILENAME}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`,
  );
  let handle;
  try {
    handle = await fs.promises.open(tmpPath, 'w', 0o600);
    await handle.writeFile(`${token}\n`, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.promises.chmod(tmpPath, 0o600).catch(() => {});
    await fs.promises.rename(tmpPath, tokenPath);
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }

  return { token, tokenPath, created: true };
}

export function constantTimeTokenEqual(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string') return false;
  if (candidate.length === 0 || expected.length === 0) return false;
  const bufA = Buffer.from(candidate, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractBearerToken(req, { allowWsSubprotocol = false } = {}) {
  const authHeader = req?.headers?.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
    if (match && match[1]) return match[1].trim();
  }

  if (allowWsSubprotocol) {
    const protoHeader = req?.headers?.['sec-websocket-protocol'];
    if (typeof protoHeader === 'string') {
      const parts = protoHeader.split(',').map((s) => s.trim());
      for (const part of parts) {
        if (part.startsWith('swarmz.bearer.')) {
          const tok = part.slice('swarmz.bearer.'.length).trim();
          if (tok.length > 0) return tok;
        }
      }
    }
  }

  return null;
}

export function normalizeHostValue(hostHeader) {
  if (typeof hostHeader !== 'string') return null;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed || trimmed.endsWith('.')) return null;
  return trimmed;
}

export function validateHostHeader(hostHeader, allowedHosts) {
  const normalized = normalizeHostValue(hostHeader);
  if (!normalized) {
    return { ok: false, reason: 'missing_or_invalid_host' };
  }
  if (allowedHosts.has(normalized)) {
    return { ok: true };
  }
  return { ok: false, reason: 'forbidden_host' };
}

export function validateOriginHeader(
  originHeader,
  allowedOrigins,
  { requireOrigin = false } = {},
) {
  if (originHeader === undefined || originHeader === null || originHeader === '') {
    if (originHeader === 'null') {
      return { ok: false, reason: 'null_origin_forbidden' };
    }
    if (requireOrigin) {
      return { ok: false, reason: 'missing_origin' };
    }
    return { ok: true };
  }

  const trimmed = String(originHeader).trim().toLowerCase();
  if (trimmed === 'null') {
    return { ok: false, reason: 'null_origin_forbidden' };
  }
  if (allowedOrigins.has(trimmed)) {
    return { ok: true };
  }
  return { ok: false, reason: 'forbidden_origin' };
}

export function authorizeRequest(
  req,
  {
    token,
    allowedHosts,
    allowedOrigins,
    requireAuth = true,
    requireOrigin = false,
    allowWsSubprotocol = false,
  } = {},
) {
  const hostCheck = validateHostHeader(req?.headers?.host, allowedHosts);
  if (!hostCheck.ok) {
    return {
      ok: false,
      status: 403,
      code: hostCheck.reason,
      message: 'Host header is not permitted.',
    };
  }

  const originCheck = validateOriginHeader(req?.headers?.origin, allowedOrigins, {
    requireOrigin,
  });
  if (!originCheck.ok) {
    return {
      ok: false,
      status: 403,
      code: originCheck.reason,
      message: 'Origin header is not permitted.',
    };
  }

  if (requireAuth) {
    const candidate = extractBearerToken(req, { allowWsSubprotocol });
    if (!candidate || !constantTimeTokenEqual(candidate, token)) {
      return {
        ok: false,
        status: 401,
        code: 'unauthorized',
        message: 'Missing or invalid Bearer token.',
      };
    }
  }

  return { ok: true };
}
