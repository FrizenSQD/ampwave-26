import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { DIST_DIR, buildProject, rewriteTsSpecifiers } from '../scripts/build.mjs';
import { createStaticServer } from '../scripts/serve.mjs';

describe('Zero-Dependency TypeScript Build & Dist Verification', () => {
  it('rewrites single-line, multi-line, and re-export relative .ts specifiers to .js', () => {
    const sample = [
      `import { clampDb } from './core/equalizer.ts';`,
      `import {\n  PlaylistManager,\n  parseM3U,\n} from '../core/playlist.ts';`,
      `export { SKINS } from './skins.ts';`,
      `const note = "keep literal './file.ts' untouched";`,
    ].join('\n');

    const rewritten = rewriteTsSpecifiers(sample);
    assert.ok(rewritten.includes(`from './core/equalizer.js';`));
    assert.ok(rewritten.includes(`from '../core/playlist.js';`));
    assert.ok(rewritten.includes(`from './skins.js';`));
    assert.ok(rewritten.includes(`"keep literal './file.ts' untouched"`));
  });

  it('compiles all TypeScript modules and copies static assets cleanly into dist/', () => {
    const summary = buildProject({ silent: true });

    assert.equal(summary.compiledJsFiles.length, 8);
    assert.ok(summary.staticFiles >= 5);
    assert.ok(summary.checkedJsFiles.length >= 8);
    assert.ok(summary.totalBytes > 50_000);

    const expectedPaths = [
      'index.html',
      'styles.css',
      'manifest.webmanifest',
      'icon.svg',
      'sw.js',
      path.join('js', 'app.js'),
      path.join('js', 'core', 'audioEngine.js'),
      path.join('js', 'core', 'equalizer.js'),
      path.join('js', 'core', 'playlist.js'),
      path.join('js', 'core', 'skins.js'),
      path.join('js', 'core', 'synthDemo.js'),
      path.join('js', 'core', 'visualizer.js'),
    ];

    for (const rel of expectedPaths) {
      const full = path.join(DIST_DIR, rel);
      assert.ok(fs.existsSync(full), `Expected built artifact: ${rel}`);
      assert.ok(fs.statSync(full).size > 0, `Built artifact must be non-empty: ${rel}`);
    }

    // Verify every compiled JS file passes `node --check` and has zero leftover .ts import specifiers
    for (const jsFile of summary.compiledJsFiles) {
      execFileSync(process.execPath, ['--check', jsFile], { stdio: 'pipe' });
      const content = fs.readFileSync(jsFile, 'utf8');
      assert.ok(
        !/\b(?:import|export)\s+[^'"]*?from\s+['"]\.\.?\/[^'"]+\.ts['"]/.test(content),
        `Found unrewritten .ts import in ${jsFile}`,
      );
    }
  });

  it('loads compiled dist/js/core/*.js ES modules natively in Node with zero runtime/import errors', async () => {
    const cacheBust = `?t=${Date.now()}`;
    const eqMod = await import(`${pathToFileURL(path.join(DIST_DIR, 'js', 'core', 'equalizer.js')).href}${cacheBust}`);
    const plMod = await import(`${pathToFileURL(path.join(DIST_DIR, 'js', 'core', 'playlist.js')).href}${cacheBust}`);
    const skinMod = await import(`${pathToFileURL(path.join(DIST_DIR, 'js', 'core', 'skins.js')).href}${cacheBust}`);
    const synthMod = await import(`${pathToFileURL(path.join(DIST_DIR, 'js', 'core', 'synthDemo.js')).href}${cacheBust}`);
    const vizMod = await import(`${pathToFileURL(path.join(DIST_DIR, 'js', 'core', 'visualizer.js')).href}${cacheBust}`);
    const engineMod = await import(`${pathToFileURL(path.join(DIST_DIR, 'js', 'core', 'audioEngine.js')).href}${cacheBust}`);

    assert.equal(eqMod.EQ_BAND_FREQUENCIES.length, 10);
    assert.equal(eqMod.dbToLinearGain(0), 1);
    assert.equal(plMod.formatDuration(125), '02:05');
    assert.equal(skinMod.SKINS.length, 3);
    assert.equal(synthMod.getDemoPlaylistTracks().length, 3);
    assert.equal(vizMod.VISUALIZER_MODES.length, 4);
    assert.equal(typeof engineMod.AudioEngine, 'function');

    const engine = new engineMod.AudioEngine();
    assert.equal(engine.getStatus(), 'stopped');
    assert.equal(engine.getVolume(), 0.82);
  });

  it('serves built dist/ over HTTP with proper MIME types, HEAD support, and traversal protection', async () => {
    const server = createStaticServer(DIST_DIR);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const indexRes = await fetch(`${baseUrl}/`);
      assert.equal(indexRes.status, 200);
      assert.match(indexRes.headers.get('content-type') ?? '', /text\/html/);
      const html = await indexRes.text();
      assert.ok(html.includes('AMPWAVE 26'));
      assert.ok(html.includes('./js/app.js'));

      const appJsRes = await fetch(`${baseUrl}/js/app.js`);
      assert.equal(appJsRes.status, 200);
      assert.match(appJsRes.headers.get('content-type') ?? '', /text\/javascript/);
      assert.equal(appJsRes.headers.get('x-content-type-options'), 'nosniff');

      const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
      assert.equal(manifestRes.status, 200);
      assert.match(manifestRes.headers.get('content-type') ?? '', /application\/manifest\+json/);

      const headRes = await fetch(`${baseUrl}/styles.css`, { method: 'HEAD' });
      assert.equal(headRes.status, 200);
      assert.ok(Number(headRes.headers.get('content-length')) > 1000);

      const notFoundRes = await fetch(`${baseUrl}/does-not-exist.mp3`);
      assert.equal(notFoundRes.status, 404);

      const methodNotAllowedRes = await fetch(`${baseUrl}/`, { method: 'POST' });
      assert.equal(methodNotAllowedRes.status, 405);

      const traversalRes = await fetch(`${baseUrl}/..%2F..%2Fpackage.json`);
      assert.ok(traversalRes.status === 403 || traversalRes.status === 404);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });
});
