import { createLabeler } from "./app.js";
import { getMultibasePublicKey } from "./core/crypto.js";

export interface IntegrationOptions {
    /** Override the labeler DID. If not provided, env.LABELER_DID is used. */
    labelerDid?: string;
    /** Override the signing key. If not provided, env.LABELER_SIGNING_KEY is used. */
    signingKey?: string;
}

export function integrateLabeler(pdsHandler: { fetch: Function }, options: IntegrationOptions = {}) {
    const labeler = createLabeler();

    return {
        async fetch(request: Request, env: any, ctx: any) {
            const url = new URL(request.url);

            // 1. Intercept did.json to inject labeler metadata
            if (url.pathname === "/.well-known/did.json") {
                const response = await pdsHandler.fetch(request, env, ctx);
                if (response.ok) {
                    try {
                        const doc = await response.json() as any;
                        const labelerDid = options.labelerDid || env.LABELER_DID || doc.id;
                        const signingKey = options.signingKey || env.LABELER_SIGNING_KEY;

                        // Add verificationMethod if we have a key
                        if (signingKey) {
                            const pubKeyMultibase = getMultibasePublicKey(signingKey);
                            const methodId = `${doc.id}#atproto_labeler`;
                            
                            // Check if already exists to avoid duplicates
                            if (!doc.verificationMethod?.find((m: any) => m.id === methodId)) {
                                doc.verificationMethod = doc.verificationMethod || [];
                                doc.verificationMethod.push({
                                    id: methodId,
                                    type: "EcdsaSecp256k1VerificationKey2019",
                                    controller: doc.id,
                                    publicKeyMultibase: pubKeyMultibase,
                                });
                            }
                        }

                        // Add service if not already there
                        const serviceId = "#atproto_labeler";
                        if (!doc.service?.find((s: any) => s.id === serviceId)) {
                            doc.service = doc.service || [];
                            doc.service.push({
                                id: serviceId,
                                type: "AtprotoLabeler",
                                serviceEndpoint: `https://${url.hostname}`,
                            });
                        }

                        return new Response(JSON.stringify(doc), {
                            status: 200,
                            headers: {
                                "content-type": "application/did+ld+json;charset=UTF-8",
                            },
                        });
                    } catch (e) {
                        console.error("Failed to parse/modify did.json", e);
                    }
                }
                return response;
            }

            // 2. Route Labeler-specific XRPCs
            if (
                url.pathname.startsWith("/xrpc/com.atproto.label") ||
                url.pathname.startsWith("/xrpc/tools.ozone") ||
                url.pathname.startsWith("/xrpc/com.atproto.moderation.createReport")
            ) {
                return labeler.fetch(request, env, ctx);
            }

            // 3. Fallback to PDS
            return pdsHandler.fetch(request, env, ctx);
        }
    };
}
