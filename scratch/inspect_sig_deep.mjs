import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";

const priv = new Uint8Array(32).fill(1);
const msg = new Uint8Array([1, 2, 3]);
const hash = sha256(msg);
const sig = k256.sign(hash, priv, { lowS: true });

console.log("sig type:", typeof sig);
console.log("sig constructor name:", sig.constructor.name);
console.log("sig keys:", Object.keys(sig));
console.log("sig prototype keys:", Object.getOwnPropertyNames(Object.getPrototypeOf(sig)));

try {
    const compact = sig.toRawBytes();
    console.log("✅ toRawBytes length:", compact.length);
} catch (e) {
    console.error("❌ toRawBytes failed");
}

try {
    const compact = sig.toCompactRawBytes();
    console.log("✅ toCompactRawBytes length:", compact.length);
} catch (e) {
    console.error("❌ toCompactRawBytes failed");
}
