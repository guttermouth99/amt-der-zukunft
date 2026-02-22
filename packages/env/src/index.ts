function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required env var: ${key}`);
  return val;
}

function optional(key: string, fallback: string): string {
  return process.env[key] || fallback;
}

export function getServerEnv() {
  return {
    ANTHROPIC_API_KEY: required("ANTHROPIC_API_KEY"),
    SPRITE_URL: optional("BAITO_SPRITE_URL", "http://localhost:3000"),
    SPRITE_NAME: optional("SPRITE_NAME", "baito-research"),
  };
}

export function getPublicEnv() {
  return {
    SPRITE_URL:
      process.env.NEXT_PUBLIC_SPRITE_URL ??
      optional("BAITO_SPRITE_URL", "http://localhost:3000"),
  };
}
