import { connection, NextResponse } from 'next/server';

// connection() не даёт Cache Components отдать закэшированный ответ проверки живости.
export async function GET() {
  await connection();

  return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
}
