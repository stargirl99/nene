import test from 'node:test';
import assert from 'node:assert/strict';
import { isSensitiveFile, redact } from '../server/redact.mjs';
import { toWorkItem } from '../server/work-items.mjs';

test('hides sensitive files completely', () => {
  for (const f of ['.env', 'app/.env.local', 'certs/x.pem', 'ssl/x.key', '.ssh/id_rsa', '.ssh/id_ed25519', 'config/secrets.json']) {
    assert.deepEqual(redact('SECRET=123', f), {
      hidden: true,
      text: '[hidden: sensitive file]',
    });
  }
});

test('masks inline secrets and private key blocks', () => {
  assert.equal(redact('API_KEY=abc123').text, 'API_KEY=••••');
  assert.equal(redact('password: "hunter2"').text, 'password: "••••"');

  const sk = 'sk-' + 'a'.repeat(24);
  assert.equal(redact(`const k = "${sk}";`).text, 'const k = "••••";');

  const ghp = 'ghp_' + 'B'.repeat(36);
  assert.equal(redact(`token=${ghp}`).text, 'token=••••');

  const akia = 'AKIA' + '0123456789ABCDEF';
  assert.equal(redact(`aws=${akia}`).text, 'aws=••••');

  const pem = 'before\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----\nafter';
  const out = redact(pem);
  assert.equal(out.hidden, false);
  assert.ok(!out.text.includes('MIIEowIBAAKCAQEA'));
  assert.ok(out.text.includes('••••'));
  assert.ok(out.text.includes('before'));
  assert.ok(out.text.includes('after'));
});

test('leaves normal code untouched', () => {
  assert.deepEqual(redact('const tokenCount = 4', 'src/app.ts'), {
    hidden: false,
    text: 'const tokenCount = 4',
  });
});

test('toWorkItem redacts edits, writes, and commands', () => {
  const envWrite = toWorkItem({
    v: 1,
    ts: 1,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'write_file',
    args: { Path: '.env.local', Content: 'API_KEY=topsecret' },
  });
  assert.equal(envWrite.preview, '[hidden: sensitive file]');
  assert.equal(envWrite.hidden, true);

  const editItem = toWorkItem({
    v: 1,
    ts: 2,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'src/cfg.ts', Target: 'API_KEY=old', Replacement: 'API_KEY=supersecret' },
  });
  assert.ok(editItem.diff.every((d) => !d.text.includes('supersecret')));

  const cmdItem = toWorkItem({
    v: 1,
    ts: 3,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'run_command',
    args: { CommandLine: 'curl -H "Authorization: Bearer sk-' + 'a'.repeat(24) + '" https://x' },
  });
  assert.ok(!cmdItem.command.includes('sk-' + 'a'.repeat(24)));
});

test('multi-line private key block in edit_file diff is fully masked', () => {
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAsecretline\n-----END RSA PRIVATE KEY-----';
  const item = toWorkItem({
    v: 1,
    ts: 4,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'src/auth.ts', Target: 'const k = "";', Replacement: `const k = \`${pem}\`;` },
  });
  const joined = item.diff.map((d) => d.text).join('\n');
  assert.ok(!joined.includes('MIIEowIBAAKCAQEAsecretline'), 'key body must not leak');
  assert.ok(!joined.includes('END RSA PRIVATE KEY'), 'key footer must not leak');
});

test('masks extended secret formats, connection URLs, sk-proj, and truncated quotes', () => {
  assert.equal(redact('AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI').text, 'AWS_SECRET_ACCESS_KEY=••••');
  assert.equal(redact('DB_PASSWORD_HASH=abc999').text, 'DB_PASSWORD_HASH=••••');
  assert.equal(redact('DB_PASS=secretpass').text, 'DB_PASS=••••');
  assert.equal(
    redact('DATABASE_URL=postgres://admin:s3cr3t@db.local:5432/app').text,
    'DATABASE_URL=postgres://admin:••••@db.local:5432/app'
  );
  const skProj = 'sk-proj-' + 'Ab12_cd34-'.repeat(3);
  assert.ok(!redact(`k="${skProj}"`).text.includes('Ab12_cd34'));
  const trunc = 'password: "verysecretvalue_cut_off';
  assert.ok(!redact(trunc).text.includes('verysecretvalue_cut_off'));
});

