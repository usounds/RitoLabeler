import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";

console.log("p256 keys:", Object.keys(p256));
console.log("k256 keys:", Object.keys(k256));

if (p256.ProjectivePoint) console.log("p256 has ProjectivePoint");
if (p256.Point) console.log("p256 has Point");
if (p256.CURVE) console.log("p256 has CURVE");

console.log("p256.utils keys:", p256.utils ? Object.keys(p256.utils) : "no utils");
