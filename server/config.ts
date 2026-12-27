import { z } from 'zod';

export type ServerConfig = {
  port: number;
  googleClientId?: string;
  auth?: { username: string; password: string };
};

/** O compose repassa variável não definida como texto vazio: vale o mesmo que ausente. */
const optionalEnv = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema.optional());

const envSchema = z
  .object({
    PORT: optionalEnv(z.coerce.number('PORT precisa ser um número.').int().min(1).max(65_535)),
    // Vai para dentro do HTML: só os caracteres que um Client ID usa.
    GOOGLE_CLIENT_ID: optionalEnv(
      z.string().trim().regex(/^[\w.-]+$/, 'GOOGLE_CLIENT_ID tem caracteres inválidos. Copie o Client ID sem aspas.'),
    ),
    BASIC_AUTH_USER: optionalEnv(z.string().regex(/^[^:]+$/, 'BASIC_AUTH_USER não pode ter dois-pontos.')),
    BASIC_AUTH_PASSWORD: optionalEnv(z.string()),
  })
  // Só metade da configuração deixaria o app aberto sem ninguém perceber.
  .refine((env) => (env.BASIC_AUTH_USER === undefined) === (env.BASIC_AUTH_PASSWORD === undefined), {
    message: 'Defina BASIC_AUTH_USER e BASIC_AUTH_PASSWORD juntas, ou nenhuma das duas.',
  });

/** Lança um erro com mensagens legíveis (sem os valores) se alguma variável for inválida. */
export function readServerConfig(env: Record<string, string | undefined>): ServerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Configuração inválida:\n${parsed.error.issues.map((issue) => `- ${issue.message}`).join('\n')}`);
  }
  const { PORT, GOOGLE_CLIENT_ID, BASIC_AUTH_USER, BASIC_AUTH_PASSWORD } = parsed.data;
  return {
    port: PORT ?? 8080,
    ...(GOOGLE_CLIENT_ID !== undefined ? { googleClientId: GOOGLE_CLIENT_ID } : {}),
    ...(BASIC_AUTH_USER !== undefined && BASIC_AUTH_PASSWORD !== undefined
      ? { auth: { username: BASIC_AUTH_USER, password: BASIC_AUTH_PASSWORD } }
      : {}),
  };
}
