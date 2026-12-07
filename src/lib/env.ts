import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }
  return value;
}

export const serverEnv = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseSecretKey: () => required("SUPABASE_SECRET_KEY"),
  anthropicApiKey: () => required("ANTHROPIC_API_KEY"),
  anthropicModel: () => process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
  /** Password for /eval. When unset, the eval is turned off. */
  evalPassword: () => process.env.EVAL_PASSWORD || null,
  /** Sarvam AI key for voice notes. When unset, voice notes fail with the "dobara boliye" reply. */
  sarvamApiKey: () => process.env.SARVAM_API_KEY || null,
  sarvamSttModel: () => process.env.SARVAM_STT_MODEL || "saaras:v3",
};
