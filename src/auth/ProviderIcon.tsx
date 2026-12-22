import type { Provider } from './model';

export function ProviderIcon({ provider }: { provider: Provider }) {
  return provider === 'google' ? (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
      <path
        fill="#4285f4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"
      />
      <path
        fill="#34a853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path fill="#fbbc05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9z" />
      <path
        fill="#ea4335"
        d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15C17.44 2.07 14.96 1 12 1a11 11 0 0 0-9.82 6.05l3.66 2.84C6.71 7.29 9.14 5.36 12 5.36Z"
      />
    </svg>
  ) : (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="12" fill="#229ed9" />
      <path
        fill="white"
        d="M5 11.5 18 6.4q1.2-.5.9 1L17 17.6q-.2 1.2-1.4.5l-4.3-3.2q-1-.7 0-1.5l4.6-4.2q.5-.6-.3-.2l-6.7 4.2q-.6.4-1.4.1L5 12.5q-1.3-.4 0-1"
      />
    </svg>
  );
}
