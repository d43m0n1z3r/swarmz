import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import type { NarratorPayload } from './types';

export const NARRATOR_MAX_BYTES = 65536;
export const NARRATOR_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

export interface SanitizedCard {
  id: string;
  kind: 'status' | 'progress' | 'risk' | 'finding' | 'handoff';
  severity: 'info' | 'warning' | 'danger';
  state: 'queued' | 'running' | 'waiting' | 'blocked' | 'done';
  title: string;
  body: string;
  refs: number[];
  unverified: boolean;
  uncited: boolean;
  action?:
    | { type: 'file'; path: string }
    | { type: 'url'; url: string }
    | { type: 'seq'; seq: number };
}

export interface SanitizedNarratorView {
  title: string;
  summary: string;
  cards: SanitizedCard[];
  warnings: string[];
}

export interface NarratorGateState {
  lastParentInputAt: number;
  lastAcceptedAt: number;
  pendingTimer: number | null;
}

const VALID_KINDS = new Set(['status', 'progress', 'risk', 'finding', 'handoff']);
const VALID_SEVERITIES = new Set(['info', 'warning', 'danger']);
const VALID_STATES = new Set(['queued', 'running', 'waiting', 'blocked', 'done']);

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeRelativeFilePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (!trimmed || trimmed.includes('\0') || trimmed.startsWith('/')) return null;
  if (/^[a-zA-Z]:/.test(trimmed)) return null;
  const segs = trimmed.split('/');
  if (segs.some((s) => s === '..')) return null;
  return segs.filter((s) => s && s !== '.').join('/');
}

function sanitizeUrl(raw: unknown, allowedHosts: string[]): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return null;
    const hostOk = u.hostname === 'docs.google.com' || allowedHosts.includes(u.hostname);
    return hostOk ? u.toString() : null;
  } catch {
    return null;
  }
}

export function sanitizeView(
  rawJson: string | null,
  context: {
    validSeqs: Set<number>;
    verifiedTaskIds: Set<string>;
    repoRoot?: string;
    allowedHosts?: string[];
  },
): { view: SanitizedNarratorView | null; error: string | null } {
  if (!rawJson) return { view: null, error: null };

  const byteLen = new TextEncoder().encode(rawJson).length;
  if (byteLen > NARRATOR_MAX_BYTES) {
    return { view: null, error: 'Narrator payload rejected (> 64 KB)' };
  }

  let parsed: Record<string, unknown>;
  try {
    const val = JSON.parse(rawJson);
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      return { view: null, error: 'Invalid narrator JSON object' };
    }
    parsed = val as Record<string, unknown>;
  } catch {
    return { view: null, error: 'Invalid JSON in narrator view' };
  }

  const warnings: string[] = [];
  const rawCards = Array.isArray(parsed.cards) ? parsed.cards : [];
  if (rawCards.length > 24) {
    warnings.push(`Clamped cards from ${rawCards.length} to 24`);
  }

  const allowedHosts = context.allowedHosts ?? [];
  const cards: SanitizedCard[] = [];

  for (let i = 0; i < Math.min(rawCards.length, 24); i++) {
    const c = rawCards[i] as Record<string, unknown>;
    if (!c || typeof c !== 'object') continue;
    const kindRaw = typeof c.kind === 'string' ? c.kind : 'status';
    const severityRaw = typeof c.severity === 'string' ? c.severity : 'info';
    const stateRaw = typeof c.state === 'string' ? c.state : 'running';

    const kind = (VALID_KINDS.has(kindRaw) ? kindRaw : 'status') as SanitizedCard['kind'];
    const severity = (VALID_SEVERITIES.has(severityRaw) ? severityRaw : 'info') as SanitizedCard['severity'];
    const state = (VALID_STATES.has(stateRaw) ? stateRaw : 'running') as SanitizedCard['state'];

    const refs = Array.isArray(c.refs)
      ? c.refs.filter((r): r is number => Number.isInteger(r) && (r as number) > 0)
      : [];
    const hasInvalidRef = refs.some((r) => !context.validSeqs.has(r));
    const uncited = refs.length === 0 || hasInvalidRef;

    const taskId = typeof c.task_id === 'string' ? c.task_id : null;
    const claimsDone = state === 'done' || /\[done\]/i.test(String(c.body ?? ''));
    const unverified = Boolean(claimsDone && (!taskId || !context.verifiedTaskIds.has(taskId)));

    let action: SanitizedCard['action'];
    const rawAction = c.action as Record<string, unknown> | undefined;
    if (rawAction && typeof rawAction === 'object') {
      if (rawAction.type === 'seq' && Number.isInteger(rawAction.seq)) {
        action = { type: 'seq', seq: rawAction.seq as number };
      } else if (rawAction.type === 'file') {
        const safePath = sanitizeRelativeFilePath(rawAction.path);
        if (safePath) action = { type: 'file', path: safePath };
      } else if (rawAction.type === 'url') {
        const safeUrl = sanitizeUrl(rawAction.url, allowedHosts);
        if (safeUrl) action = { type: 'url', url: safeUrl };
      }
    }

    cards.push({
      id: clampString(c.id, 64) || `card-${i}`,
      kind,
      severity,
      state,
      title: clampString(c.title, 120) || 'Update',
      body: clampString(c.body, 500),
      refs: refs.filter((r) => context.validSeqs.has(r)),
      unverified,
      uncited,
      action,
    });
  }

  return {
    view: {
      title: clampString(parsed.title, 120) || 'Narrator Summary',
      summary: clampString(parsed.summary, 600),
      cards,
      warnings,
    },
    error: null,
  };
}

