import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";

const priv = new Uint8Array(32).fill(2);
const msg = new Uint8Array([1, 2, 3]);
const hash = sha256(msg);
const sig = p256.sign(hash, priv);

console.log("p256 sig length:", sig.length);
console.log("p256 sig constructor:", sig.constructor.name);
