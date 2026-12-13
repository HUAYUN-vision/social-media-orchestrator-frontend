import { z } from 'zod';

// Публичные переменные (NEXT_PUBLIC_*) встраиваются в клиентский бандл при сборке,
// поэтому к ним обращаемся явно, а не через перебор process.env.
// SITE_URL сюда не входит: это не NEXT_PUBLIC_*, его читает site-origin.ts на запросе.
const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().default('Social Media Orchestrator'),
});

export const publicEnv = publicEnvSchema.parse({
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
});
