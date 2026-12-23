// Dependency-free secret scanner used by the git hooks. It reports file, line and rule, and never the
// matched text. Exit 0: clean. 1: findings. 2: could not scan (the hooks treat that as a failure).
//   --staged            files about to be committed        (pre-commit)
//   --push [remote]     commits about to be pushed, stdin  (pre-push)
//   --all               tracked and untracked files, not ignored ones
//   --history           every object in the local repository
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const RULES = [
  ['google-api-key', /AIza[0-9A-Za-z_-]{30,}/],
  ['google-auth-key', /\bAQ\.[0-9A-Za-z_-]{30,}/],
  ['google-oauth', /GOCSPX-[0-9A-Za-z_-]{20,}|\bya29\.[0-9A-Za-z_-]{30,}/],
  ['github-token', /\bgh[pousr]_[0-9A-Za-z]{30,}|\bgithub_pat_[0-9A-Za-z_]{30,}/],
  ['sk-api-key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['aws-access-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['quoted-secret-assignment', /(?:api[_-]?key|client[_-]?secret|secret|token|password)["']?\s*[:=]\s*["'`][A-Za-z0-9_\-./+=]{20,}["'`]/i],
  ['env-key-assignment', /\b(?:GEMINI|GOOGLE|API)_?(?:API_)?(?:KEY|SECRET|TOKEN)\s*=\s*[A-Za-z0-9_\-./+]{20,}/],
];

// Files that must never be committed, whatever they contain.
const FORBIDDEN = /(^|\/)(\.env(\..*)?|[^/]*\.env|[^/]*\.(pem|key|p12|pfx|log)|\.npmrc|credentials[^/]*\.json|[^/]*-credentials\.json|service-account[^/]*\.json)$|^server\/data\//i;

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] });
const list = (...args) => git(...args).toString('utf8').split('\0').filter(Boolean);
const findings = new Set();
const redact = (s) => RULES.reduce((out, [, re]) => out.replace(new RegExp(re.source, `g${re.flags}`), '<redacted>'), s);

function scanContent(label, buffer) {
  let text = buffer.toString('latin1');
  if (text.includes('\0')) text += `\n${text.replaceAll('\0', '')}`; // UTF-16 files
  text.split('\n').forEach((line, i) => {
    for (const [name, re] of RULES) if (re.test(line)) findings.add(`${redact(label)}:${i + 1}  ${name}`);
  });
}

function scanFile(path, read, label = path) {
  if (FORBIDDEN.test(path) && !path.endsWith('.env.example')) findings.add(`${redact(label)}  forbidden-file`);
  scanContent(label, read());
}

function staged() {
  for (const path of list('diff', '--cached', '--name-only', '-z', '--diff-filter=ACMRT', '--no-renames')) {
    scanFile(path, () => git('cat-file', 'blob', `:${path}`));
  }
}

function push(remote) {
  const zero = /^0+$/;
  for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
    const [, localSha] = line.split(' ');
    if (!localSha || zero.test(localSha)) continue; // deleting a remote ref
    if (git('cat-file', '-t', localSha).toString().trim() === 'tag') scanContent('tag message', git('cat-file', 'tag', localSha));
    // Everything this remote does not already have.
    const commits = git('rev-list', localSha, '--not', `--remotes=${remote || 'origin'}`).toString().split('\n').filter(Boolean);
    for (const commit of commits) {
      const short = commit.slice(0, 10);
      scanContent(`commit ${short} message`, git('cat-file', 'commit', commit));
      for (const path of list('diff-tree', '-r', '-m', '--root', '--no-commit-id', '--name-only', '-z', '--diff-filter=ACMRT', '--no-renames', commit)) {
        scanFile(path, () => git('cat-file', 'blob', `${commit}:${path}`), `${short}:${path}`);
      }
    }
  }
}

function workingTree() {
  for (const path of list('ls-files', '-z', '--cached', '--others', '--exclude-standard')) {
    let data;
    try {
      data = readFileSync(path);
    } catch (e) {
      if (e.code === 'ENOENT') continue; // deleted but not yet staged
      throw e;
    }
    scanFile(path, () => data);
  }
}

function history() {
  const names = new Map();
  for (const line of git('rev-list', '--objects', '--all', '--reflog').toString('utf8').split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) names.set(line.slice(0, space), line.slice(space + 1));
  }
  for (const row of git('cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)').toString().split('\n')) {
    const [sha, type] = row.split(' ');
    if (!sha || type === 'tree') continue;
    const path = names.get(sha);
    const label = `${type} ${sha.slice(0, 10)} ${path ?? ''}`.trim();
    if (type === 'blob' && path) scanFile(path, () => git('cat-file', type, sha), label);
    else scanContent(label, git('cat-file', type, sha));
  }
}

try {
  const [mode, remote] = process.argv.slice(2);
  const modes = { '--staged': staged, '--push': () => push(remote), '--all': workingTree, '--history': history };
  if (!Object.hasOwn(modes, mode)) throw new Error('usage: secret-scan.mjs --staged | --push [remote] | --all | --history');
  process.chdir(git('rev-parse', '--show-toplevel').toString().trim());
  modes[mode]();
  if (findings.size > 0) {
    console.error(`secret-scan: blocked, ${findings.size} finding(s). Values are not shown.`);
    for (const f of findings) console.error(`  ${f}`);
    console.error('Remove the secret (and revoke it if it was ever real) before continuing.');
    process.exit(1);
  }
  console.log('secret-scan: no findings');
} catch (e) {
  console.error(`secret-scan: could not complete, treat as failed. ${redact(String(e.message).split('\n')[0])}`);
  process.exit(2);
}
