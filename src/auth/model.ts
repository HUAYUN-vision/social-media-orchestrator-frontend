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

export type Account = {
  linked: Provider[];
  protected: boolean;
  sessions: DeviceSession[];
};
