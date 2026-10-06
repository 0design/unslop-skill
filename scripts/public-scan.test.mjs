import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanTree, fold } from './public-scan.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cliPath = fileURLToPath(new URL('./public-scan.mjs', import.meta.url));
const cli = cliPath;
const j = (...parts) => parts.join('');
// Public commit identities; the same list is passed by `npm run scan:public`.
const COMMIT_EMAILS = [j('banana', '@', 'oleg.design'), j('noreply', '@', 'anthropic.com')];

function git(dir, ...args) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', `user.email=${j('t', '@', 'example.com')}`, '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
}

function tree(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unslop-scan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

test('the public tree itself is clean', () => {
  const { files, findings } = scanTree(root, { allowEmails: COMMIT_EMAILS });
  assert.ok(files > 50, `only ${files} files listed`);
  assert.deepEqual(findings, []);
});

// Each plant must be caught by its own rule. Strings are assembled at runtime so
// this file stays clean.
const plants = [
  ['internal-id', 'notes.md', j('See 0', 'D-88 for details.')],
  ['internal-id', 'notes.md', j('https://line', 'ar.app/x/issue/1')],
  ['internal-id', 'notes.md', j('Д', '-12 decision')],
  ['internal-id', 'notes.md', j('RET', 'RO-1003 O22')],
  ['internal-id', 'notes.md', j('rule Q', 'F-33 applies')],
  ['internal-id', 'notes.md', j('was CA', 'ND-KREHEL-K-1')],
  ['internal-id', 'notes.md', j('see O', 'D-TYPE-20261003')],
  ['internal-id', 'notes.md', j('per o', 'd-di decision')],
  ['private-path', 'notes.md', j('/Us', 'ers/someone/ops/file.md')],
  ['private-path', 'notes.md', j('see con', 'text/CURATOR.md')],
  ['private-path', 'notes.md', j('from in', 'put/2026-08-01.md')],
  ['email', 'notes.md', j('write to someone', '@', 'gmail.com')],
  ['secret', 'config.js', j('const key = "AK', 'IAABCDEFGHIJKLMNOP";')],
  ['secret', 'config.js', j('token: "gh', 'p_', 'a'.repeat(36), '"')],
  ['secret', 'config.js', j('-----BEGIN RSA PRIV', 'ATE KEY-----')],
  ['secret', 'config.js', j('api_key = "', 'Zx9'.repeat(8), '"')],
  ['catalog-marker', 'notes.md', j('the full slop-', 'catalog.en.md')],
  ['catalog-marker', 'notes.md', j('ten lenses, 94 ', 'criteria')],
  ['forbidden-file', j('references/slop-', 'catalog.md'), 'x'],
  ['forbidden-file', j('con', 'text/README.md'), 'x'],
  ['unlisted-path', 'canon/records.json', '{}'],
  ['forbidden-file', '.env.local', 'X=1'],
  ['forbidden-file', '.deploy-token', 'x'],
  // Case, Unicode normalisation and look-alike characters.
  ['internal-id', 'notes.md', j('see 0', 'd-88')],
  ['internal-id', 'notes.md', j('see 0', 'D 437')],
  ['internal-id', 'notes.md', j('see 0', 'D_437')],
  ['internal-id', 'notes.md', j('see 0', 'D.437')],
  ['internal-id', 'notes.md', j('see \uFF10', 'D-88')],
  ['internal-id', 'notes.md', j('see 0', 'D\u2011', '88')],
  ['internal-id', 'notes.md', j('see 0', 'D\u200B-88')],
  ['internal-id', 'notes.md', j('R\u0415T', 'R\u041E-1003')],
  ['internal-id', 'notes.md', j('https://line', '\u0430r.app/x')],
  ['internal-note', 'notes.md', j('approved (Ol', 'eg 02.10)')],
  ['internal-note', 'notes.md', j('\u0420\u0456\u0448\u0435\u043D\u043D\u044F \u041E\u043B', '\u0435\u0433\u0430 01.10')],
  // New classes.
  ['internal-id', 'notes.md', j('https://www.not', 'ion.so/page')],
  ['internal-id', 'notes.md', j('decision P-P', 'E-3')],
  ['internal-id', 'notes.md', j('reference D', 'L-123')],
  ['client-name', 'notes.md', j('built for Sky', 'killers')],
  ['client-name', 'notes.md', j('the 6', 'V brief')],
  ['client-name', 'notes.md', j('Dosta', 'vista case')],
  ['client-name', 'notes.md', j('Toy', 'ota pilot')],
  ['client-name', 'notes.md', j('Higgs', 'field')],
  ['client-name', 'notes.md', j('Mac', 'Paw')],
  ['client-name', 'notes.md', j('Bin', 'dy app')],
  ['client-name', 'notes.md', j('Col', 'lab deck')],
  ['unlisted-path', 'worker/wrangler.toml', 'name = "x"'],
];

for (const [rule, file, text] of plants) {
  test(`a planted ${rule} in ${file} fails the scan: ${text.slice(0, 40)}`, t => {
    const dir = tree(t, { 'README.md': 'clean\n', [file]: `${text}\n` });
    const { findings } = scanTree(dir);
    assert.ok(findings.some(item => item.rule === rule), JSON.stringify(findings));
  });
}

test('folding maps look-alikes and odd hyphens to ASCII', () => {
  assert.equal(fold('\u0420\u0415\u0422\u0420\u041E\u2011\uFF11'), 'PETPO-1');
  assert.equal(fold('a\u200Bb\u00ADc'), 'abc');
});

test('binary or non-UTF-8 content fails unless allowlisted', t => {
  const dir = tree(t, { 'README.md': 'clean\n' });
  fs.writeFileSync(path.join(dir, 'scripts-image.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts', 'latin1.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  const rules = scanTree(dir).findings.filter(item => item.rule === 'binary').map(item => item.file).sort();
  assert.deepEqual(rules, ['scripts-image.png', 'scripts/latin1.txt']);
  const allowed = scanTree(dir, { allowBinary: ['scripts-image.png', 'scripts/latin1.txt'] }).findings;
  assert.equal(allowed.some(item => item.rule === 'binary'), false);
});

test('a file missing from PUBLIC_MANIFEST.md fails', t => {
  const dir = tree(t, { 'README.md': 'clean\n', 'PUBLIC_MANIFEST.md': '| `README.md` |\n| `PUBLIC_MANIFEST.md` |\n', 'skills/audit/SKILL.md': 'x\n' });
  assert.deepEqual(scanTree(dir).findings.map(item => `${item.rule} ${item.file}`), ['not-in-manifest skills/audit/SKILL.md']);
});

test('commit metadata is scanned: message, author and committer', t => {
  const dir = tree(t, { 'README.md': 'clean\n' });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Clean start');
  assert.deepEqual(scanTree(dir).findings, []);
  git(dir, 'commit', '-q', '--allow-empty', '-m', j('Fix for 0', 'D-88'));
  const findings = scanTree(dir).findings;
  assert.ok(findings.some(item => item.rule === 'internal-id' && item.file.startsWith('(commit ')), JSON.stringify(findings));
  execFileSync('git', ['-c', 'user.name=Someone', '-c', `user.email=${j('someone', '@', 'gmail.com')}`, '-c', 'commit.gpgsign=false',
    'commit', '-q', '--allow-empty', '-m', 'Plain'], { cwd: dir });
  assert.ok(scanTree(dir).findings.some(item => item.rule === 'email' && item.file.startsWith('(commit ')));
});

test('--history fails on a file that was added and later deleted', t => {
  const dir = tree(t, { 'README.md': 'clean\n' });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Clean start');
  fs.writeFileSync(path.join(dir, 'SKILL.md'), j('Tracked in 0', 'D-437\n'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Add notes');
  git(dir, 'rm', '-q', 'SKILL.md');
  git(dir, 'commit', '-q', '-m', 'Remove notes');
  assert.deepEqual(scanTree(dir).findings, [], 'the current tree and the messages are clean');
  const found = scanTree(dir, { history: true }).findings;
  assert.ok(found.some(item => item.rule === 'internal-id' && item.file.startsWith('(history ') && item.file.endsWith(' SKILL.md)')), JSON.stringify(found));
  const cli = spawnSync(process.execPath, [cliPath, dir, '--history'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.equal(spawnSync(process.execPath, [cliPath, dir], { encoding: 'utf8' }).status, 0);
});

test('documentation and allowed addresses pass; others fail', t => {
  const dir = tree(t, { 'README.md': j('contact: hello', '@', 'example.com, team', '@', 'oleg.design\n') });
  assert.equal(scanTree(dir).findings.length, 1);
  assert.deepEqual(scanTree(dir, { allowEmails: [j('team', '@', 'oleg.design')] }).findings, []);
});

test('a private document shared verbatim is caught by 6-word overlap', t => {
  const secret = 'every one of these private words forms a sequence that must stay out';
  const dir = tree(t, { 'README.md': `intro ${secret} outro\n` });
  const doc = path.join(dir, '..', `${path.basename(dir)}-private.md`);
  fs.writeFileSync(doc, secret);
  t.after(() => fs.rmSync(doc, { force: true }));
  assert.deepEqual(scanTree(dir).findings, []);
  assert.equal(scanTree(dir, { privateDocs: [doc] }).findings[0].rule, 'catalog-overlap');
});

test('CLI exits 1 on a plant and 0 once it is removed', t => {
  const dir = tree(t, { 'README.md': 'clean\n' });
  assert.equal(spawnSync(process.execPath, [cli, dir], { encoding: 'utf8' }).status, 0);
  fs.writeFileSync(path.join(dir, 'leak.md'), j('0', 'D-1\n'));
  const failed = spawnSync(process.execPath, [cli, dir], { encoding: 'utf8' });
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /FAIL internal-id/);
  fs.rmSync(path.join(dir, 'leak.md'));
  assert.match(execFileSync(process.execPath, [cli, dir], { encoding: 'utf8' }), /^PASS/m);
});

test('only the public commit identity passes: the dev address fails in history', t => {
  const script = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['scan:public'];
  const allowed = [...script.matchAll(/--allow-email (\S+)/g)].map(match => match[1]);
  assert.deepEqual(allowed.sort(), [...COMMIT_EMAILS].sort(), 'package.json and this test list the same identities');
  const dir = tree(t, { 'README.md': 'clean\n' });
  const commitAs = email => execFileSync('git', ['-c', 'user.name=Oleg.Design', '-c', `user.email=${email}`, '-c', 'commit.gpgsign=false',
    'commit', '-q', '--allow-empty', '-m', 'Plain'], { cwd: dir });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  commitAs(j('banana', '@', 'oleg.design'));
  const emailFindings = () => scanTree(dir, { allowEmails: allowed, history: true }).findings.filter(item => item.rule === 'email');
  assert.deepEqual(emailFindings(), []);
  commitAs(j('dev', '@', 'oleg.design'));
  assert.ok(emailFindings().some(item => item.file.startsWith('(commit ')), 'dev address must fail');
});
