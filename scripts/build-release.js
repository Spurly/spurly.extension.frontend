#!/usr/bin/env node
/**
 * Build a Chrome Web Store release package.
 *
 * Run with: npm run build:release
 *
 * Deliberately does NOT touch dist/ — that's the unpacked build you have
 * loaded in Chrome for development, and overwriting it with a
 * production-configured bundle makes local debugging silently talk to the
 * live API. Everything here goes to release/.
 *
 * What it does that a plain `npm run build` doesn't:
 *
 *   1. Reads .env.production, so the production API URL is inlined rather than
 *      the localhost one from your local .env. Shipping a localhost URL is the
 *      single easiest way to publish a completely broken extension.
 *   2. Strips localhost / 127.0.0.1 from the bridge content script's matches.
 *      A published extension has no business running on your dev machine's
 *      local servers, and reviewers ask about it.
 *   3. Verifies the result before zipping, and refuses to package if any check
 *      fails — a bad upload costs a review cycle.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = 'release';
const OUT_PATH = path.join(ROOT, OUT_DIR);

/** Hosts that must never appear in a published manifest. */
const DEV_ONLY_MATCH = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;

const log = (msg) => console.log(msg);
const fail = (msg) => {
  console.error(`\n  FAILED: ${msg}\n`);
  process.exit(1);
};

function rmrf(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

/**
 * Files that must never reach the package.
 *
 * .DS_Store is macOS directory metadata — it's pure junk in a shipped
 * extension, and it discloses the folder's contents and layout.
 */
const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (JUNK.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dest);
    else fs.copyFileSync(src, dest);
  }
}

// ── 1. Preconditions ───────────────────────────────────────────────────────
if (!fs.existsSync(path.join(ROOT, '.env.production'))) {
  fail('.env.production is missing — the release would inline the localhost API URL.');
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
log(`\n=== Spurly release build — v${manifest.version} ===\n`);

// ── 2. Bundle ──────────────────────────────────────────────────────────────
rmrf(OUT_PATH);
log('Bundling with production env...');
execFileSync('npx', ['webpack'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, SPURLY_ENV: 'production', SPURLY_OUT_DIR: OUT_DIR },
});

// ── 3. Static assets ───────────────────────────────────────────────────────
fs.copyFileSync(
  path.join(ROOT, 'src/sidepanel/sidepanel.html'),
  path.join(OUT_PATH, 'sidepanel.html'),
);
copyDir(path.join(ROOT, 'public'), path.join(OUT_PATH, 'public'));

// ── 4. Production manifest ─────────────────────────────────────────────────
// Generated from the source manifest rather than kept as a second file, so the
// two can't drift as permissions and scripts change.
let strippedMatches = 0;
manifest.content_scripts = (manifest.content_scripts || []).map((script) => {
  const kept = (script.matches || []).filter((m) => !DEV_ONLY_MATCH.test(m));
  strippedMatches += (script.matches || []).length - kept.length;
  return { ...script, matches: kept };
});

// A content script left with no matches would be a manifest error.
const empty = manifest.content_scripts.find((s) => s.matches.length === 0);
if (empty) fail(`A content script has no matches left after stripping dev hosts: ${empty.js}`);

fs.writeFileSync(
  path.join(OUT_PATH, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
log(`\nStripped ${strippedMatches} dev-only content-script match(es).`);

// ── 5. Verify before packaging ─────────────────────────────────────────────
log('\nVerifying...');
const problems = [];

const bundles = fs
  .readdirSync(OUT_PATH)
  .filter((f) => f.endsWith('.js'))
  .map((f) => path.join(OUT_PATH, f));

const allCode = bundles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

if (/https?:\/\/(localhost|127\.0\.0\.1)/.test(allCode)) {
  problems.push('a localhost URL is baked into the bundles');
}
if (!allCode.includes('https://api.getspurly.com')) {
  problems.push('the production API URL is missing from the bundles');
}

// Chrome rejects the whole package for a single underscore-prefixed name.
// Also catch OS junk that slipped past the copy filter.
const reserved = [];
const junkFound = [];
(function scan(dir, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relPath = path.join(rel, entry.name);
    if (entry.name.startsWith('_')) reserved.push(relPath);
    if (JUNK.has(entry.name)) junkFound.push(relPath);
    if (entry.isDirectory()) scan(path.join(dir, entry.name), relPath);
  }
})(OUT_PATH);
if (reserved.length > 0) {
  problems.push(`reserved "_"-prefixed name(s): ${reserved.join(', ')}`);
}
if (junkFound.length > 0) {
  problems.push(`OS junk file(s): ${junkFound.join(', ')}`);
}

if (fs.readdirSync(OUT_PATH).some((f) => f.endsWith('.map'))) {
  problems.push('source maps are present');
}

for (const required of ['background.js', 'content.js', 'bridge.js', 'sidepanel.js', 'sidepanel.html', 'manifest.json']) {
  if (!fs.existsSync(path.join(OUT_PATH, required))) problems.push(`missing ${required}`);
}

for (const [size, icon] of Object.entries(manifest.icons || {})) {
  if (!fs.existsSync(path.join(OUT_PATH, icon))) problems.push(`missing ${size}px icon: ${icon}`);
}

if (problems.length > 0) {
  problems.forEach((p) => console.error(`  ✗ ${p}`));
  fail('release package is not shippable');
}
log('  ✓ production API URL inlined, no localhost');
log('  ✓ no reserved filenames, no OS junk, no source maps');
log('  ✓ all entry points and icons present');

// Not fatal, but worth surfacing: the store has a
// package size limit and oversized art is the usual cause.
const heavy = [];
(function weigh(dir, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relPath = path.join(rel, entry.name);
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) weigh(full, relPath);
    else {
      const kb = fs.statSync(full).size / 1024;
      if (kb > 200) heavy.push(`${relPath} (${kb.toFixed(0)} KB)`);
    }
  }
})(OUT_PATH);
if (heavy.length > 0) {
  log(`\n  note: large asset(s) — ${heavy.join(', ')}`);
}

// ── 6. Package ─────────────────────────────────────────────────────────────
const zipName = `spurly-${manifest.version}.zip`;
const zipPath = path.join(ROOT, zipName);
fs.rmSync(zipPath, { force: true });
// -r recurse, -q quiet, -X drop macOS extended attributes (__MACOSX entries
// use a reserved underscore prefix and get the upload rejected).
execFileSync('zip', ['-r', '-q', '-X', zipPath, '.'], { cwd: OUT_PATH });

const kb = (fs.statSync(zipPath).size / 1024).toFixed(1);
log(`\n=== Packaged: ${zipName} (${kb} KB) ===`);
log(`Upload at https://chrome.google.com/webstore/devconsole\n`);
