const MASK = '••••';
const HIDDEN_TEXT = '[hidden: sensitive file]';

const SENSITIVE_BASENAME_RE =
  /^(?:\.env(?:\..+)?|.+\.env|\.envrc|id_rsa(?:\.pub)?|id_ed25519(?:\.pub)?|id_ecdsa(?:\.pub)?|id_dsa(?:\.pub)?|secrets?\.(?:json|ya?ml|toml|env|txt)|credentials(?:\.(?:json|ya?ml))?|.*credentials.*\.json|service-account.*\.json|\.npmrc|[._]netrc|\.pypirc|\.pgpass|\.htpasswd|kubeconfig)$/i;
const SENSITIVE_EXT_RE = /\.(?:pem|key|p12|pfx|jks|keystore)$/i;

const PRIVATE_KEY_BLOCK_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;

const CONN_URL_PASS_RE =
  /(\b(?:https?|postgres|postgresql|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|mssql):\/\/[^:/\s@]+:)([^@\s"'`]+)(@)/gi;

const TOKEN_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bghp_[A-Za-z0-9]{36,}\b/g,
  /\bgho_[A-Za-z0-9]{36,}\b/g,
  /\b(?:github_pat_[A-Za-z0-9_]{22,}|gh[supr]_[A-Za-z0-9]{20,})\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /AIza[0-9A-Za-z_-]{35}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,})\b/g,
  /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]{12,}/gi,
  /https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{16,}/gi,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
  /\bBasic\s+[A-Za-z0-9+/]{12,}={0,2}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

// Matches explicit secret key names (including compound env vars like AWS_SECRET_ACCESS_KEY,
// DB_PASSWORD_HASH, DB_PASS) without matching camelCase counters like tokenCount.
const SECRET_KEY_NAME =
  '(?:[A-Z0-9_]*_(?:API_?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PASS|ACCESS_?KEY|PRIVATE_?KEY)(?:_[A-Z0-9_]+)?|(?:API_?KEY|SECRET|TOKEN|PASSWORD|PASSWD|AUTH_?TOKEN|ACCESS_?TOKEN|PRIVATE_?KEY))';

const KV_QUOTED_RE = new RegExp(
  `(\\b${SECRET_KEY_NAME}\\b\\s*[:=]\\s*)(["'\`])([^"'\`\\r\\n]+)\\2`,
  'gi'
);

const KV_UNCLOSED_QUOTED_RE = new RegExp(
  `(\\b${SECRET_KEY_NAME}\\b\\s*[:=]\\s*)(["'\`])([^"'\`\\r\\n]+)$`,
  'gim'
);

const KV_BARE_RE = new RegExp(
  `(\\b${SECRET_KEY_NAME}\\b\\s*[:=]\\s*)([^\\s"'\`,;}\\]\\r\\n]+)`,
  'gi'
);

export function isSensitiveFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const clean = filePath.replace(/\\/g, '/').trim();
  const base = clean.split('/').pop() || '';
  return SENSITIVE_BASENAME_RE.test(base) || SENSITIVE_EXT_RE.test(base);
}

export function redactText(text) {
  return redact(text).text;
}

const FAST_SECRET_HINT_RE =
  /[=:]|sk-|(?:sk|rk|pk)_(?:live|test)_|gh[posur]_|github_pat_|A[KS]IA|AIza|xox[baprs]-|glpat-|SG\.|npm_|hf_|hooks\.slack\.com|discord(?:app)?\.com\/api\/webhooks|(?:Bearer|Basic)\s|eyJ|PRIVATE KEY/i;

export function redact(text, file) {
  if (isSensitiveFile(file)) {
    return { text: HIDDEN_TEXT, hidden: true };
  }
  if (typeof text !== 'string' || !text) {
    return { text: String(text || ''), hidden: false };
  }
  if (text === HIDDEN_TEXT || !FAST_SECRET_HINT_RE.test(text)) {
    return { text, hidden: false };
  }

  let out = text.replace(PRIVATE_KEY_BLOCK_RE, MASK);
  out = out.replace(CONN_URL_PASS_RE, `$1${MASK}$3`);
  for (const re of TOKEN_PATTERNS) {
    out = out.replace(re, MASK);
  }
  out = out.replace(KV_QUOTED_RE, `$1$2${MASK}$2`);
  out = out.replace(KV_UNCLOSED_QUOTED_RE, `$1$2${MASK}`);
  out = out.replace(KV_BARE_RE, (match, prefix, val) => {
    if (val === MASK || val === 'true' || val === 'false' || val === 'null' || val === 'undefined') {
      return match;
    }
    return `${prefix}${MASK}`;
  });

  return { text: out, hidden: false };
}
