import type { ErrorCode } from "@lockra/shared";

/** A failure to show: a cancelled check is the user's own choice, as on the lock screen. */
export function shown(code: ErrorCode | undefined): ErrorCode | undefined {
  return code === "biometric_cancelled" ? undefined : code;
}