test('masks Google, GitHub, Slack, GitLab, npm, HuggingFace, Bearer, and JWT tokens', () => {
  const googleKey = 'AIza' + 'SyA1234567890abcdefghijklmnopqrstuv';
  assert.equal(redact(`key=${googleKey}`).text, 'key=••••');

  const ghPat = 'github_pat_' + '11A2B3C4D5E6F7G8H9I0J1_extra';
  assert.ok(!redact(`tok=${ghPat}`).text.includes('11A2B3C4'));

  const ghs = 'ghs_' + 'AbCdEfGhIjKlMnOpQrStUvWx';
  assert.ok(!redact(`tok=${ghs}`).text.includes('AbCdEfGh'));

  const slack = 'xoxb-1234567890-abcdef123456';
  assert.ok(!redact(`slack=${slack}`).text.includes('1234567890'));

  const gitlab = 'glpat-' + 'abcdefghij1234567890';
  assert.ok(!redact(`gl=${gitlab}`).text.includes('abcdefghij'));

  const npmTok = 'npm_' + 'AbCdEf1234567890GhIjKl';
  assert.ok(!redact(`//registry/:_authToken=${npmTok}`).text.includes('AbCdEf123456'));

  const hfTok = 'hf_' + 'ZxCvBnMlKjHgFdSaQwErTy';
  assert.ok(!redact(`HF=${hfTok}`).text.includes('ZxCvBnMl'));

  const bearer = 'Bearer ' + 'AbCdEf0123456789_tokenValue';
  assert.ok(!redact(`Authorization: ${bearer}`).text.includes('tokenValue'));

  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  assert.ok(!redact(`jwt=${jwt}`).text.includes('eyJhbGciOiJIUzI1NiJ9'));
});

test('detects extended sensitive basenames via isSensitiveFile and redact', () => {
  const sensitivePaths = [
    '.npmrc',
    'home/.netrc',
    'C:\\Users\\demo\\_netrc',
    '.pypirc',
    '.pgpass',
    'k8s/kubeconfig',
    'deploy/prod.env',
    'config/gcp-credentials-prod.json',
    '.aws/credentials',
  ];
  for (const p of sensitivePaths) {
    assert.equal(isSensitiveFile(p), true, `expected ${p} to be sensitive`);
    assert.equal(redact('secret=value', p).hidden, true);
  }
  assert.equal(isSensitiveFile('src/credentials-helper.ts'), false);
  assert.equal(isSensitiveFile('package.json'), false);
});

test('masks HTTP URL credentials, AWS STS, Stripe live, SendGrid, Slack/Discord webhooks, Basic auth, and extra sensitive files', () => {
  assert.equal(
    redact('git clone https://alice:ghp_secretPass123@github.com/org/repo.git').text,
    'git clone https://alice:••••@github.com/org/repo.git'
  );
  assert.equal(redact('https://github.com/stargirl99/nene').text, 'https://github.com/stargirl99/nene');

  const asia = 'ASIA' + '0123456789ABCDEF';
  assert.equal(redact(`key=${asia}`).text, 'key=••••');

  const stripe = 'rk_live_' + 'AbCdEf0123456789GhIj';
  assert.ok(!redact(`stripe=${stripe}`).text.includes('AbCdEf0123456789'));

  const sg = 'SG.' + 'a'.repeat(20) + '.' + 'b'.repeat(24);
  assert.ok(!redact(`sendgrid=${sg}`).text.includes('b'.repeat(24)));

  const slackHook = 'https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXX';
  assert.ok(!redact(`curl ${slackHook}`).text.includes('XXXXXXXXXXXXXXXXXXXX'));

  const discordHook = 'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWx';
  assert.ok(!redact(`curl ${discordHook}`).text.includes('AbCdEfGhIjKlMnOpQrStUvWx'));

  assert.ok(!redact('Authorization: Basic dXNlcjpzdXBlcnNlY3JldA==').text.includes('dXNlcjpzdXBlcnNlY3JldA=='));

  for (const f of ['.envrc', 'gcp/service-account-prod.json', 'nginx/.htpasswd']) {
    assert.equal(isSensitiveFile(f), true, `expected ${f} to be sensitive`);
  }
});


