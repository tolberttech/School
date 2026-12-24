import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";

const MIN = 8;
const OWNER_MIN = 12;
/** Codes get read out over the phone, so capitals, spaces and dashes do not matter. */
export const tidy = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const digest = (s: string) => createHash("sha256").update(s).digest();
const codes = () => (process.env.INVITE_CODES ?? "").split(",").map(tidy).filter((c) => c.length >= MIN);

const ownerPassword = () => {
  const p = (process.env.OWNER_PASSWORD ?? "").trim();
  return p.length >= OWNER_MIN ? p : null;
};
export const ownerEnabled = () => ownerPassword() != null;

/** With no owner and no codes, sign-up is open while developing and closed in production. */
export function signupMode(): "open" | "invite" | "closed" {
  if (codes().length || ownerEnabled()) return "invite";
  // Codes that are all too short must not leave the door open.
  return process.env.NODE_ENV === "production" || process.env.INVITE_CODES?.trim() ? "closed" : "open";
}

export function validInvite(code: string): boolean {
  const given = digest(tidy(code));
  return codes().map((c) => timingSafeEqual(digest(c), given)).some(Boolean);
}

export function inviteWarning(): string | null {
  const short = (process.env.INVITE_CODES ?? "").split(",").filter((c) => c.trim() && tidy(c).length < MIN).length;
  if (short) return `${short} invite code(s) ignored: each needs at least ${MIN} letters or digits.`;
  if (process.env.OWNER_PASSWORD?.trim() && !ownerEnabled())
    return `OWNER_PASSWORD ignored: it needs at least ${OWNER_MIN} characters.`;
  return signupMode() === "closed" ? "No OWNER_PASSWORD is set, so new schools cannot sign up." : null;
}

// Owner sessions are signed with a key made from the password, so changing the password ends them all.
let cached: { password: string; key: Buffer } | null = null;
function signingKey(): Buffer | null {
  const password = ownerPassword();
  if (!password) return null;
  if (cached?.password !== password) cached = { password, key: scryptSync(password, "rollbook-owner-session", 32) };
  return cached.key;
}
const sign = (key: Buffer, exp: string) => createHmac("sha256", key).update(exp).digest("base64url");

export function ownerSignIn(password: string, hours: number): string | null {
  const [real, key] = [ownerPassword(), signingKey()];
  if (!real || !key || !timingSafeEqual(digest(password.trim()), digest(real))) return null;
  const exp = String(Date.now() + hours * 36e5);
  return `${exp}.${sign(key, exp)}`;
}
export function ownerSession(token: string | undefined): boolean {
  const key = signingKey();
  const [exp, mac] = (token ?? "").split(".");
  if (!key || !exp || !mac) return false;
  return timingSafeEqual(digest(mac), digest(sign(key, exp))) && Number(exp) > Date.now();
}
