import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";

async function test() {
    console.log("Testing noble curves v2 Point methods...");

    // k256
    const privK = new Uint8Array(32).fill(1);
    const pubK = k256.getPublicKey(privK);
    console.log(`k256 pubKey length: ${pubK.length}`);

    try {
        const pointK = k256.Point.fromHex(pubK);
        const compressedK = pointK.toRawBytes(true);
        console.log(`k256 compressed length: ${compressedK.length}`);
    } catch (e) {
        console.error("❌ k256 failed:", e.message);
    }

    // p256
    const privP = new Uint8Array(32).fill(2);
    const pubP = p256.getPublicKey(privP);
    console.log(`p256 pubKey length: ${pubP.length}`);

    try {
        const pointP = p256.Point.fromHex(pubP);
        const compressedP = pointP.toRawBytes(true);
        console.log(`p256 compressed length: ${compressedP.length}`);
    } catch (e) {
        console.error("❌ p256 failed:", e.message);
    }
}

test();
