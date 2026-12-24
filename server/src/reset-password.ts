/** For when an administrator is locked out: npm run reset-password -- 0770123456 */
import { resetPassword } from "./auth";
import { openDb } from "./db";

const who = process.argv[2];
if (!who) { console.error("Usage: npm run reset-password -- <email or phone>"); process.exit(1); }
const { db, close } = await openDb(process.env.DATABASE_URL);
console.log(`Temporary password for ${who}: ${await resetPassword(db, who)}`);
await close();
