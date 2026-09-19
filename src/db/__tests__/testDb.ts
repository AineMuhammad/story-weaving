import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../schema";

// Tests run against the real Neon dev database provisioned for this project
// (DATABASE_URL) rather than a mock — the whole point is to prove genuine
// row-locking behavior under real concurrent connections. Never point this
// at a production database; `resetTables` wipes all story data.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
export const testDb = drizzle(pool, { schema });

export async function closeTestDb() {
  await pool.end();
}

export async function resetTables() {
  await pool.query("TRUNCATE TABLE sentences, stories RESTART IDENTITY CASCADE");
}
