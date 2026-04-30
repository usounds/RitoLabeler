import { describe, expect, it, vi, beforeEach } from "vitest";
import * as crypto from "../crypto.js";
import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import * as ui8 from "uint8arrays";

describe("crypto", () => {
    beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); });

	it("covers parsePrivateKey hex and b64url", () => {
		expect(crypto.parsePrivateKey("0".repeat(64))).toBeInstanceOf(Uint8Array);
		expect(crypto.parsePrivateKey("A".repeat(43))).toBeInstanceOf(Uint8Array);
	});

	it("covers formatDidKey P256 and K256", () => {
		const pub = new Uint8Array(33).fill(2);
		expect(crypto.formatDidKey(crypto.P256_JWT_ALG, pub).startsWith("did:key")).toBe(true);
		expect(crypto.formatDidKey(crypto.SECP256K1_JWT_ALG, pub).startsWith("did:key")).toBe(true);
	});

    describe("resolveDidToKeyMaterial branches", () => {
        const mock = (key: string) => (global.fetch as any).mockResolvedValueOnce(new Response(JSON.stringify({ signing_key: key })));

        it("covers various multibase formats and caching", async () => {
            // K256
            const pub = k256.getPublicKey(new Uint8Array(32).fill(1));
            const k1 = "z" + ui8.toString(ui8.concat([new Uint8Array([0xe7, 0x01]), pub]), "base58btc");
            mock(k1);
            const r1 = await crypto.resolveDidToKeyMaterial("did:plc:1", true);
            expect(r1.alg).toBe(crypto.SECP256K1_JWT_ALG);

            // Cache hit
            const r2 = await crypto.resolveDidToKeyMaterial("did:plc:1", false);
            expect(r2.keyBytes).toEqual(r1.keyBytes);

            // P256
            const k2 = "z" + ui8.toString(ui8.concat([new Uint8Array([0x80, 0x24]), pub]), "base58btc");
            mock(k2);
            expect((await crypto.resolveDidToKeyMaterial("did:plc:2", true)).alg).toBe(crypto.P256_JWT_ALG);

            // Guess/Prefix
            mock("zQ3abc");
            expect((await crypto.resolveDidToKeyMaterial("did:plc:3", true)).alg).toBe(crypto.SECP256K1_JWT_ALG);
        });

        it("throws on unsupported multibase", async () => {
            mock("xINVALID");
            await expect(crypto.resolveDidToKeyMaterial("did:plc:4", true)).rejects.toThrow();
        });
    });

    describe("verifyJwt branches", () => {
        it("covers validation branches including signature check", async () => {
            const priv = new Uint8Array(32).fill(1);
            const pub = k256.getPublicKey(priv);
            const payload = { iss: "did:plc:u", aud: "did:plc:l", exp: 9e12 };
            const h = ui8.toString(ui8.fromString(JSON.stringify({typ:"JWT",alg:"ES256K"}), "utf8"), "base64url");
            const p = ui8.toString(ui8.fromString(JSON.stringify(payload), "utf8"), "base64url");
            const msg = ui8.fromString(`${h}.${p}`, "utf8");
            const sig = ui8.toString(crypto.k256Sign(priv, msg), "base64url");
            const jwt = `${h}.${p}.${sig}`;
            
            // Mock fetch for internal resolveDidToKeyMaterial
            const mockKey = "z" + ui8.toString(ui8.concat([new Uint8Array([0xe7, 0x01]), pub]), "base58btc");
            (global.fetch as any).mockResolvedValue(new Response(JSON.stringify({ signing_key: mockKey })));

            // Success case
            await crypto.verifyJwt(jwt, "did:plc:l", null);

            // Signature mismatch
            const badSig = ui8.toString(new Uint8Array(64), "base64url");
            await expect(crypto.verifyJwt(`${h}.${p}.${badSig}`, "did:plc:l", null)).rejects.toThrow("signature mismatch");
        });
    });
});
