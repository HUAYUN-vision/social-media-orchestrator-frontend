import type { NextRequest } from 'next/server';

import type { PromptPoint } from '../model';
import { transaction } from './database';
import { asks, checkCode } from './factors';
import { json } from './http';

export function requireActionCode(request: NextRequest, owner: string, point: PromptPoint) {
  return transaction(() => {
    if (!asks(owner, point)) return null;
    const code = request.headers.get('x-authenticator-code');
    const error = code ? checkCode(owner, code) : 'required';
    return error ? json({ point, error }, error === 'limited' ? 429 : 428) : null;
  });
}
