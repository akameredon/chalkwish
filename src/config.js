import path from 'node:path';

const env = process.env;

// Fail loud: a half-configured money app must not start.
export function loadConfig(overrides = {}) {
  const c = {
    port: Number(env.PORT || 3000),
    baseUrl: env.BASE_URL || `http://localhost:${env.PORT || 3000}`,
    dataDir: path.resolve(env.DATA_DIR || 'data'),
    demo: env.DEMO_MODE === 'true',
    production: env.NODE_ENV === 'production',
    paystackKey: env.PAYSTACK_SECRET_KEY || '',
    supabaseUrl: env.SUPABASE_URL || '',
    supabaseSecretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SECRET_KEY_VALUE || '',
    adminPassword: env.ADMIN_PASSWORD || '',
    sessionSecret: env.SESSION_SECRET || '',
    ...overrides,
  };
  if (c.demo && c.production) throw new Error('DEMO_MODE cannot run with NODE_ENV=production');
  if (c.sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  if (c.adminPassword.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters');
  if (!c.demo && !c.paystackKey) throw new Error('PAYSTACK_SECRET_KEY is required (or set DEMO_MODE=true)');
  if (!c.demo && (!c.supabaseUrl || !c.supabaseSecretKey)) {
    throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required; SQLite is not supported');
  }
  if (c.production && !c.baseUrl.startsWith('https://')) throw new Error('BASE_URL must be https in production');
  return c;
}
