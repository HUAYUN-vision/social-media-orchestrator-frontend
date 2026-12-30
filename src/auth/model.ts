export const providers = ['google', 'telegram'] as const;
export type Provider = (typeof providers)[number];

export function isProvider(value: unknown): value is Provider {
  return providers.some((provider) => provider === value);
}

export const photoDataPattern = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/;

export type User = {
  photoData?: string;
  photo?: string;
  id: string;
  provider: Provider;
  name: string;
};

export type Session = {
  user: User | null;
  providers: Provider[];
};

// Публичный идентификатор для сопоставления локального профиля с текущим входом.
export const profileCookie = 'smo_profile';
export const signedOut = 'signed-out';
export const sessionKey = 'auth:session:v1';

export type DeviceSession = {
  id: string;
  current: boolean;
  device: string | null;
  provider: Provider;
  created: number;
  seen: number;
};

export const promptPoints = [
  'login',
  'revoke',
  'policy',
  'methods',
  'socialAccounts',
  'createRule',
  'editRule',
  'deleteRule',
] as const;
export type PromptPoint = (typeof promptPoints)[number];

export type Account = {
  linked: Provider[];
  protected: boolean;
  prompts?: PromptPoint[];
  sessions: DeviceSession[];
};

export function isPromptPoint(value: unknown): value is PromptPoint {
  return promptPoints.some((point) => point === value);
}

// Старый кеш без списка означает прежнее поведение: код нужен во всех пунктах.
export function accountPrompts(account: { protected: boolean; prompts?: readonly string[] }): PromptPoint[] {
  if (!account.protected) return [];
  if (!account.prompts) return [...promptPoints];
  return promptPoints.filter((point) => account.prompts?.includes(point));
}

export const accountKeyPrefix = 'auth:account:';

export function accountKey(id: string) {
  return accountKeyPrefix + id;
}

function validDevice(value: unknown): value is DeviceSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as DeviceSession;
  return (
    typeof session.id === 'string' &&
    typeof session.current === 'boolean' &&
    (session.device === null || typeof session.device === 'string') &&
    isProvider(session.provider) &&
    typeof session.created === 'number' &&
    typeof session.seen === 'number'
  );
}

export function validAccount(value: unknown): value is Account {
  if (!value || typeof value !== 'object') return false;
  const account = value as Account;
  return (
    typeof account.protected === 'boolean' &&
    (account.prompts === undefined || (Array.isArray(account.prompts) && account.prompts.every(isPromptPoint))) &&
    Array.isArray(account.linked) &&
    account.linked.every(isProvider) &&
    Array.isArray(account.sessions) &&
    account.sessions.every(validDevice)
  );
}
