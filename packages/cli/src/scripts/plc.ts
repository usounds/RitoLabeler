import type { ComAtprotoIdentitySignPlcOperation } from "@atcute/atproto";
import { secp256k1 as k256 } from "@noble/curves/secp256k1.js";
import * as ui8 from "uint8arrays";
import { formatDidKey, parsePrivateKey, SECP256K1_JWT_ALG } from "../../../core/src/crypto.js";
import { loginAgent, LoginCredentials } from "./util.js";

/** Options for the {@link plcSetupLabeler} function. */
export interface PlcSetupLabelerOptions extends LoginCredentials {
	/** The HTTPS URL where the labeler is hosted. */
	endpoint: string;

	/**
	 * The token to use to sign the PLC operation.
	 * If you don't have a token, first call {@link plcRequestToken} to receive one via email.
	 */
	plcToken: string;

	/**
	 * You may choose to provide your own secp256k1 signing key to use for the labeler.
	 * Leave this empty to generate a new keypair.
	 */
	privateKey?: string | Uint8Array;
	/** Whether to overwrite the existing label signing key if one is already set. */
	overwriteExistingKey?: boolean;
}

/** Options for the {@link plcClearLabeler} function. */
export interface PlcClearLabelerOptions extends LoginCredentials {
	/**
	 * The token to use to sign the PLC operation.
	 * If you don't have a token, first call {@link plcRequestToken} to receive one via email.
	 */
	plcToken: string;
}

/**
 * This function will update the labeler account's DID document to include the
 * provided labeler endpoint and signing key. 
 */
export async function plcSetupLabeler(options: PlcSetupLabelerOptions) {
	const { agent } = await loginAgent({
		pds: options.pds,
		identifier: options.identifier,
		password: options.password,
	});

	const privateKey = options.privateKey
		? options.privateKey instanceof Uint8Array
			? options.privateKey
			: parsePrivateKey(typeof options.privateKey === 'string' ? options.privateKey : ui8.toString(options.privateKey as any, 'hex'))
		: crypto.getRandomValues(new Uint8Array(32));

	const publicKey = k256.getPublicKey(privateKey);
	const keyDid = formatDidKey(SECP256K1_JWT_ALG, publicKey);

	const operation: ComAtprotoIdentitySignPlcOperation.$input = {};

	const credentials = await agent.get("com.atproto.identity.getRecommendedDidCredentials", {});

	if (!credentials.ok) throw new Error("Failed to get recommended DID credentials");

	if (
		!credentials.data.verificationMethods
		|| !(typeof credentials.data.verificationMethods === "object")
		|| !("atproto_label" in credentials.data.verificationMethods)
		|| !credentials.data.verificationMethods["atproto_label"]
		|| (credentials.data.verificationMethods["atproto_label"] !== keyDid
			&& options.overwriteExistingKey)
	) {
		operation.verificationMethods = {
			...(credentials.data.verificationMethods || {}),
			atproto_label: keyDid,
		};
	}

	if (
		!credentials.data.services
		|| !(typeof credentials.data.services === "object")
		|| !("atproto_labeler" in credentials.data.services)
		|| !credentials.data.services["atproto_labeler"]
		|| typeof credentials.data.services["atproto_labeler"] !== "object"
		|| !("endpoint" in credentials.data.services["atproto_labeler"])
		|| credentials.data.services["atproto_labeler"].endpoint !== options.endpoint
	) {
		operation.services = {
			...(credentials.data.services || {}),
			atproto_labeler: { type: "AtprotoLabeler", endpoint: options.endpoint },
		};
	}

	if (Object.keys(operation).length === 0) {
		return;
	}

	const plcOp = await agent.post("com.atproto.identity.signPlcOperation", {
		input: { token: options.plcToken, ...operation },
	});

	if (!plcOp.ok) {
		throw new Error(`Failed to sign plc operation: ${plcOp.status} ${(plcOp.data as any)?.message || ""}`);
	}

	const submitOp = await agent.post("com.atproto.identity.submitPlcOperation", {
		as: null,
		input: { operation: plcOp.data.operation },
	});

    if (!submitOp.ok) {
        throw new Error(`Failed to submit plc operation: ${submitOp.status} ${(submitOp.data as any)?.message || ""}`);
    }

    return { privateKey, operation };
}

export async function plcRequestToken(credentials: LoginCredentials): Promise<void> {
	const { agent } = await loginAgent(credentials);
	try {
		const response = await agent.post("com.atproto.identity.requestPlcOperationSignature", { as: null });
		console.log(`  → Request result: ${response.status} ${response.ok ? "OK" : "Error"}`);
	} catch (e: any) {
		if (e?.message?.includes("Invalid response content-type")) {
			console.log(`  → Request apparently succeeded (PDS returned no content-type)`);
		} else {
			throw e;
		}
	}
}
