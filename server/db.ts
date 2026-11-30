import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err: any) => {
  if (err.code === '28P01' || err.message?.includes('password authentication failed')) {
    console.error(`\n${'='.repeat(70)}`);
    console.error('❌ PostgreSQL 비밀번호 인증 실패!');
    console.error('');
    console.error('원인: .env의 PGPASSWORD와 PostgreSQL 실제 비밀번호가 다릅니다.');
    console.error('');
    console.error('해결 방법 (택 1):');
    console.error('  1. 볼륨 초기화 후 재설치:');
    console.error('     docker compose down -v && docker compose up -d --build');
    console.error('');
    console.error('  2. 기존 볼륨의 비밀번호 변경:');
    console.error('     docker exec bigdata-postgres psql -U admin -d bigdata_analysis \\');
    console.error('       -c "ALTER USER admin WITH PASSWORD \'<.env의 PGPASSWORD>\';"');
    console.error(`${'='.repeat(70)}\n`);
  } else {
    console.error('PostgreSQL pool error:', err.message);
  }
});

export const db = drizzle(pool, { schema });
export { pool };
