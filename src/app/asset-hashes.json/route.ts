import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { connection, NextResponse } from 'next/server';

export async function GET() {
  await connection();

  try {
    const file = await readFile(path.join(process.cwd(), '.next/asset-hashes.json'), 'utf8');
    return new NextResponse(file, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Asset hashes are not generated yet' }, { status: 404 });
  }
}
