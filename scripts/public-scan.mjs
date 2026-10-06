#!/usr/bin/env node
// Leak scan for the public tree. Fails (exit 1) on internal task IDs and links,
// private paths, client names, unexpected email addresses, secret-shaped strings,
// markers of the internal criteria list, binary or non-UTF-8 files, files outside
// the public layout or missing from PUBLIC_MANIFEST.md, and the same content
// classes in git commit metadata. With --history it also scans every file
// version reachable from HEAD, so content added and later deleted still fails.
// Zero dependencies.
//
// Text is NFKC-normalised and look-alike characters are folded before matching,
// so Cyrillic or Greek homoglyphs, non-breaking hyphens and zero-width characters
// do not hide a match. Patterns are assembled from fragments so this file does
// not match itself; nothing is excluded from the scan.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const j = (...parts) => parts.join('');
const rx = (...parts) => new RegExp(j(...parts), 'giu');

// Look-alikes folded to ASCII. Letters without a Latin twin (for example the
// Cyrillic letter De) are left alone so their own patterns still apply.
const HOMOGLYPHS = {
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y',
  'І': 'I', 'Ј': 'J', 'Ѕ': 'S', 'Ԁ': 'D', 'Ԛ': 'Q', 'Ԝ': 'W',
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'һ': 'h',
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  'ο': 'o', 'ν': 'v', 'α': 'a',
};
const DASHES = /[‐-―−﹘﹣－]/gu;
const INVISIBLE = /[­​-‍⁠﻿]/gu;

export function fold(text) {
  return String(text)
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(DASHES, '-')
    .replace(/[^\u0000-\u007F]/gu, ch => HOMOGLYPHS[ch] ?? ch);
}

export const CONTENT_RULES = [
  // Internal task and decision IDs, tracker and notes links.
  { id: 'internal-id', re: rx('(?<![A-Za-z0-9])[0O]', 'D[-_. ]\\d+\\b') },
  { id: 'internal-id', re: rx('line', 'ar\\.app') },
  { id: 'internal-id', re: rx('not', 'ion\\.so') },
  { id: 'internal-id', re: rx('Д', '-\\d+') },
  { id: 'internal-id', re: rx('\\bRET', 'RO-') },
  { id: 'internal-id', re: rx('\\bQ', 'F-\\d+') },
  { id: 'internal-id', re: rx('\\bB', 'P-\\d{2}\\b') },
  { id: 'internal-id', re: rx('\\bP-P', 'E-\\d') },
  { id: 'internal-id', re: rx('\\bD', 'L-\\d{3}\\b') },
  { id: 'internal-id', re: rx('\\bS1', '[ab](?:-\\d)?\\b') },
  { id: 'internal-id', re: rx('0d', 'haus') },
  // Private candidate cards and owner-project decision IDs.
  { id: 'internal-id', re: rx('\\bCA', 'ND-[A-Z0-9]') },
  { id: 'internal-id', re: rx('\\bO', 'D-[A-Z0-9]') },
  // Dated owner-decision notes: the owner's first name (Latin or Cyrillic, any
  // case ending) followed by a day.month date. Matched on folded text.
  { id: 'internal-note', re: rx('\\b(?:Ol', 'eg|O\u043Be', '\u0433\\p{L}*)\\s+\\d{1,2}\\.\\d{1,2}\\b') },
  // Client and partner names.
  { id: 'client-name', re: rx('\\b(?:6', 'v|sky', 'killers|bin', 'dy|dosta', 'vista|toy', 'ota|higgs', 'field|mac', 'paw|col', 'lab)\\b') },
  // Private paths.
  { id: 'private-path', re: rx('/Us', 'ers/') },
  { id: 'private-path', re: rx('/priv', 'ate/tmp/') },
  { id: 'private-path', re: rx('(?<![\\w.<-])(?:con', 'text|in', 'put)/[\\w.-]') },
  // Markers of the internal criteria list (the list itself never ships).
  { id: 'catalog-marker', re: rx('slop-', 'catalog') },
  { id: 'catalog-marker', re: rx('criteria ', 'catalog') },
  { id: 'catalog-marker', re: rx('\\b9[0-9] ', 'criteria\\b') },
  { id: 'catalog-marker', re: rx('CATALOG-', 'AMENDMENTS') },
  { id: 'catalog-marker', re: rx('inherited-', 'catalog') },
  // Secret-shaped strings.
  { id: 'secret', re: rx('AK', 'IA[0-9A-Z]{16}') },
  { id: 'secret', re: rx('\\bgh', '[pousr]_[A-Za-z0-9]{30,}') },
  { id: 'secret', re: rx('github', '_pat_[A-Za-z0-9_]{20,}') },
  { id: 'secret', re: rx('\\bsk', '-(?:ant-|proj-|live_)?[A-Za-z0-9_-]{20,}') },
  { id: 'secret', re: rx('\\bxo', 'x[abprs]-[A-Za-z0-9-]{10,}') },
  { id: 'secret', re: rx('\\blin', '_(?:api|oauth)_[A-Za-z0-9]{20,}') },
  { id: 'secret', re: rx('\\bnp', 'm_[A-Za-z0-9]{30,}') },
  { id: 'secret', re: rx('AI', 'za[0-9A-Za-z_-]{35}') },
  { id: 'secret', re: rx('-----BEGIN [A-Z ]*PRIV', 'ATE KEY-----') },
  { id: 'secret', re: rx('\\bey', 'J[A-Za-z0-9_-]{10,}\\.ey', 'J[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}') },
  { id: 'secret', re: rx('(?:api[_-]?key|sec', 'ret|tok', 'en|pass', 'word)["\']?\\s*[:=]\\s*["\'][A-Za-z0-9/+_.-]{16,}["\']') },
];

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu;
// Reserved documentation domains (RFC 2606) are always fine.
const EMAIL_SAFE_DOMAIN = /@(?:[\w-]+\.)*example\.(?:com|org|net)$/i;

