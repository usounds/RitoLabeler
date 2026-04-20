import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";

console.log("p256 ProjectivePoint:", p256.ProjectivePoint);
console.log("k256 ProjectivePoint:", k256.ProjectivePoint);
