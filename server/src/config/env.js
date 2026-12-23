import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env once without overwriting existing process.env values (important for tests & Render)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

function stripQuotes(str) {
  const s = String(str || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

const rawAdminHash = stripQuotes(process.env.ADMIN_PASSWORD_HASH);
const cleanedAdminHash = stripQuotes(rawAdminHash.replace(/^ADMIN_PASSWORD_HASH=/i, ''));
const cleanedAdminEmail = stripQuotes(process.env.ADMIN_EMAIL).toLowerCase();

const defaultOrigin = isProd ? 'https://hiddenwubian.vercel.app' : 'http://localhost:5173';
const rawOrigins = (process.env.CLIENT_ORIGIN || defaultOrigin).trim();
const allowedOrigins = rawOrigins
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const env = {
  nodeEnv,
  isProd,
  port: Number.parseInt(process.env.PORT || '3000', 10),
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  cookieSecret: (process.env.COOKIE_SECRET || 'dev_only_fallback_secret_change_in_prod').trim(),
  defaultCampusQuestion: (
    process.env.DEFAULT_CAMPUS_QUESTION || 'What is the short name of our university?'
  ).trim(),
  defaultCampusAnswer: (process.env.DEFAULT_CAMPUS_ANSWER || 'wub').trim(),
  adminEmail: cleanedAdminEmail,
  adminPasswordHash: cleanedAdminHash,
  clientOrigin: allowedOrigins[0] || defaultOrigin,
  allowedOrigins,
  meteredDomain: stripQuotes(process.env.METERED_DOMAIN),
  meteredApiKey: stripQuotes(process.env.METERED_API_KEY),
  turnstileSecretKey: stripQuotes(process.env.TURNSTILE_SECRET_KEY),
};

export function validateProductionEnv() {
  if (!env.isProd) return;
  const missing = [];
  if (!env.mongodbUri) missing.push('MONGODB_URI');
  if (!process.env.COOKIE_SECRET || env.cookieSecret.length < 24) {
    missing.push('COOKIE_SECRET (>= 24 chars)');
  }
  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}