// Only this layout may ship. Anything else (working notes, deployment config,
// local tokens, snapshots) fails as unlisted.
export const PUBLIC_LAYOUT = [
  /^(?:README\.md|CHANGELOG\.md|LICENSE|LICENSE-RULES\.md|CREDITS\.md|PUBLIC_MANIFEST\.md|package\.json|package-lock\.json|\.gitignore)$/,
  /^LICENSES\/[\w.-]+\.txt$/,
  /^skills\/[a-z0-9-]+\/SKILL\.md$/,
  /^skills\/[a-z0-9-]+\/references\/[\w.-]+\.md$/,
  /^canon\/public\/records\.json$/,
  /^canon\/public-generated\//,
  /^scripts\//,
  /^\.github\/workflows\/[\w.-]+\.ya?ml$/,
  /^\.claude-plugin\/(?:plugin|marketplace)\.json$/,
  /^\.mcp\.json$/,
];

export const FORBIDDEN_PATHS = [
  { id: 'forbidden-file', re: rx('^(?:con', 'text|in', 'put|pl', 'ans)/') },
  { id: 'forbidden-file', re: rx('slop-', 'catalog') },
  { id: 'forbidden-file', re: /(?:^|\/)\.env(?:\.|$)/i },
  { id: 'forbidden-file', re: /\.(?:pem|key|p12|pfx|jsonl)$/i },
  { id: 'forbidden-file', re: /(?:^|\/)\.[\w.-]*(?:token|secret|credential)[\w.-]*$/i },
  { id: 'forbidden-file', re: /(?:^|\/)node_modules\// },
];

function listFiles(root) {
  const files = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(rel); else files.push(rel);
    }
  };
  if (isGitRepo(root)) {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
    return out.split('\0').filter(Boolean).filter(file => fs.existsSync(path.join(root, file)));
  }
  walk('');
  return files;
}

