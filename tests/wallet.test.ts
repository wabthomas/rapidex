import { describe, it, expect } from "vitest";
import { validateWalletAddress } from "@/lib/domain/wallet";
import { sha256Hex, sha256d } from "@/lib/domain/sha256";

/**
 * Validation des adresses par réseau — adresses réelles et corrompues.
 */

describe("SHA-256 (implémentation pure)", () => {
  it("vecteur officiel « abc »", () => {
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("vecteur officiel chaîne vide", () => {
    expect(sha256Hex(new TextEncoder().encode(""))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("double SHA-256 diffère du simple", () => {
    const data = new TextEncoder().encode("hello");
    expect(sha256d(data)).not.toEqual(sha256Hex(data));
    expect(sha256d(data)).toHaveLength(32);
  });
});

describe("adresses Bitcoin", () => {
  const validLegacy = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"; // genesis
  const validBech32 = "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh";

  it("accepte une adresse legacy Base58Check valide", () => {
    const r = validateWalletAddress("BTC", validLegacy);
    expect(r.valid).toBe(true);
  });

  it("accepte une adresse Bech32 valide", () => {
    const r = validateWalletAddress("BTC", validBech32);
    expect(r.valid).toBe(true);
  });

  it("rejette une adresse legacy avec checksum corrompu", () => {
    const r = validateWalletAddress("BTC", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb");
    expect(r.valid).toBe(false);
    expect(r.code).toBe("BAD_CHECKSUM");
  });

  it("rejette une adresse Bech32 corrompue", () => {
    const r = validateWalletAddress("BTC", "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlx");
    expect(r.valid).toBe(false);
  });

  it("rejette une chaîne vide", () => {
    expect(validateWalletAddress("BTC", "").code).toBe("EMPTY");
  });
});

describe("adresses EVM (ETH/BSC/POLYGON)", () => {
  const addr = "0x52908400098527886E0F7030069857D2E4169EE7";

  it("accepte 0x + 40 hex", () => {
    for (const net of ["ETH", "BSC", "POLYGON"]) {
      expect(validateWalletAddress(net, addr).valid).toBe(true);
    }
  });

  it("rejette longueur incorrecte", () => {
    const r = validateWalletAddress("ETH", "0x52908400098527886E0F7030069857D2E4169");
    expect(r.valid).toBe(false);
    expect(r.code).toBe("INVALID_LENGTH");
  });

  it("rejette caractères non hex", () => {
    const r = validateWalletAddress("ETH", "0xZZ2908400098527886E0F7030069857D2E4169EE7");
    expect(r.valid).toBe(false);
  });
});

describe("adresses TRON", () => {
  // Adresse construite et vérifiée localement : payload 0x41 + SHA-256(adresse de test)
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function b58encode(bytes: Uint8Array): string {
    let zeros = 0;
    for (const b of bytes) { if (b === 0) zeros++; else break; }
    const digits: number[] = [0];
    for (const b of bytes) {
      let carry = b;
      for (let i = 0; i < digits.length; i++) {
        carry += digits[i] << 8;
        digits[i] = carry % 58;
        carry = (carry / 58) | 0;
      }
      while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
    }
    let out = "1".repeat(zeros);
    for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
    return out;
  }
  const payload = new Uint8Array(21);
  payload[0] = 0x41;
  payload.set(new TextEncoder().encode("mg-exchange-demo").slice(0, 20), 1);
  const checksum = sha256d(payload).subarray(0, 4);
  const validBytes = new Uint8Array([...payload, ...checksum]);
  const valid = b58encode(validBytes);

  it("construit une adresse TRON Base58Check valide (0x41)", () => {
    expect(valid.startsWith("T")).toBe(true);
    expect(validateWalletAddress("TRON", valid).valid).toBe(true);
  });

  it("rejette checksum corrompu", () => {
    const corrupted = valid.slice(0, -1) + (valid.endsWith("2") ? "3" : "2");
    const r = validateWalletAddress("TRON", corrupted);
    expect(r.valid).toBe(false);
    expect(r.code).toBe("BAD_CHECKSUM");
  });

  it("rejette une adresse EVM donnée pour TRON", () => {
    const r = validateWalletAddress("TRON", "0x52908400098527886E0F7030069857D2E4169EE7");
    expect(r.valid).toBe(false);
  });
});

describe("adresses Solana", () => {
  const valid = "So11111111111111111111111111111111111111112";

  it("accepte une adresse 32 octets Base58", () => {
    expect(validateWalletAddress("SOL", valid).valid).toBe(true);
  });

  it("rejette une adresse de longueur/taille incorrecte", () => {
    const r = validateWalletAddress("SOL", "1111111111111111111111111111111");
    expect(r.valid).toBe(false);
  });
});

describe("réseau inconnu", () => {
  it("refuse un réseau non supporté", () => {
    const r = validateWalletAddress("DOGE", "abc");
    expect(r.valid).toBe(false);
    expect(r.reason).toContain("non pris en charge");
  });
});
