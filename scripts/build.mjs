import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const SRC_DIR = path.join(ROOT_DIR, 'src');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');

/**
 * Rewrite relative .ts import/export specifiers to .js for browser ES modules.
 */
export function rewriteTsSpecifiers(jsCode) {
  return jsCode.replace(
    /(\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?)(['"])(\.\.?\/[^'"]+?)\.ts(\2)/g,
    '$1$2$3.js$4',
  );
}

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

export function buildProject({ silent = false } = {}) {
  const startedAt = Date.now();

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // 1. Copy static files from public/ -> dist/
  const publicFiles = walkFiles(PUBLIC_DIR);
  for (const srcPath of publicFiles) {
    const rel = path.relative(PUBLIC_DIR, srcPath);
    const outPath = path.join(DIST_DIR, rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.copyFileSync(srcPath, outPath);
  }

  // 2. Compile TypeScript files from src/**/*.ts -> dist/js/**/*.js
  const tsFiles = walkFiles(SRC_DIR).filter((file) => file.endsWith('.ts'));
  const compiledJsFiles = [];

  for (const tsPath of tsFiles) {
    const rel = path.relative(SRC_DIR, tsPath);
    const outRel = rel.replace(/\.ts$/, '.js');
    const outPath = path.join(DIST_DIR, 'js', outRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    const source = fs.readFileSync(tsPath, 'utf8');
    const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
    const browserReady = rewriteTsSpecifiers(stripped);

    fs.writeFileSync(outPath, browserReady, 'utf8');
    compiledJsFiles.push(outPath);
  }

  // 3. Syntax-check EVERY generated JavaScript file in dist/ via `node --check`
  const allDistJsFiles = walkFiles(DIST_DIR).filter((file) => file.endsWith('.js'));
  for (const jsPath of allDistJsFiles) {
    execFileSync(process.execPath, ['--check', jsPath], { stdio: 'pipe' });
  }

  // 4. Calculate total dist size
  const allDistFiles = walkFiles(DIST_DIR);
  const totalBytes = allDistFiles.reduce((sum, file) => sum + fs.statSync(file).size, 0);
  const elapsedMs = Date.now() - startedAt;

  if (!silent) {
    console.log(
      `[ampwave-26] Built dist/ in ${elapsedMs}ms — ${compiledJsFiles.length} TS modules compiled, ${publicFiles.length} static assets copied, ${allDistJsFiles.length} JS files verified with node --check (${(totalBytes / 1024).toFixed(1)} KB total).`,
    );
  }

  return {
    distDir: DIST_DIR,
    compiledJsFiles,
    staticFiles: publicFiles.length,
    checkedJsFiles: allDistJsFiles,
    totalBytes,
    elapsedMs,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  buildProject();
}
