import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { attachDatabasePool } from "@vercel/functions";
import * as schema from "./schema";

// Lazy singleton: `next build` evaluates modules at build time, before
// DATABASE_URL exists on a fresh deploy, so the pool must not be created
// at import time. See src/db/README note in the skill this was copied from.
let _pool: Pool | null = null;

function getPool() {
  if (!_pool) {
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    });
    // Lets Fluid Compute suspend the function instance without leaking the
    // pool's open sockets between invocations.
    attachDatabasePool(_pool);
  }
  return _pool;
}

let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getDb() {
  if (!_db) {
    _db = drizzle(getPool(), { schema });
  }
  return _db;
}

export type Db = ReturnType<typeof getDb>;
