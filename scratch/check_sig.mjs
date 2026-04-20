import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";

const priv = new Uint8Array(32).fill(1);
const msg = new Uint8Array([1, 2, 3]);
const hash = sha256(msg);
const sig = k256.sign(hash, priv, { lowS: true });

console.log("Signature methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(sig)));
if (typeof sig.toCompactRawBytes === "function") {
    console.log("✅ sig.toCompactRawBytes is a function");
} else {
    console.log("❌ sig.toCompactRawBytes is NOT a function");
}
if (typeof sig.toCompactUint8Array === "function") {
    console.log("✅ sig.toCompactUint8Array is a function");
}
