import { createHash, timingSafeEqual } from "node:crypto";

const MIN = 8;
/** Codes get read out over the phone, so capitals, spaces and dashes do not matter. */
const tidy = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const digest = (s: string) => createHash("sha256").update(s).digest();
const codes = () => (process.env.INVITE_CODES ?? "").split(",").map(tidy).filter((c) => c.length >= MIN);

/** Without codes, sign-up is open while developing and closed in production. */
export function signupMode(): "open" | "invite" | "closed" {
  if (codes().length) return "invite";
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
  return signupMode() === "closed" ? "No INVITE_CODES are set, so new schools cannot sign up." : null;
}
