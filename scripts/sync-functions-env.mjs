import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const rootEnvPath = path.join(rootDir, '.env');
const functionsEnvPath = path.join(rootDir, 'functions', '.env');

function parseEnvFile(content) {
  const vars = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

if (fs.existsSync(rootEnvPath)) {
  const envVars = parseEnvFile(fs.readFileSync(rootEnvPath, 'utf8'));
  const keysToSync = [
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
    'GEMINI_USE_VERTEXAI',
    'MIDTRANS_IS_PRODUCTION',
    'MIDTRANS_SERVER_KEY',
    'MIDTRANS_SIGNATURE_SECRET_KEY',
  ];
  const lines = keysToSync
    .map((key) => [key, (envVars[key] || '').trim()])
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => `${key}=${value}`);

  if (lines.length > 0) {
    fs.writeFileSync(functionsEnvPath, `${lines.join('\n')}\n`, 'utf8');
  }
}
