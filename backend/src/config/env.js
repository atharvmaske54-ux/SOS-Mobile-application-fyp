const path = require('path');

// Always load backend/.env, whichever folder a script is started from.
require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });

// Secrets live only in .env, never in code. A missing secret stops the process
// with a clear message instead of silently falling back to a hard-coded value.
function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`[config] Missing ${name}. Copy backend/.env.example to backend/.env and fill it in.`);
    process.exit(1);
  }
  return value;
}

// Hides the password when a connection string has to be logged.
function maskUri(uri) {
  return uri.replace(/\/\/([^:/@]+):[^@]+@/, '//$1:****@');
}

module.exports = { requireEnv, maskUri };
