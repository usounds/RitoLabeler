import { secp256k1 as k256 } from "@noble/curves/secp256k1";
import * as ui8 from "uint8arrays";

const digest = ui8.fromString("b3a85e500d5138bfa3a1dfb6d6aab6f4573a5eac5ca380a7dddcc8a0c0f1504b", "hex");
const sig = ui8.fromString("3137f67251f96a20677517f9c3168f77c061a3a99922de264cca32eec036c3933039d74cef2243f7ad0841f2eb68d1ff51811e593008c6e076d83e4af9c660fd", "hex");
const key = ui8.fromString("038bfedd1b6251e049c0a9a71a16fa4bb68df70a3cfbecbcf8c6aa2c8fc2906dda", "hex");

console.log("Digest length:", digest.length);
console.log("Sig length:", sig.length);
console.log("PubKey length:", key.length);

const isValidDefault = k256.verify(sig, digest, key);
console.log("Verification (Default):", isValidDefault);

const isValidNoLowS = k256.verify(sig, digest, key, { lowS: false });
console.log("Verification (lowS: false):", isValidNoLowS);
