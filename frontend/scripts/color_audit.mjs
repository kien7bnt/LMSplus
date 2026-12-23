#!/usr/bin/env node
/**
 * LMS+ Automated Color System & WCAG 2.2 Contrast Audit.
 * Verifies:
 *  1. Zero hardcoded HEX/RGB/RGBA/HSL in frontend/src CSS/TSX (excluding documented Excel exports).
 *  2. Zero `!important` color/background/border overrides.
 *  3. Zero `backdrop-filter: blur(...)` wash on admin surfaces.
 *  4. WCAG 2.2 AA contrast ratios for all core semantic token pairs from theme/tokens.css.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(FRONTEND_DIR, '..');
const TOKENS_PATH = path.join(ROOT_DIR, 'theme', 'tokens.css');

function parseHex(hex) {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return clean.split('').map((c) => parseInt(c + c, 16));
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function luminance([r, g, b]) {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = luminance(parseHex(hexA));
  const l2 = luminance(parseHex(hexB));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// Parse & resolve CSS variable tokens from theme/tokens.css
const rawTokens = fs.readFileSync(TOKENS_PATH, 'utf8');
const defs = new Map();
for (const line of rawTokens.split(/\r?\n/)) {
  const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
  if (m) defs.set(m[1], m[2].trim());
}
function resolveToken(name, depth = 0) {
  if (depth > 8) return null;
  const val = defs.get(name);
  if (!val) return null;
  if (/^#[0-9a-fA-F]{3,6}$/.test(val)) return val;
  const vm = val.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (vm) return resolveToken(vm[1], depth + 1);
  return val;
}

const CONTRAST_CHECKS = [
  ['text-primary on surface', '--text-primary', '--bg-surface', 7.0],
  ['text-primary on canvas', '--text-primary', '--bg-shell-canvas', 7.0],
  ['text-secondary on surface', '--text-secondary', '--bg-surface', 7.0],
  ['text-secondary on canvas', '--text-secondary', '--bg-shell-canvas', 7.0],
  ['text-muted on surface', '--text-muted', '--bg-surface', 4.5],
  ['text-muted on canvas', '--text-muted', '--bg-shell-canvas', 4.5],
  ['text-on-brand on primary', '--text-on-brand', '--brand-primary', 4.5],
  ['text-on-brand on primary-hover', '--text-on-brand', '--brand-primary-hover', 4.5],
  ['text-on-brand on primary-active', '--text-on-brand', '--brand-primary-active', 4.5],
  ['brand-ink on selected', '--brand-ink', '--bg-selected', 4.5],
  ['status-success on success-bg', '--status-success', '--status-success-bg', 4.5],
  ['status-warning on warning-bg', '--status-warning', '--status-warning-bg', 4.5],
  ['status-danger on danger-bg', '--status-danger', '--status-danger-bg', 4.5],
  ['status-info on info-bg', '--status-info', '--status-info-bg', 4.5],
  ['border-control on surface (UI 3:1)', '--border-control', '--bg-surface', 3.0],
  ['border-control on canvas (UI 3:1)', '--border-control', '--bg-shell-canvas', 3.0],
];

console.log('='.repeat(72));
console.log('LMS+ GLOBAL COLOR SYSTEM & WCAG 2.2 CONTRAST AUDIT');
console.log('='.repeat(72));

let failures = 0;
console.log('\n[1] Token Contrast Matrix (theme/tokens.css)');
for (const [label, fgTok, bgTok, minRatio] of CONTRAST_CHECKS) {
  const fg = resolveToken(fgTok);
  const bg = resolveToken(bgTok);
  if (!fg || !bg || !/^#/.test(fg) || !/^#/.test(bg)) {
    console.log(`  FAIL  ${label.padEnd(36)} unresolved (${fgTok}=${fg}, ${bgTok}=${bg})`);
    failures++;
    continue;
  }
  const ratio = contrastRatio(fg, bg);
  const ok = ratio >= minRatio;
  if (!ok) failures++;
  console.log(
    `  ${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(36)} ${ratio.toFixed(2)}:1 (min ${minRatio.toFixed(1)}:1)  [${fg} on ${bg}]`
  );
}

// Scan frontend/src for regressions
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(css|scss|ts|tsx|js|jsx)$/i.test(e.name)) out.push(p);
  }
  return out;
}

const files = walk(path.join(FRONTEND_DIR, 'src'));
const issues = [];
for (const f of files) {
  const rel = path.relative(ROOT_DIR, f).replace(/\\/g, '/');
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (line.includes('color-audit-ignore')) return;
    // Allow Excel export literal styling in questionImportParsers.ts
    if (rel.endsWith('questionImportParsers.ts') && /backgroundColor:/.test(line)) return;
    if (/#[0-9a-fA-F]{3,8}\b/.test(line)) {
      issues.push(`${rel}:${idx + 1} [HEX] ${line.trim().slice(0, 90)}`);
    }
    if (/rgba?\([^)]+\)/i.test(line)) {
      issues.push(`${rel}:${idx + 1} [RGBA] ${line.trim().slice(0, 90)}`);
    }
    if (/hsla?\([^)]+\)/i.test(line)) {
      issues.push(`${rel}:${idx + 1} [HSL] ${line.trim().slice(0, 90)}`);
    }
    if (/!important/.test(line) && /(color|background|border|opacity|fill|stroke)/i.test(line)) {
      issues.push(`${rel}:${idx + 1} [!IMPORTANT-COLOR] ${line.trim().slice(0, 90)}`);
    }
    if (/backdrop-filter\s*:\s*blur/i.test(line)) {
      issues.push(`${rel}:${idx + 1} [BACKDROP-BLUR] ${line.trim().slice(0, 90)}`);
    }
  });
}

console.log(`\n[2] Source Color Purity Scan (${files.length} files in frontend/src)`);
if (issues.length === 0) {
  console.log('  PASS  0 hardcoded HEX/RGBA/HSL, 0 !important color overrides, 0 backdrop-filter blur.');
} else {
  for (const it of issues) console.log('  FAIL ', it);
  failures += issues.length;
}

console.log('\n' + '-'.repeat(72));
console.log(`STATUS: ${failures === 0 ? 'PASS' : 'FAIL'} (${failures} issue(s))`);
console.log('='.repeat(72));
process.exit(failures === 0 ? 0 : 1);
