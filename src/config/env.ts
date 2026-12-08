const REQUIRED = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_VERIFICATION_SECRET', 'REDIS_URL'] as const;

export function validateEnv(env: Record<string, unknown>) {
  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`Env belum diisi: ${missing.join(', ')}`);
  for (const k of ['JWT_ACCESS_SECRET', 'JWT_VERIFICATION_SECRET'] as const) {
    if (String(env[k]).length < 32) throw new Error(`${k} minimal 32 karakter`);
  }
  return env;
}
