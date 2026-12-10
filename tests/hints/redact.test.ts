// The secret stripper (src/core/redact.ts; docs/plans/claude-hints.md, section 5): every pattern, and
// the ordinary terminal lines a hint needs left alone.

import { describe, expect, it } from 'vitest';
import { REDACTED, redactLine, redactLines } from '../../src/core/redact';

describe('the secret stripper', () => {
  const removed: [string, string][] = [
    ['a password assignment', 'DB_PASSWORD=hunter2'],
    ['a password in a config line', 'password: correct-horse'],
    ['a flag value', 'mysql --password=s3cret -u root'],
    ['a token assignment', 'export GITHUB_TOKEN=abc123'],
    ['an api key', 'api_key: "k-0123"'],
    ['an api-key header', 'X-Api-Key: 9f8e7d'],
    ['a secret in JSON', '{"client_secret": "shh-very-quiet"}'],
    ['an Authorization header', 'Authorization: Basic dXNlcjpwYXNz'],
    ['a bearer token', 'curl -H "Authorization: Bearer abc.def.ghi" localhost'],
    ['a bearer token on its own', 'sent bearer qwertyuiop'],
    ['URL userinfo', 'git clone https://bob:pa55word@git.example.test/repo.git'],
    ['a JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sflKxwRJSMeKKF2QT4fwpM'],
    ['an Anthropic-shaped key', 'key sk-ant-api03-abcdefghijklmnop'],
    ['an OpenAI-shaped key', 'sk-abcdefghijklmnop'],
    ['an AWS access key', 'AKIAIOSFODNN7EXAMPLE'],
    ['a GitHub token', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
    ['a GitHub fine-grained token', 'github_pat_11ABCDEFG0123456789_abcdef'],
    ['a Slack token', 'xoxb-1234567890-abcdefghij'],
    ['a GitLab token', 'glpat-abcdefghijklmnopqrst'],
    ['an e-mail address', 'mail sent to mark.someone@example.org'],
    ['a CTF flag', 'flag{th1s_is_the_flag}'],
    ['the game flag shape', 'NINES{attic-key-42}'],
    ['a long hex run', 'sha256 d41d8cd98f00b204e9800998ecf8427e1234abcd5678ef90'],
    ['a long base64 run', 'U2FsdGVkX19vR3dWb2tlbnNBcmVTZWNyZXQxMjM0NQ=='],
    ['a PEM block on one line', '-----BEGIN PRIVATE KEY-----MIIEvQIBADANBg-----END PRIVATE KEY-----'],
  ];
  for (const [what, line] of removed) {
    it(`removes ${what}`, () => {
      const out = redactLine(line);
      expect(out).toContain(REDACTED);
      for (const secret of ['hunter2', 'correct-horse', 's3cret', 'abc123', 'k-0123', '9f8e7d', 'shh-very-quiet', 'dXNlcjpwYXNz', 'abc.def.ghi', 'qwertyuiop', 'pa55word', 'sflKxwRJ', 'abcdefghijklmnop', 'AKIAIOSFODNN7', 'ghp_abc', 'github_pat_', 'xoxb-', 'glpat-', 'mark.someone', 'th1s_is', 'attic-key', 'd41d8cd98f', 'U2FsdGVk', 'MIIEvQ']) {
        expect(out).not.toContain(secret);
      }
    });
  }

  it('removes a PEM block over several lines, BEGIN to END', () => {
    const out = redactLines(['before', '-----BEGIN OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmU', 'AAAAAAAAAAAA', '-----END OPENSSH PRIVATE KEY-----', 'after']);
    expect(out).toEqual(['before', REDACTED, REDACTED, REDACTED, REDACTED, 'after']);
  });

  it('leaves the ordinary lines of a quest alone', () => {
    const lines = [
      'dev@app-01:~$ systemctl status nginx',
      '× nginx.service - A high performance web server and a reverse proxy server',
      '     Active: failed (Result: exit-code) since Thu 2026-12-10 03:12:01 UTC',
      'nginx: [emerg] unknown directive "listn" in /etc/nginx/conf.d/shop.conf:2',
      'dev@app-01:~$ cat /home/dev/billing-k8s/report-worker.yaml',
      '          memory: 128Mi',
      'report-worker-7d9f8b6c5d-x2k4p   0/1     OOMKilled   3 (12s ago)   2m',
      '/dev/sda1        20G   20G     0 100% /',
      'server { listen 80; server_name shop.example.test; }',
      'Your token count: 3',
      'kubectl rollout restart deployment/shop-api -n shop',
    ];
    expect(redactLines(lines)).toEqual(lines);
  });
});
