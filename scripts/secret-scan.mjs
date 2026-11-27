import { execFileSync } from 'child_process';

const repo = process.argv[2];
const git = (args, options = {}) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });

const patterns = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
  ['github token', /gh[pousr]_[A-Za-z0-9]{20,}/],
  ['aws key', /AKIA[0-9A-Z]{16}/],
  ['openai key', /sk-[A-Za-z0-9]{20,}/],
  ['jwt-like token', /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['long hex secret assignment', /(SECRET|PASSWORD|TOKEN|KEY)\s*=\s*['"]?[0-9a-f]{32,}['"]?/i],
  ['long base64 assignment', /(SECRET|PASSWORD|TOKEN|KEY)\s*=\s*['"]?[A-Za-z0-9+/]{32,}={0,2}['"]?/i],
];

const safeMarkers = /replace-with|change-me|placeholder|example\.invalid|demo|Admin123!|crm_password|localhost|\$\{|<[A-Z_]+>|^$/i;

function scan(text) {
  const hits = new Set();
  for (const [name, regex] of patterns) {
    for (const match of text.matchAll(new RegExp(regex.source, 'g'))) {
      if (name.includes('assignment') && safeMarkers.test(match[0])) continue;
      hits.add(name);
    }
  }
  return [...hits];
}

const objects = git(['rev-list', '--objects', '--all'])
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [sha, ...rest] = line.split(' ');
    return { sha, path: rest.join(' ') };
  })
  .filter((entry) => entry.path && !/\.(png|jpg|jpeg|gif|ico|woff2?|ttf|pdf|zip|gz)$/i.test(entry.path));

const findings = new Map();
let scanned = 0;
for (const entry of objects) {
  try {
    const type = execFileSync('git', ['-C', repo, 'cat-file', '-t', entry.sha], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (type !== 'blob') continue;
    const text = execFileSync('git', ['-C', repo, 'cat-file', 'blob', entry.sha], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    scanned += 1;
    const hits = scan(text);
    if (hits.length) {
      const key = `${entry.path}|${hits.join(',')}`;
      findings.set(key, { path: entry.path, sha: entry.sha.slice(0, 10), hits });
    }
  } catch {
    /* non-blob or unreadable object */
  }
}

const commitCount = git(['rev-list', '--all', '--count']).trim();
console.log(`repo: ${repo}`);
console.log(`commits scanned: ${commitCount}`);
console.log(`blob objects scanned: ${scanned}`);
console.log(`suspicious blobs: ${findings.size}`);
for (const finding of findings.values()) {
  console.log(`  ${finding.path} (blob ${finding.sha}) :: ${finding.hits.join(', ')}`);
}
