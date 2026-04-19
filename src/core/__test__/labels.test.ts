import { describe, expect, it } from "vitest";
import { formatLabel, labelIsSigned, signLabel, toSignedLabel } from "../labels.js";
import { fromBytes } from "@atcute/cbor";
import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";

describe("labels", () => {
	const mockSigningKey = new Uint8Array(32).fill(1);
	const validDid = "did:plc:z72i7hdyncl6u764zuzuzuz";
	const validUri = "at://did:plc:z72i7hdyncl6u764zuzuzuz/app.bsky.feed.post/3jx2";

	describe("formatLabel", () => {
		it("formats a label correctly with a signature", () => {
			const sig = new Uint8Array([1, 2, 3]);
			const label = { src: validDid, uri: validUri, val: "test", cts: "now", sig };
			const formatted = formatLabel(label as any);
			expect(formatted.ver).toBe(1);
			expect(fromBytes(formatted.sig as any)).toEqual(sig);
		});

		it("throws an error if uri is invalid", () => {
			const label = { src: validDid, uri: "invalid", val: "t", cts: "n", sig: new Uint8Array() };
			expect(() => formatLabel(label as any)).toThrow("Expected uri to be a DID or AT URI");
		});

		it("throws an error if src is invalid", () => {
			const label = { src: "invalid", uri: validUri, val: "t", cts: "n", sig: new Uint8Array() };
			expect(() => formatLabel(label as any)).toThrow("Expected src to be a DID");
		});
	});

	describe("toSignedLabel", () => {
		it("signs an unsigned label", () => {
			const label = { src: validDid, uri: validUri, val: "test", cts: "now" };
			const signed = toSignedLabel(label, mockSigningKey);
			expect(signed.sig).toBeInstanceOf(Uint8Array);
		});

		it("returns a signed label if already signed with various types", () => {
			const sig = new Uint8Array([1, 2, 3]);
			const label1 = { src: validDid, uri: validUri, val: "t", cts: "n", sig };
			expect(toSignedLabel(label1 as any, mockSigningKey).sig).toEqual(sig);

			const label2 = { src: validDid, uri: validUri, val: "t", cts: "n", sig: sig.buffer };
			expect(new Uint8Array(toSignedLabel(label2 as any, mockSigningKey).sig as any)).toEqual(sig);

			const label3 = { src: validDid, uri: validUri, val: "t", cts: "n", sig: { $bytes: "AQID" } };
			expect(toSignedLabel(label3 as any, mockSigningKey).sig).toEqual(sig);
		});
	});

	describe("labelIsSigned", () => {
		it("detects signed and unsigned labels", () => {
			expect(labelIsSigned({ val: "v", sig: new Uint8Array() } as any)).toBe(true);
			expect(labelIsSigned({ val: "v", sig: undefined } as any)).toBe(false);
			expect(labelIsSigned({ val: "v" } as any)).toBe(false);
		});
	});
});
