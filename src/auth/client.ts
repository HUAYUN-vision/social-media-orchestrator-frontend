import type { Account, User } from './model';

export type AccountError =
  'failed' | 'unauthorized' | 'badPhoto' | 'badName' | 'expired' | 'invalid' | 'limited' | 'conflict';

type Result = {
  error?: AccountError;
  id?: string;
  account?: Account;
  user?: User;
  signedOut?: boolean;
  url?: string;
  ok?: boolean;
  verify?: boolean;
  setup?: { qr: string; secret: string };
  codes?: string[];
};

export async function requestAccount(path: string, data?: object): Promise<Result> {
  try {
    const form = data instanceof FormData;
    const response = await fetch(path, {
      method: data ? 'POST' : 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: !data || form ? undefined : { 'Content-Type': 'application/json' },
      body: form ? data : JSON.stringify(data),
    });
    const result = await response.json();
    return response.ok || result?.error ? result : { error: 'failed' };
  } catch {
    return { error: 'failed' };
  }
}
