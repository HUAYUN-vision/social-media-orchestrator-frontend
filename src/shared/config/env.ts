import { z } from 'zod';

// Публичные переменные (NEXT_PUBLIC_*) встраиваются в клиентский бандл при сборке,
// поэтому к ним обращаемся явно, а не через перебор process.env.
const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().default('Social Media Orchestrator'),
});

export const publicEnv = publicEnvSchema.parse({
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
});
