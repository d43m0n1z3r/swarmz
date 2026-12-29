import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MCP_DIST_DIR = path.resolve('ui/dist/mcp');
const APP_HTML = path.join(MCP_DIST_DIR, 'app.html');
const MCP_CLIENT_SRC = path.resolve('ui/src/transport/mcp-client.ts');

test('mcp-bundle: app.html exists as single output file under 10 MiB', () => {
  assert.ok(fs.existsSync(APP_HTML), 'ui/dist/mcp/app.html missing — run npm --prefix ui run build:mcp');
  const entries = fs.readdirSync(MCP_DIST_DIR);
  assert.deepEqual(entries, ['app.html'], `expected sole app.html, got ${entries.join(', ')}`);

  const stat = fs.statSync(APP_HTML);
  assert.ok(stat.size > 1000, 'app.html unexpectedly tiny');
  assert.ok(stat.size < 10 * 1024 * 1024, `app.html exceeds 10 MiB (${stat.size} bytes)`);
});

test('mcp-bundle: zero external http(s) script/link/img/css-url loaders', () => {
  const html = fs.readFileSync(APP_HTML, 'utf8');
  assert.equal(/<script[^>]+src=["']https?:\/\//i.test(html), false, 'external script src found');
  assert.equal(/<link[^>]+href=["']https?:\/\//i.test(html), false, 'external link href found');
  assert.equal(/<img[^>]+src=["']https?:\/\//i.test(html), false, 'external img src found');
  assert.equal(/@import\s+url\(["']?https?:/i.test(html), false, 'external CSS @import found');
  assert.equal(/url\(["']?https?:\/\//i.test(html), false, 'external CSS url() found');
});

test('mcp-client: zero localStorage usage and handlers registered before app.connect()', () => {
  const src = fs.readFileSync(MCP_CLIENT_SRC, 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/\blocalStorage\b/.test(code), false, 'mcp-client.ts must not use localStorage');

  const connectMatch = code.match(/\.connect\s*\(\s*\)/);
  assert.ok(connectMatch && connectMatch.index !== undefined, 'expected .connect() call in mcp-client.ts');
  const connectIdx = connectMatch.index;
  for (const handler of ['ontoolinput', 'ontoolresult', 'ontoolcancelled', 'onhostcontextchanged']) {
    const match = code.match(new RegExp(`\\.${handler}\\s*=`));
    assert.ok(
      match && match.index !== undefined && match.index < connectIdx,
      `${handler} must be registered before app.connect()`
    );
  }
});
