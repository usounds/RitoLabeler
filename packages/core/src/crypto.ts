import { XRPCError } from "@atcute/xrpc-server";
import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import * as ui8 from "uint8arrays";

export const P256_JWT_ALG = "ES256";
export const SECP256K1_JWT_ALG = "ES256K";

const identityKeyCache = new Map<string, { keyBytes: Uint8Array; alg: string; expires: number }>();

export async function resolveDidToKeyMaterial(did: string, forceRefresh?: boolean): Promise<{ keyBytes: Uint8Array; alg: string }> {
	if (!forceRefresh) {
		const cached = identityKeyCache.get(did);
		if (cached && Date.now() < cached.expires) return cached;
	}

	if (!did.startsWith("did:plc:") && !did.startsWith("did:web:")) {
		throw new Error(`Unsupported DID method: ${did}`);
	}

	const url = `https://slingshot.microcosm.blue/xrpc/com.bad-example.identity.resolveMiniDoc?identifier=${did}`;
	console.log(`[Crypto Debug] Resolving ${did} via Slingshot: ${url}`);
	const res = await fetch(url);
	if (!res.ok) {
        const errText = await res.text();
        console.error(`[Crypto Debug] Slingshot failed for ${did}: ${res.status} ${errText}`);
        throw new Error(`Failed to resolve DID ${did} via mini-doc: ${res.status}`);
    }
	const doc = await res.json() as any;
    console.log(`[Crypto Debug] Slingshot resolved ${did} OK`);

	if (!doc.signing_key) {
		throw new Error(`Could not find signing_key in mini-doc for ${did}`);
	}

	const fullBytes = multibaseToBytes(doc.signing_key);
	let keyBytes: Uint8Array;
	let alg: string;

	if (fullBytes.length === 35 && fullBytes[0] === 0xe7 && fullBytes[1] === 0x01) {
		alg = SECP256K1_JWT_ALG;
		keyBytes = fullBytes.slice(2);
	} else if (fullBytes.length === 35 && fullBytes[0] === 0x80 && fullBytes[1] === 0x24) {
		alg = P256_JWT_ALG;
		keyBytes = fullBytes.slice(2);
	} else if (fullBytes.length === 33 && (fullBytes[0] === 0x02 || fullBytes[0] === 0x03)) {
		alg = SECP256K1_JWT_ALG;
		keyBytes = fullBytes;
	} else {
		alg = doc.signing_key.startsWith("zQ3") ? SECP256K1_JWT_ALG : P256_JWT_ALG;
		keyBytes = fullBytes;
	}

	const result = { keyBytes, alg };
	identityKeyCache.set(did, { ...result, expires: Date.now() + 60 * 60 * 1000 });
	return result;
}

export async function verifyJwt(
	jwtStr: string,
	ownDid: string | null,
	lxm: string | null,
): Promise<{ iss: string; aud: string; exp: number; lxm?: string; jti?: string }> {
	console.log("[JWT Debug] Raw Token:", jwtStr);
	const parts = jwtStr.split(".");
	if (parts.length !== 3) {
		throw new XRPCError({ status: 401, error: "BadJwt", description: "Poorly formatted JWT" });
	}

	const payloadStr = ui8.toString(ui8.fromString(parts[1], "base64url"), "utf8");
	const payload = JSON.parse(payloadStr);
	const sig = ui8.fromString(parts[2], "base64url");
	const msgText = parts.slice(0, 2).join(".");
	const msgBytes = ui8.fromString(msgText, "utf8");
	
	const digest = sha256(msgBytes);

	console.log("[JWT Debug] Msg Text:", msgText);
	console.log("[JWT Debug] Msg Hash:", ui8.toString(digest, "hex"));
	console.log("[JWT Debug] Sig (Hex):", ui8.toString(sig, "hex"));

	if (Date.now() / 1000 > payload.exp) {
		throw new XRPCError({ status: 401, error: "JwtExpired", description: "JWT expired" });
	}
	if (ownDid !== null && payload.aud !== ownDid) {
		throw new XRPCError({ status: 401, error: "BadJwtAudience", description: "JWT audience mismatch" });
	}
	if (lxm !== null && payload.lxm !== lxm) {
		throw new XRPCError({ status: 401, error: "BadJwtLexiconMethod", description: "JWT lxm mismatch" });
	}

	const { keyBytes, alg } = await resolveDidToKeyMaterial(payload.iss);
	console.log(`[JWT Debug] PubKey (Hex):`, ui8.toString(keyBytes, "hex"));

	let isValid = false;
	if (alg === SECP256K1_JWT_ALG) {
		// Try with default (lowS: true)
		isValid = k256.verify(sig, digest, keyBytes, { prehash: false });
		if (!isValid) {
			console.log("[JWT Debug] secp256k1 verification failed with default lowS. Retrying with lowS: false...");
			isValid = k256.verify(sig, digest, keyBytes, { lowS: false, prehash: false });
		}
	} else {
		isValid = p256.verify(sig, digest, keyBytes, { prehash: false });
	}

	if (!isValid) {
		console.error("[JWT Debug] ALL VERIFICATION ATTEMPTS FAILED!");
		throw new XRPCError({ status: 401, error: "BadJwtSignature", description: "Identity signature mismatch" });
	}

	console.log("[JWT Debug] VERIFIED OK");
	return payload;
}

export function k256Sign(privateKey: Uint8Array, msg: Uint8Array): Uint8Array {
	const digest = sha256(msg);
	return k256.sign(digest, privateKey, { lowS: true, prehash: false });
}

export const parsePrivateKey = (privateKey: string): Uint8Array => {
	try {
		const bytes = ui8.fromString(privateKey, "hex");
		if (bytes.byteLength === 32) return bytes;
	} catch {}
	return ui8.fromString(privateKey, "base64url");
};

export const formatDidKey = (jwtAlg: string, keyBytes: Uint8Array): string => 
	"did:key:" + formatMultikey(jwtAlg, keyBytes);

const formatMultikey = (jwtAlg: string, keyBytes: Uint8Array): string => {
	const curve = jwtAlg === P256_JWT_ALG ? "p256" : "k256";
	let prefixed: Uint8Array;
	if (jwtAlg === P256_JWT_ALG) {
		prefixed = ui8.concat([new Uint8Array([0x80, 0x24]), compressPubkey(curve, keyBytes)]);
	} else {
		prefixed = ui8.concat([new Uint8Array([0xe7, 0x01]), compressPubkey(curve, keyBytes)]);
	}
	return "z" + ui8.toString(prefixed, "base58btc");
};

export const compressPubkey = (curve: "p256" | "k256", keyBytes: Uint8Array): Uint8Array => {
	const hex = ui8.toString(keyBytes, "hex");
	const p = curve === "p256" ? p256.Point.fromHex(hex) : k256.Point.fromHex(hex);
	return p.toBytes(true);
};

const multibaseToBytes = (mb: string): Uint8Array => {
	if (mb[0] === "z") return ui8.fromString(mb.slice(1), "base58btc");
	if (mb[0] === "u") return ui8.fromString(mb.slice(1), "base64url");
	throw new Error(`Unsupported multibase: ${mb}`);
};

/**
 * Derives a multibase public key (e.g. zQ3...) from a private key string.
 */
export function getMultibasePublicKey(privHex: string): string {
    const privBytes = parsePrivateKey(privHex);
    let pubKey: Uint8Array;
    let alg: string;

    // Default to K256 for atproto PDS/Labeler
    alg = SECP256K1_JWT_ALG;
    pubKey = k256.getPublicKey(privBytes, true);

    return formatMultikey(alg, pubKey);
}