export function buildSandboxedSrcdoc(rawHtml: string, scheme: 'light' | 'dark'): string {
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${NARRATOR_CSP}">`;
  const styleTag = `<style>:root{color-scheme:${scheme};font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}body{margin:8px;background:${scheme === 'dark' ? '#0b0e18' : '#ffffff'};color:${scheme === 'dark' ? '#e6edf3' : '#1f2328'}}</style>`;
  const bridgeScript = `<script>try{window.parent.postMessage({type:'READY'},'*');}catch(e){}</script>`;
  if (/<head[^>]*>/i.test(rawHtml)) {
    return rawHtml.replace(/<head[^>]*>/i, (m) => `${m}${cspTag}${styleTag}`) + bridgeScript;
  }
  return `<!doctype html><html><head>${cspTag}${styleTag}</head><body>${rawHtml}${bridgeScript}</body></html>`;
}

export function isNarratorInboundAllowed(
  event: MessageEvent,
  iframe: HTMLIFrameElement | null,
  state: NarratorGateState,
): boolean {
  if (!iframe || event.source !== iframe.contentWindow) return false;
  const serialized = typeof event.data === 'string' ? event.data : JSON.stringify(event.data ?? '');
  if (serialized.length > 8192) return false;
  const now = Date.now();
  if (now - state.lastAcceptedAt < 250) return false;

  const msgType = (event.data as { type?: string } | null)?.type;
  if (msgType === 'NAVIGATE') {
    const active = typeof navigator !== 'undefined' && navigator.userActivation?.isActive;
    if (!active) return false;
    if (document.activeElement !== iframe) return false;
    if (now - state.lastParentInputAt < 5500) return false;
  }
  return true;
}

export interface NarratorFrameHostProps {
  narrator: NarratorPayload | null;
  scheme: 'light' | 'dark';
  validSeqs: Set<number>;
  verifiedTaskIds: Set<string>;
  onNavigateSeq: (seq: number) => void;
  onOpenFile: (path: string) => void;
}

