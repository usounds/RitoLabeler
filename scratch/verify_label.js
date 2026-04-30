import { secp256k1 as k256 } from "../packages/cli/node_modules/@noble/curves/secp256k1.js";
import { sha256 } from "../packages/cli/node_modules/@noble/hashes/sha2.js";
import { encode as cborEncode } from "../packages/cli/node_modules/@atcute/cbor/dist/index.js";
import * as ui8 from "../packages/cli/node_modules/uint8arrays/dist/src/index.js";

// The label provided by the user
const label = {
    ver: 1,
    src: "did:plc:cm23tia7ualidugdh635lugh",
    uri: "did:plc:rgdcflm4ylsl6udghmtblydc",
    val: "test",
    neg: false,
    cts: "2026-04-30T13:14:28.414Z"
};

// Signature provided (base64)
const sigB64 = "j4GcHSynfPSs7kTmVaqUKOd63emoEkoqWt7oSC+M7vkPj0CqOPliS0PqP6oExnUtO32RWcb2kRVPQDJZeDnO7w==";
const sig = ui8.fromString(sigB64, "base64");

// Public Key from PLC: zQ3shm41AbEp8q9zvF2tLAqJhokRpKJevmLmE1Sz3BzepfJar
const pubKeyMultibase = "zQ3shm41AbEp8q9zvF2tLAqJhokRpKJevmLmE1Sz3BzepfJar";
const pubKeyBytesFull = ui8.fromString(pubKeyMultibase.slice(1), "base58btc");
const pubKeyBytes = pubKeyBytesFull.slice(2);

console.log("Payload:", JSON.stringify(label, null, 2));
console.log("Public Key (Hex):", ui8.toString(pubKeyBytes, "hex"));

const bytes = cborEncode(label);
const digest = sha256(bytes);

console.log("CBOR Digest (Hex):", ui8.toString(digest, "hex"));

try {
    const isValid = k256.verify(sig, digest, pubKeyBytes, { lowS: true, prehash: false });
    console.log("\nVerification Result (lowS: true):", isValid ? "VALID ✅" : "INVALID ❌");
} catch (e) {
    console.error("Verification error:", e.message);
}
