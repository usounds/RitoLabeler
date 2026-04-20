import { p256 } from "@noble/curves/nist.js";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import * as ui8 from "uint8arrays";

async function test() {
    console.log("Inspecting Point instance methods...");

    const privK = new Uint8Array(32).fill(1);
    const pubK = k256.getPublicKey(privK);
    const hexK = ui8.toString(pubK, "hex");
    
    const pointK = k256.Point.fromHex(hexK);
    console.log("Point methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(pointK)));
    
    if (typeof pointK.toRawBytes === "function") {
        console.log("✅ point.toRawBytes is a function");
    } else {
        console.log("❌ point.toRawBytes is NOT a function");
    }
}

test();