export function NarratorFrameHost({
  narrator,
  scheme,
  validSeqs,
  verifiedTaskIds,
  onNavigateSeq,
  onOpenFile,
}: NarratorFrameHostProps) {
  const [displayMode, setDisplayMode] = useState<'structured' | 'iframe' | 'hidden'>('structured');
  const [iframeStatus, setIframeStatus] = useState<'loading' | 'ready' | 'timeout'>('loading');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const gateRef = useRef<NarratorGateState>({
    lastParentInputAt: 0,
    lastAcceptedAt: 0,
    pendingTimer: null,
  });

  const sanitized = useMemo(
    () => sanitizeView(narrator?.view_json_raw ?? null, { validSeqs, verifiedTaskIds }),
    [narrator?.view_json_raw, validSeqs, verifiedTaskIds],
  );

  const srcdoc = useMemo(() => {
    if (!narrator?.view_html_raw) return null;
    if (new TextEncoder().encode(narrator.view_html_raw).length > NARRATOR_MAX_BYTES) return null;
    return buildSandboxedSrcdoc(narrator.view_html_raw, scheme);
  }, [narrator?.view_html_raw, scheme]);

  useEffect(() => {
    const markParentInput = () => {
      gateRef.current.lastParentInputAt = Date.now();
    };
    window.addEventListener('keydown', markParentInput, { passive: true });
    window.addEventListener('pointerdown', markParentInput, { passive: true });
    return () => {
      window.removeEventListener('keydown', markParentInput);
      window.removeEventListener('pointerdown', markParentInput);
    };
  }, []);

  useEffect(() => {
    if (displayMode !== 'iframe' || !srcdoc) return;
    setIframeStatus('loading');
    const watchdog = window.setTimeout(() => {
      if (!document.hidden) {
        setIframeStatus((prev) => (prev === 'ready' ? 'ready' : 'timeout'));
      }
    }, 3000);

    const onMessage = (event: MessageEvent) => {
      if (!isNarratorInboundAllowed(event, iframeRef.current, gateRef.current)) return;
      gateRef.current.lastAcceptedAt = Date.now();
      const data = event.data as { type?: string; seq?: number; path?: string };
      if (data?.type === 'READY' || data?.type === 'RENDERED') {
        setIframeStatus('ready');
      } else if (data?.type === 'ERROR') {
        setIframeStatus('timeout');
      } else if (data?.type === 'NAVIGATE') {
        if (gateRef.current.pendingTimer) clearTimeout(gateRef.current.pendingTimer);
        gateRef.current.pendingTimer = window.setTimeout(() => {
          if (typeof data.seq === 'number' && Number.isInteger(data.seq)) {
            onNavigateSeq(data.seq);
          } else if (typeof data.path === 'string') {
            const safe = sanitizeRelativeFilePath(data.path);
            if (safe) onOpenFile(safe);
          }
        }, 100);
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      clearTimeout(watchdog);
      window.removeEventListener('message', onMessage);
    };
  }, [displayMode, srcdoc, onNavigateSeq, onOpenFile]);

  if (!narrator) return null;

  return h(
    'section',
    { className: 'sw-card', 'aria-label': 'Narrator Preview' },
    h(
      'div',
      { className: 'sw-header-row', style: { marginBottom: 8 } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('strong', { style: { fontSize: 12 } }, 'Narrator (AI-generated)'),
        narrator.parse_error
          ? h(
              'span',
              { className: 'sw-pill sw-pill-warning' },
              narrator.parse_error === 'size_limit_exceeded'
                ? 'Narrator payload rejected (> 64 KB)'
                : narrator.parse_error,
            )
          : null,
        sanitized.error
          ? h('span', { className: 'sw-pill sw-pill-warning' }, sanitized.error)
          : null,
      ),
      h(
        'div',
        { style: { display: 'flex', gap: 4 } },
        h(
          'button',
          {
            className: `sw-btn ${displayMode === 'structured' ? 'sw-btn-active' : ''}`,
            onClick: () => setDisplayMode('structured'),
          },
          'Structured View',
        ),
        srcdoc
          ? h(
              'button',
              {
                className: `sw-btn ${displayMode === 'iframe' ? 'sw-btn-active' : ''}`,
                onClick: () => setDisplayMode('iframe'),
              },
              'Narrator Preview',
            )
          : null,
        h(
          'button',
          {
            className: `sw-btn ${displayMode === 'hidden' ? 'sw-btn-active' : ''}`,
            onClick: () => setDisplayMode('hidden'),
          },
          'Hide',
        ),
      ),
    ),
    displayMode === 'iframe' && srcdoc
      ? h(
          'div',
          null,
          iframeStatus === 'timeout'
            ? h(
                'div',
                { className: 'sw-pill sw-pill-warning', style: { marginBottom: 8 } },
                'Sandboxed preview timed out — switch to Structured View',
              )
            : null,
          h('iframe', {
            ref: iframeRef,
            title: 'Sandboxed Narrator Preview',
            sandbox: 'allow-scripts',
            referrerPolicy: 'no-referrer',
            srcDoc: srcdoc,
            style: {
              width: '100%',
              height: 220,
              border: '1px solid var(--sw-border)',
              background: 'var(--sw-bg)',
            },
          }),
        )
      : null,
    displayMode === 'structured' && sanitized.view
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h(
            'div',
            null,
            h('strong', null, sanitized.view.title),
            sanitized.view.summary
              ? h(
                  'p',
                  { style: { margin: '4px 0 0', color: 'var(--sw-muted-fg)' } },
                  sanitized.view.summary,
                )
              : null,
          ),
          h(
            'div',
            { className: 'sw-agent-grid' },
            ...sanitized.view.cards.map((card) =>
              h(
                'div',
                {
                  key: card.id,
                  style: {
                    border: '1px solid var(--sw-border)',
                    borderLeft: '3px solid var(--sw-purple, #8b5cf6)',
                    padding: 8,
                    background: 'var(--sw-secondary)',
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', gap: 4 } },
                  h('strong', { style: { fontSize: 12 } }, card.title),
                  h(
                    'div',
                    { style: { display: 'flex', gap: 4 } },
                    card.unverified
                      ? h('span', { className: 'sw-pill sw-pill-warning' }, 'unverified')
                      : null,
                    card.uncited
                      ? h('span', { className: 'sw-pill sw-pill-warning' }, 'uncited')
                      : null,
                  ),
                ),
                h('p', { style: { margin: '4px 0', fontSize: 12 } }, card.body),
                h(
                  'div',
                  { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
                  ...card.refs.map((seq) =>
                    h(
                      'button',
                      { key: seq, className: 'sw-seq-pill', onClick: () => onNavigateSeq(seq) },
                      `#${seq}`,
                    ),
                  ),
                  card.action?.type === 'file'
                    ? h(
                        'button',
                        {
                          className: 'sw-btn',
                          onClick: () =>
                            onOpenFile((card.action as { type: 'file'; path: string }).path),
                        },
                        card.action.path,
                      )
                    : null,
                ),
              ),
            ),
          ),
        )
      : null,
  );
}
