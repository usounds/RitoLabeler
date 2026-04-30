import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { encode as cborEncode } from "@atcute/cbor";
import * as ui8 from "uint8arrays";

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
// Multibase 'z' followed by base58btc
const pubKeyMultibase = "zQ3shm41AbEp8q9zvF2tLAqJhokRpKJevmLmE1Sz3BzepfJar";
const pubKeyBytesFull = ui8.fromString(pubKeyMultibase.slice(1), "base58btc");
// Multikey for secp256k1 starts with 0xe7 0x01
const pubKeyBytes = pubKeyBytesFull.slice(2);

console.log("Payload:", JSON.stringify(label, null, 2));
console.log("Public Key (Hex):", ui8.toString(pubKeyBytes, "hex"));

// ATProto signs the DAG-CBOR representation
const bytes = cborEncode(label);
const digest = sha256(bytes);

console.log("CBOR Digest (Hex):", ui8.toString(digest, "hex"));

try {
    const isValid = k256.verify(sig, digest, pubKeyBytes, { lowS: true, prehash: false });
    console.log("\nVerification Result (lowS: true):", isValid ? "VALID ✅" : "INVALID ❌");
    
    if (!isValid) {
        const isValidFlexible = k256.verify(sig, digest, pubKeyBytes, { lowS: false, prehash: false });
        console.log("Verification Result (lowS: false):", isValidFlexible ? "VALID ✅" : "INVALID ❌");
    }
} catch (e: any) {
    console.error("Verification error:", e.message);
}
