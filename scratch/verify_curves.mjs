import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";

async function test() {
    console.log("Testing noble curves v2 point methods...");

    // k256 (secp256k1)
    const privK = new Uint8Array(32).fill(1);
    const pubK = k256.getPublicKey(privK); // Returns 65 bytes or 33 bytes? By default 65 in v2?
    console.log(`k256 pubKey length: ${pubK.length}`);

    try {
        const pointK = k256.ProjectivePoint.fromHex(pubK);
        const compressedK = pointK.toRawBytes(true);
        console.log(`k256 compressed length: ${compressedK.length}`);
        if (compressedK.length === 33) console.log("✅ k256 compression success");
    } catch (e) {
        console.error("❌ k256 failed:", e.message);
    }

    // p256
    const privP = new Uint8Array(32).fill(2);
    const pubP = p256.getPublicKey(privP);
    console.log(`p256 pubKey length: ${pubP.length}`);

    try {
        const pointP = p256.ProjectivePoint.fromHex(pubP);
        const compressedP = pointP.toRawBytes(true);
        console.log(`p256 compressed length: ${compressedP.length}`);
        if (compressedP.length === 33) console.log("✅ p256 compression success");
    } catch (e) {
        console.error("❌ p256 failed:", e.message);
    }
}

test();
