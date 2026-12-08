import crypto from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  comparePasswords,
  generateSalt,
  hashPassword,
  needsRehash,
  verifyDummyPassword,
} from "@/features/core/auth/core/passwordHasher";

/** The pre-argon2 hash: scrypt at Node defaults, 64-byte key, hex. */
function legacyScryptHash(password: string, salt: string) {
  return crypto.scryptSync(password.normalize(), salt, 64).toString("hex");
}

describe("passwordHasher", () => {
  it("hashes new passwords with argon2id at the OWASP parameters", async () => {
    const hash = await hashPassword("correct horse battery staple");

    expect(hash.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(needsRehash(hash)).toBe(false);
    await expect(
      comparePasswords({
        password: "correct horse battery staple",
        salt: generateSalt(),
        hashedPassword: hash,
      }),
    ).resolves.toBe(true);
    await expect(
      comparePasswords({
        password: "wrong password",
        salt: generateSalt(),
        hashedPassword: hash,
      }),
    ).resolves.toBe(false);
  });

  it("still verifies legacy scrypt hashes and marks them for rehash", async () => {
    const salt = generateSalt();
    const legacy = legacyScryptHash("legacy password 1", salt);

    expect(needsRehash(legacy)).toBe(true);
    await expect(
      comparePasswords({
        password: "legacy password 1",
        salt,
        hashedPassword: legacy,
      }),
    ).resolves.toBe(true);
    await expect(
      comparePasswords({
        password: "legacy password 2",
        salt,
        hashedPassword: legacy,
      }),
    ).resolves.toBe(false);
  });

  it("fails closed on a corrupted hash instead of throwing", async () => {
    await expect(
      comparePasswords({
        password: "anything",
        salt: generateSalt(),
        hashedPassword: "abcd",
      }),
    ).resolves.toBe(false);
  });

  it("dummy verification never matches", async () => {
    await expect(verifyDummyPassword("anything")).resolves.toBe(false);
  });
});