function isGitRepo(root) {
  const probe = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' });
  return probe.status === 0 && path.resolve(probe.stdout.trim()) === fs.realpathSync(root);
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

const decoder = new TextDecoder('utf-8', { fatal: true });
function decodeText(buffer) {
  if (buffer.includes(0)) return null;
  try { return decoder.decode(buffer); } catch { return null; }
}

function contentFindings(where, raw, allowed) {
  const findings = [];
  const text = fold(raw);
  for (const rule of CONTENT_RULES) {
    for (const match of text.matchAll(rule.re)) {
      findings.push({ ...where(lineOf(text, match.index)), rule: rule.id, match: match[0].slice(0, 80) });
    }
  }
  for (const match of text.matchAll(EMAIL_RE)) {
    const email = match[0].toLowerCase();
    if (allowed.has(email) || EMAIL_SAFE_DOMAIN.test(email)) continue;
    findings.push({ ...where(lineOf(text, match.index)), rule: 'email', match: match[0] });
  }
  return findings;
}

const words = text => fold(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const GRAM = 6;

/** Word 6-grams of a private document that also appear in a public file. */
function overlapFindings(file, text, privateGrams) {
  const list = words(text);
  const hits = [];
  for (let i = 0; i + GRAM <= list.length; i++) {
    const gram = list.slice(i, i + GRAM).join(' ');
    if (privateGrams.has(gram)) { hits.push(gram); i += GRAM - 1; }
  }
  return hits.length ? [{ file, line: 0, rule: 'catalog-overlap', match: `${hits.length} shared ${GRAM}-word sequence(s), e.g. "${hits[0]}"` }] : [];
}

/** Every blob reachable from HEAD, with the first path git reports for it. */
function historyBlobs(root) {
  const objects = execFileSync('git', ['rev-list', '--objects', 'HEAD'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\n').filter(Boolean).map(line => {
      const space = line.indexOf(' ');
      return space < 0 ? { sha: line, path: '' } : { sha: line.slice(0, space), path: line.slice(space + 1) };
    });
  const batch = spawnSync('git', ['cat-file', '--batch'], { cwd: root, input: objects.map(item => item.sha).join('\n') + '\n', maxBuffer: 1 << 30 });
  const out = batch.stdout;
  const blobs = [];
  let offset = 0;
  for (const object of objects) {
    const newline = out.indexOf(10, offset);
    const [, type, size] = out.subarray(offset, newline).toString('utf8').split(' ');
    const start = newline + 1;
    const end = start + Number(size);
    if (type === 'blob') blobs.push({ ...object, content: out.subarray(start, end) });
    offset = end + 1;
  }
  return blobs;
}

function gitMetadata(root) {
  const out = execFileSync('git', ['log', '--format=%H%x1f%an <%ae>%x1f%cn <%ce>%x1f%B%x1e', 'HEAD'], { cwd: root, encoding: 'utf8' });
  return out.split('\x1e').map(entry => entry.trim()).filter(Boolean).map(entry => {
    const [sha, author, committer, body] = entry.split('\x1f');
    return { sha, text: `${author}\n${committer}\n${body}` };
  });
}

export function scanTree(root, { allowEmails = [], allowBinary = [], privateDocs = [], gitMeta = true, history = false } = {}) {
  const findings = [];
  const allowed = new Set(allowEmails.map(email => email.toLowerCase()));
  const privateGrams = new Set();
  for (const doc of privateDocs) {
    const list = words(fs.readFileSync(doc, 'utf8'));
    for (let i = 0; i + GRAM <= list.length; i++) privateGrams.add(list.slice(i, i + GRAM).join(' '));
  }
  const files = listFiles(root);
  const manifestPath = path.join(root, 'PUBLIC_MANIFEST.md');
  const manifest = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : null;
  for (const file of files) {
    for (const rule of FORBIDDEN_PATHS) {
      if (rule.re.test(fold(file))) findings.push({ file, line: 0, rule: rule.id, match: file });
      rule.re.lastIndex = 0;
    }
    if (!PUBLIC_LAYOUT.some(re => re.test(file))) findings.push({ file, line: 0, rule: 'unlisted-path', match: file });
    if (manifest !== null && !manifest.includes(`\`${file}\``)) findings.push({ file, line: 0, rule: 'not-in-manifest', match: file });
    findings.push(...contentFindings(() => ({ file, line: 0 }), file, allowed).map(item => ({ ...item, rule: `${item.rule}-in-path` })));
    const text = decodeText(fs.readFileSync(path.join(root, file)));
    if (text === null) {
      if (!allowBinary.includes(file)) findings.push({ file, line: 0, rule: 'binary', match: 'binary or non-UTF-8 content' });
      continue;
    }
    findings.push(...contentFindings(line => ({ file, line }), text, allowed));
    if (privateGrams.size) findings.push(...overlapFindings(file, text, privateGrams));
  }
  let commits = 0;
  if (gitMeta && isGitRepo(root) && spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root }).status === 0) {
    for (const commit of gitMetadata(root)) {
      commits++;
      const where = () => ({ file: `(commit ${commit.sha.slice(0, 8)})`, line: 0 });
      findings.push(...contentFindings(where, commit.text, allowed));
      if (privateGrams.size) findings.push(...overlapFindings(where().file, commit.text, privateGrams));
    }
  }
  let blobs = 0;
  if (history && isGitRepo(root) && spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root }).status === 0) {
    for (const blob of historyBlobs(root)) {
      blobs++;
      const label = `(history ${blob.sha.slice(0, 8)} ${blob.path})`;
      for (const rule of FORBIDDEN_PATHS) {
        if (rule.re.test(fold(blob.path))) findings.push({ file: label, line: 0, rule: rule.id, match: blob.path });
        rule.re.lastIndex = 0;
      }
      if (!PUBLIC_LAYOUT.some(re => re.test(blob.path))) findings.push({ file: label, line: 0, rule: 'unlisted-path', match: blob.path });
      const text = decodeText(blob.content);
      if (text === null) {
        if (!allowBinary.includes(blob.path)) findings.push({ file: label, line: 0, rule: 'binary', match: 'binary or non-UTF-8 content' });
        continue;
      }
      findings.push(...contentFindings(line => ({ file: label, line }), text, allowed));
      if (privateGrams.size) findings.push(...overlapFindings(label, text, privateGrams));
    }
  }
  return { files: files.length, commits, blobs, findings };
}

