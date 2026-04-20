import { secp256k1 } from "@noble/curves/secp256k1";
import * as ui8 from "uint8arrays";

const privHex = "e43d375b3de6d1964156974a116f4125fee64208f1ea58ac77fe4d4fb6968093";
const privBytes = ui8.fromString(privHex, "hex");

const pubBytes = secp256k1.getPublicKey(privBytes, true); // compressed

const SECP256K1_DID_PREFIX = new Uint8Array([0xe7, 0x01]);
const prefixed = ui8.concat([SECP256K1_DID_PREFIX, pubBytes]);
const multikey = "z" + ui8.toString(prefixed, "base58btc");
const didKey = "did:key:" + multikey;

console.log("Derived did:key from your SIGNING_KEY:");
console.log(didKey);
