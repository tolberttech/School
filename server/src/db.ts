import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { SQL } from "drizzle-orm";
import { drizzle as pgDrizzle } from "drizzle-orm/node-postgres";
import { migrate as pgMigrate } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { drizzle as liteDrizzle } from "drizzle-orm/pglite";
import { migrate as liteMigrate } from "drizzle-orm/pglite/migrator";
import pg from "pg";
import * as schema from "./schema";

export type DB = PgDatabase<any, typeof schema>;

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../..");
const migrationsFolder = path.join(ROOT, "server/migrations");

/** Real Postgres when a URL is given; otherwise an embedded one kept at `dataDir` ("memory://" in tests). */
export async function openDb(url: string | undefined, dataDir = path.join(ROOT, ".data/pg")) {
  if (url) {
    const pool = new pg.Pool({
      connectionString: url,
      ssl: process.env.DATABASE_SSL === "1" ? true : undefined,
    });
    const db = pgDrizzle(pool, { schema });
    await pgMigrate(db, { migrationsFolder });
    return { db: db as unknown as DB, close: () => pool.end() };
  }
  if (!dataDir.startsWith("memory:") && !existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  const db = liteDrizzle(lite, { schema });
  await liteMigrate(db, { migrationsFolder });
  return { db: db as unknown as DB, close: () => lite.close() };
}

/** Raw query helper. Both drivers answer with `{ rows }`. */
export async function query<T>(db: DB, q: SQL): Promise<T[]> {
  return ((await db.execute(q)) as unknown as { rows: T[] }).rows;
}