/** gitleaks is optional. Returns null when it is not installed. */
export function runGitleaks(root) {
  const probe = spawnSync('gitleaks', ['version'], { encoding: 'utf8' });
  if (probe.error) return null;
  const result = spawnSync('gitleaks', ['detect', '--no-git', '--no-banner', '--redact', '--source', root, '--exit-code', '1'], { encoding: 'utf8' });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}`.trim() };
}

function main(argv) {
  let root = process.cwd();
  const allowEmails = [];
  const allowBinary = [];
  const privateDocs = [];
  let json = false;
  let gitMeta = true;
  let history = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--allow-email') allowEmails.push(argv[++i]);
    else if (arg === '--allow-binary') allowBinary.push(argv[++i]);
    else if (arg === '--private-doc') privateDocs.push(path.resolve(argv[++i]));
    else if (arg === '--no-git-meta') gitMeta = false;
    else if (arg === '--history') history = true;
    else if (arg === '--json') json = true;
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write('usage: node scripts/public-scan.mjs [ROOT] [--allow-email ADDRESS]... [--allow-binary PATH]... [--private-doc FILE]... [--no-git-meta] [--history] [--json]\n'
        + '  --history      also scan every file version reachable from HEAD\n'
        + '  --private-doc  also fail on 6-word sequences shared with this private document (run from a private checkout)\n'
        + '  exit codes: 0 clean · 1 findings · 2 usage error\n');
      return 0;
    } else if (arg.startsWith('--')) {
      process.stderr.write(`unknown option ${arg}\n`);
      return 2;
    } else root = path.resolve(arg);
  }
  const { files, commits, blobs, findings } = scanTree(root, { allowEmails, allowBinary, privateDocs, gitMeta, history });
  const gitleaks = runGitleaks(root);
  if (gitleaks && !gitleaks.ok) findings.push({ file: '(gitleaks)', line: 0, rule: 'secret', match: gitleaks.output.split('\n').slice(-3).join(' ') });
  if (json) {
    process.stdout.write(`${JSON.stringify({ root, files, commits, blobs, gitleaks: gitleaks ? (gitleaks.ok ? 'pass' : 'fail') : 'not-installed', findings }, null, 2)}\n`);
  } else {
    for (const item of findings) process.stdout.write(`FAIL ${item.rule.padEnd(15)} ${item.file}${item.line ? `:${item.line}` : ''}  ${item.match}\n`);
    process.stdout.write(`${findings.length ? 'FAIL' : 'PASS'}: ${files} files, ${commits} commit(s)${history ? ` and ${blobs} historical file version(s)` : ''} scanned, ${findings.length} finding(s); gitleaks ${gitleaks ? (gitleaks.ok ? 'pass' : 'fail') : 'not installed (regex set only)'}${privateDocs.length ? `; overlap checked against ${privateDocs.length} private doc(s)` : ''}\n`);
  }
  return findings.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
