import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";

const priv = new Uint8Array(32).fill(1);
const pub = k256.getPublicKey(priv);
const msg = new Uint8Array([1, 2, 3]);
const hash = sha256(msg);
const sig = k256.sign(hash, priv, { lowS: true });

try {
    const valid = k256.verify(sig, hash, pub, { lowS: true });
    console.log("k256 verify with lowS:", valid);
} catch (e) {
    console.error("k256 verify failed:", e.message);
}

import { p256 } from "@noble/curves/nist.js";
const pubP = p256.getPublicKey(priv);
const sigP = p256.sign(hash, priv);
try {
    const validP = p256.verify(sigP, hash, pubP);
    console.log("p256 verify:", validP);
} catch (e) {
    console.error("p256 verify failed:", e.message);
}
