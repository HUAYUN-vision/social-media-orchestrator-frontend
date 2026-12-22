import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

import { localOrigin, telegramCallback, telegramDevOrigin } from '../src/auth/telegram-dev';

const origin = telegramDevOrigin();
if (!origin) throw new Error('Задайте TELEGRAM_DEV_ORIGIN в .env.local');

// Туннель не даёт доступ к dev-серверу. Только браузер переходит на localhost,
// где осталась HttpOnly-cookie с state и PKCE verifier.
const relay = createServer((request, response) => {
  const input = URL.parse(request.url ?? '/', origin);
  if (request.method !== 'GET' || input?.origin !== origin || input.pathname !== telegramCallback) {
    response.writeHead(404).end();
    return;
  }
  const target = new URL(telegramCallback, localOrigin);
  for (const key of ['state', 'code', 'error', 'iss']) {
    const value = input.searchParams.get(key);
    if (value) target.searchParams.set(key, value);
  }
  response
    .writeHead(303, {
      Location: target.href,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    })
    .end();
});

relay.listen(0, '127.0.0.1', () => {
  const address = relay.address();
  if (!address || typeof address === 'string') throw new Error('Не удалось открыть локальный порт');
  const tunnel = spawn('ngrok', ['http', 'http://127.0.0.1:' + address.port, '--url', origin, '--inspect=false'], {
    stdio: 'inherit',
  });
  tunnel.on('error', () => {
    console.error('Не удалось запустить ngrok. Проверьте установку ngrok CLI.');
    process.exitCode = 1;
  });
  tunnel.on('close', (code) => {
    relay.close();
    process.exitCode = code ?? 1;
  });
  process.once('SIGTERM', () => tunnel.kill());
  process.once('SIGINT', () => tunnel.kill());
});
