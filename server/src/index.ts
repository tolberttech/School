import { buildApp } from "./app";
import { openDb } from "./db";

if (process.env.NODE_ENV === "production") {
  for (const k of ["DATABASE_URL", "APP_ORIGIN"])
    if (!process.env[k]) { console.error(`${k} must be set in production. See .env.example.`); process.exit(1); }
}
const { db, close } = await openDb(process.env.DATABASE_URL);
const app = await buildApp(db, { logger: true });
await app.listen({ port: Number(process.env.PORT || 3000), host: "0.0.0.0" });

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.once(sig, async () => { await app.close(); await close(); process.exit(0); });
