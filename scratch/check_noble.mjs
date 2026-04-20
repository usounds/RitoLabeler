import { p256 } from "@noble/curves/nist";
import { secp256k1 as k256 } from "@noble/curves/secp256k1";

console.log('p256:', typeof p256);
console.log('p256.ProjectivePoint:', typeof p256.ProjectivePoint);
if (p256.ProjectivePoint) {
    console.log('p256.ProjectivePoint.fromHex:', typeof p256.ProjectivePoint.fromHex);
}

console.log('k256:', typeof k256);
console.log('k256.ProjectivePoint:', typeof k256.ProjectivePoint);
if (k256.ProjectivePoint) {
    console.log('k256.ProjectivePoint.fromHex:', typeof k256.ProjectivePoint.fromHex);
}

const hex = "0479be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8"; // G point for k256
try {
    const point = k256.ProjectivePoint.fromHex(hex);
    console.log('point type:', typeof point);
    console.log('point.toRawBytes type:', typeof point.toRawBytes);
    console.log('point.toUint8Array type:', typeof point.toUint8Array);
} catch (e) {
    console.log('Error k256:', e.message);
}
