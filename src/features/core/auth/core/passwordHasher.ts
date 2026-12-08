import crypto from "node:crypto";
import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";

const ARGON2ID_PREFIX = "$argon2id$";

/** OWASP argon2id parameters (19 MiB, 2 passes, 1 lane), same as al-namer. */
const ARGON2_OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id (a const enum, unusable under isolatedModules)
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Precomputed argon2id hash (same parameters) of a throwaway string; never matches a user input. */
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$vPEJbf+/Ft5uI01506nxzA$owAvBhscXfMW0tN/UDhFVG6MLTB33nhQG7xqBzPxIQo";

const LEGACY_SCRYPT_KEY_LENGTH = 64;

/**
 * Hashes with argon2id. The PHC string carries its own salt and parameters,
 * so the `passwordSalt` column is not used for these hashes (it stays NOT NULL
 * and is still filled with `generateSalt()`).
 */
export function hashPassword(password: string): Promise<string> {
  return argon2Hash(password.normalize(), ARGON2_OPTIONS);
}

/** True for hashes made before the argon2id move (scrypt hex); re-hash them on the next sign-in. */
export function needsRehash(hashedPassword: string): boolean {
  return !hashedPassword.startsWith(ARGON2ID_PREFIX);
}

function hashLegacyScrypt(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password.normalize(),
      salt,
      LEGACY_SCRYPT_KEY_LENGTH,
      (error, hash) => {
        if (error) reject(error);
        else resolve(hash);
      },
    );
  });
}

async function verifyArgon2(
  password: string,
  hashedPassword: string,
): Promise<boolean> {
  try {
    return await argon2Verify(hashedPassword, password.normalize());
  } catch {
    return false;
  }
}

/** Verifies argon2id hashes and, for rows not yet upgraded, the legacy scrypt hash with its salt. */
export async function comparePasswords({
  password,
  salt,
  hashedPassword,
}: {
  password: string;
  salt: string;
  hashedPassword: string;
}): Promise<boolean> {
  if (!needsRehash(hashedPassword)) {
    return verifyArgon2(password, hashedPassword);
  }

  const inputBuffer = await hashLegacyScrypt(password, salt);
  const storedBuffer = Buffer.from(hashedPassword, "hex");

  // timingSafeEqual throws on mismatched lengths instead of returning false —
  // guard it so a corrupted/foreign hash fails the comparison, not the request.
  if (inputBuffer.length !== storedBuffer.length) return false;

  return crypto.timingSafeEqual(inputBuffer, storedBuffer);
}

/** Runs one argon2 verify against a fixed hash so unknown users cost the same as wrong passwords. */
export async function verifyDummyPassword(password: string): Promise<false> {
  await verifyArgon2(password, DUMMY_PASSWORD_HASH);
  return false;
}

export function generateSalt() {
  return crypto.randomBytes(16).toString("hex");
}
