const api = 'https://www.googleapis.com';
let credential: { value: string; until: number } | undefined;

async function accessToken() {
  if (credential && Date.now() < credential.until) return credential.value;
  const { MEDIA_DRIVE_CLIENT_ID, MEDIA_DRIVE_CLIENT_SECRET, MEDIA_DRIVE_REFRESH_TOKEN } = process.env;
  if (!MEDIA_DRIVE_CLIENT_ID || !MEDIA_DRIVE_CLIENT_SECRET || !MEDIA_DRIVE_REFRESH_TOKEN)
    throw Error('Media Drive credentials are missing');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: MEDIA_DRIVE_CLIENT_ID,
      client_secret: MEDIA_DRIVE_CLIENT_SECRET,
      refresh_token: MEDIA_DRIVE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error('Media Drive authorization failed');
  const data = await response.json();
  credential = { value: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 };
  return credential.value;
}

async function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer ' + (await accessToken()));
  return fetch(api + path, { cache: 'no-store', signal: AbortSignal.timeout(120000), ...init, headers });
}

export async function driveId() {
  const r = await request('/drive/v3/files/generateIds?count=1');
  if (!r.ok) throw Error('Drive unavailable');
  return String((await r.json()).ids[0]);
}

export async function driveSession(id: string, name: string, mime: string, size: number) {
  const folder = process.env.MEDIA_DRIVE_FOLDER_ID;
  if (!folder) throw Error('Media Drive folder missing');
  const response = await request('/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,size', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Upload-Content-Length': String(size),
      'X-Upload-Content-Type': mime,
    },
    body: JSON.stringify({ id, name, mimeType: mime, parents: [folder] }),
  });
  const session = response.headers.get('location');
  if (!response.ok || !session || new URL(session).origin !== api) throw Error('Drive session unavailable');
  return session;
}

export async function drivePart(
  session: string,
  id: string,
  offset: number,
  size: number,
  bytes: Uint8Array<ArrayBuffer>,
) {
  const end = offset + bytes.length;
  const authorization = 'Bearer ' + (await accessToken());
  let next = offset;
  for (let attempt = 0; attempt < 3; attempt++) {
    const send = (probe: boolean) =>
      fetch(session, {
        method: 'PUT',
        redirect: 'manual',
        signal: AbortSignal.timeout(120000),
        headers: {
          Authorization: authorization,
          'Content-Range': probe ? `bytes */${size}` : `bytes ${next}-${end - 1}/${size}`,
        },
        body: probe ? new Uint8Array(0) : bytes.subarray(next - offset),
      });
    let r = await send(false).catch(() => undefined);
    if (!r || r.status >= 500) r = await send(true);
    if (end === size && r.ok) {
      const data = await r.json();
      if (data.id === id && Number(data.size) === size) return;
    }
    if (r.status !== 308) break;
    const range = r.headers.get('range');
    const confirmed = range && /^bytes=0-\d+$/.test(range) ? Number(range.slice(8)) + 1 : 0;
    if (confirmed === end && end < size) return;
    if (confirmed < offset || confirmed >= end) break;
    next = confirmed;
  }
  throw Error('Drive did not confirm upload');
}

export function driveRead(id: string, range?: string | null) {
  return request('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', {
    headers: range ? { Range: range } : {},
    signal: undefined,
  });
}
export async function driveDelete(id: string) {
  const r = await request('/drive/v3/files/' + encodeURIComponent(id) + '?supportsAllDrives=true', {
    method: 'DELETE',
  });
  if (!r.ok && r.status !== 404) throw Error('Drive deletion failed');
}
