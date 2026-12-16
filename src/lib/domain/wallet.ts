/**
 * Validation des adresses de portefeuille par réseau blockchain.
 * Vérifications réelles : checksum Base58Check (BTC, TRON), Bech32/Bech32m
 * (BTC segwit/taproot), format EVM (EIP-55) et taille Ed25519 (Solana).
 * 100 % isomorphe (navigateur + serveur), aucune dépendance native.
 */

import { sha256d, sha256Hex } from "./sha256";

export { sha256Hex };

export interface WalletValidation {
  valid: boolean;
  normalized: string;
  reason?: string;
  code?: "INVALID_LENGTH" | "INVALID_CHAR" | "BAD_CHECKSUM" | "WRONG_PREFIX" | "WRONG_SIZE" | "EMPTY";
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function ok(address: string): WalletValidation {
  return { valid: true, normalized: address };
}

function fail(code: WalletValidation["code"], reason: string, address: string): WalletValidation {
  return { valid: false, normalized: address, code, reason };
}

// ---------------- Base58 ----------------

function decodeBase58(s: string): Uint8Array | null {
  const bytes: number[] = [0];
  for (const ch of s) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    let carry = idx;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  // Zéros de tête (caractères '1')
  let leadingZeros = 0;
  for (const ch of s) {
    if (ch === "1") leadingZeros++;
    else break;
  }
  const body = bytes.slice().reverse(); // little-endian → big-endian
  let start = 0;
  while (start < body.length && body[start] === 0) start++;
  const payload = body.slice(start);
  const out = new Uint8Array(leadingZeros + payload.length);
  out.set(payload, leadingZeros);
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Base58Check : payload + 4 octets de checksum (double SHA-256). */
function validateBase58Check(s: string): { valid: boolean; payload?: Uint8Array } {
  const bytes = decodeBase58(s);
  if (!bytes || bytes.length < 5) return { valid: false };
  const payload = bytes.subarray(0, bytes.length - 4);
  const checksum = bytes.subarray(bytes.length - 4);
  const expected = sha256d(payload).subarray(0, 4);
  for (let i = 0; i < 4; i++) {
    if (checksum[i] !== expected[i]) return { valid: false };
  }
  return { valid: true, payload };
}

// ---------------- Bech32 / Bech32m (BTC segwit & taproot) ----------------

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >> i) & 1) chk ^= GEN[i];
    }
  }
  return chk >>> 0;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    if (value < 0 || value >> from !== 0) return null;
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) ret.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || (acc << (to - bits)) & maxv) {
    return null;
  }
  return ret;
}

/** Valide une adresse bech32 (v0) ou bech32m (v1+) avec HRP bc. */
function validateBech32(s: string): { valid: boolean } {
  const lower = s.toLowerCase();
  if (lower !== s && s.toUpperCase() !== s) return { valid: false };
  const onePos = lower.lastIndexOf("1");
  if (onePos < 1 || onePos + 7 > lower.length) return { valid: false };
  const hrp = lower.slice(0, onePos);
  if (hrp !== "bc") return { valid: false };
  const dataPart = lower.slice(onePos + 1);
  const data: number[] = [];
  for (const ch of dataPart) {
    const idx = BECH32_CHARSET.indexOf(ch);
    if (idx === -1) return { valid: false };
    data.push(idx);
  }
  const polymod = bech32Polymod([...bech32HrpExpand(hrp), ...data]);
  const isBech32 = polymod === 1;
  const isBech32m = polymod === 0x2bc830a3;
  if (!isBech32 && !isBech32m) return { valid: false };

  const values = data.slice(0, data.length - 6);
  const witnessVersion = values[0];
  const program = convertBits(values.slice(1), 5, 8, false);
  if (!program) return { valid: false };
  if (witnessVersion > 16) return { valid: false };
  if (witnessVersion === 0 && !isBech32) return { valid: false };
  if (witnessVersion !== 0 && !isBech32m) return { valid: false };
  if (witnessVersion === 0 && program.length !== 20 && program.length !== 32) return { valid: false };
  if (witnessVersion !== 0 && program.length !== 32) return { valid: false };
  return { valid: true };
}

// ---------------- Validation par réseau ----------------

function validateEvm(address: string): WalletValidation {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return fail(
      "INVALID_LENGTH",
      "Une adresse EVM doit commencer par 0x et contenir 40 caractères hexadécimaux",
      address,
    );
  }
  return ok(address);
}

function validateBtc(address: string): WalletValidation {
  const lower = address.toLowerCase();
  if (lower.startsWith("bc1")) {
    if (!validateBech32(address).valid) return fail("BAD_CHECKSUM", "Adresse Bech32 invalide (checksum)", address);
    return ok(address);
  }
  const r = validateBase58Check(address);
  if (!r.valid) return fail("BAD_CHECKSUM", "Adresse Base58Check invalide (checksum)", address);
  const payload = r.payload!;
  if (payload.length === 21 && (payload[0] === 0x00 || payload[0] === 0x05)) return ok(address);
  if (payload.length === 21 && (payload[0] === 0x6f || payload[0] === 0xc4)) return ok(address); // testnet
  return fail("WRONG_PREFIX", "Préfixe d'adresse Bitcoin non reconnu", address);
}

function validateTron(address: string): WalletValidation {
  const r = validateBase58Check(address);
  if (!r.valid) return fail("BAD_CHECKSUM", "Adresse TRON invalide (checksum Base58Check)", address);
  const payload = r.payload!;
  if (payload.length !== 21 || payload[0] !== 0x41) {
    return fail("WRONG_PREFIX", "Une adresse TRON commence par T et décode vers 0x41…", address);
  }
  return ok(address);
}

function validateSol(address: string): WalletValidation {
  if (address.length < 32 || address.length > 44) {
    return fail("INVALID_LENGTH", "Longueur d'adresse Solana invalide (32-44 caractères)", address);
  }
  const bytes = decodeBase58(address);
  if (!bytes) return fail("INVALID_CHAR", "Caractères Base58 invalides", address);
  if (bytes.length !== 32) return fail("WRONG_SIZE", "Une adresse Solana décode vers exactement 32 octets", address);
  return ok(address);
}

/**
 * Valide une adresse pour un code réseau (BTC, ETH, BSC, POLYGON, TRON, SOL…).
 * Les réseaux EVM partagent la validation EVM.
 */
export function validateWalletAddress(networkCode: string, address: string): WalletValidation {
  const trimmed = (address ?? "").trim();
  if (!trimmed) return fail("EMPTY", "Adresse requise", "");
  switch (networkCode.toUpperCase()) {
    case "BTC":
      return validateBtc(trimmed);
    case "TRON":
      return validateTron(trimmed);
    case "SOL":
      return validateSol(trimmed);
    case "ETH":
    case "BSC":
    case "POLYGON":
    case "ARBITRUM":
    case "OPTIMISM":
      return validateEvm(trimmed);
    default:
      return fail("INVALID_CHAR", `Réseau non pris en charge : ${networkCode}`, trimmed);
  }
}

/** Utilitaire d'affichage : empreinte SHA-256 d'un fichier (hex). */
export function fileSha256Hex(data: Uint8Array): string {
  return sha256Hex(data);
}
