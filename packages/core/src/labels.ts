import { type Bytes, encode as cborEncode, fromBytes, toBytes } from "@atcute/cbor";
import { isBytes } from "@atcute/lexicons/interfaces";
import { isCanonicalResourceUri, isDid } from "@atcute/lexicons/syntax";
import { k256Sign, SECP256K1_JWT_ALG } from "./crypto.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { FormattedLabel, SignedLabel, UnsignedLabel } from "./types.js";
import { excludeNullish } from "./util.js";

const LABEL_VERSION = 1;

function formatLabelCbor(label: UnsignedLabel): UnsignedLabel {
	return excludeNullish({ ...label, ver: LABEL_VERSION, neg: !!label.neg });
}

export type Signature = ArrayBuffer | Uint8Array | Bytes;

function sigToBytes(sig?: Signature): Bytes | null {
	if (isBytes(sig)) {
		return sig;
	}
	if (sig instanceof ArrayBuffer) {
		return toBytes(new Uint8Array(sig));
	}
	if (sig instanceof Uint8Array) {
		return toBytes(sig);
	}
	return null;
}

export function formatLabel(label: UnsignedLabel & { sig?: Signature }): FormattedLabel {
	const sig = sigToBytes(label.sig);
	if (!sig || !("$bytes" in sig)) {
		throw new Error("Expected sig to be an object with base64 $bytes, got " + JSON.stringify(sig));
	}
	const { src, uri } = label;
	if (!isDid(src)) {
		throw new Error("Expected src to be a DID, got " + src);
	}
	if (!isDid(uri) && !isCanonicalResourceUri(uri)) {
		throw new Error("Expected uri to be a DID or AT URI, got " + uri);
	}
	return excludeNullish({ ...label, ver: LABEL_VERSION, neg: !!label.neg, sig, src, uri }) as FormattedLabel;
}

export function signLabel(label: UnsignedLabel, signingKey: Uint8Array): SignedLabel {
	const toSign = formatLabelCbor(label);
	const bytes = cborEncode(toSign);
	const sig = k256Sign(signingKey, bytes);
	return { ...toSign, sig };
}

export function toSignedLabel(label: UnsignedLabel, signingKey: Uint8Array): SignedLabel {
	if ("sig" in label && (label as any).sig) {
		let signature: Uint8Array;
		const sig = (label as any).sig;
		if (isBytes(sig)) {
			signature = fromBytes(sig);
		} else if (sig instanceof ArrayBuffer) {
			signature = new Uint8Array(sig);
		} else if (sig instanceof Uint8Array) {
			signature = sig;
		} else {
			throw new Error("Unknown label signature");
		}
		return { ...label, sig: signature } as SignedLabel;
	} else {
		return signLabel(label, signingKey);
	}
}

export function labelIsSigned<T extends UnsignedLabel>(label: T): label is T & SignedLabel {
	return "sig" in label && (label as any).sig !== undefined;
}
export function verifyLabelSignature(label: FormattedLabel, pubKeyBytes: Uint8Array): boolean {
	const { sig, ...unsigned } = label;
	const unsignedLabel = formatLabelCbor(unsigned as any);
	const bytes = cborEncode(unsignedLabel);
	const digest = sha256(bytes);
	const sigBytes = fromBytes(sig as any);

	try {
		return k256.verify(sigBytes, digest, pubKeyBytes, { lowS: true, prehash: false }) ||
			   k256.verify(sigBytes, digest, pubKeyBytes, { lowS: false, prehash: false });
	} catch (e) {
		return false;
	}
}
