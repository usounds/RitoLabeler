import { describe, expect, it, vi, beforeEach } from "vitest";
import { integrateLabeler } from "../integration.js";

describe("integration", () => {
    let mockPds: any;
    let env: any;

    beforeEach(() => {
        mockPds = {
            fetch: vi.fn()
        };
        env = {
            LABELER_DID: "did:plc:labeler",
            SIGNING_KEY: "01".repeat(32),
            SUBSCRIBERS: {
                idFromName: vi.fn().mockReturnValue({}),
                get: vi.fn().mockReturnValue({
                    queryLabels: vi.fn().mockResolvedValue({ labels: [] })
                })
            }
        };
    });

    it("intercepts and modifies /.well-known/did.json", async () => {
        const originalDoc = {
            id: "did:plc:user",
            verificationMethod: [],
            service: []
        };
        mockPds.fetch.mockResolvedValue(new Response(JSON.stringify(originalDoc), { status: 200 }));

        const integration = integrateLabeler(mockPds);
        const req = new Request("https://example.com/.well-known/did.json");
        const res = await integration.fetch(req, env, {});

        expect(res.status).toBe(200);
        const doc = await res.json() as any;

        // Verify labeler metadata is injected
        expect(doc.verificationMethod.some((m: any) => m.id.endsWith("#atproto_labeler"))).toBe(true);
        expect(doc.service.some((s: any) => s.type === "AtprotoLabeler")).toBe(true);
    });

    it("avoids duplicate injection if metadata already exists", async () => {
        const methodId = "did:plc:user#atproto_labeler";
        const docWithMetadata = {
            id: "did:plc:user",
            verificationMethod: [{ id: methodId }],
            service: [{ id: "#atproto_labeler" }]
        };
        mockPds.fetch.mockResolvedValue(new Response(JSON.stringify(docWithMetadata), { status: 200 }));

        const integration = integrateLabeler(mockPds);
        const req = new Request("https://example.com/.well-known/did.json");
        const res = await integration.fetch(req, env, {});
        const doc = await res.json() as any;

        expect(doc.verificationMethod).toHaveLength(1);
        expect(doc.service).toHaveLength(1);
    });

    it("skips modification if pds response is not ok", async () => {
        mockPds.fetch.mockResolvedValue(new Response("error", { status: 404 }));
        
        const integration = integrateLabeler(mockPds);
        const req = new Request("https://example.com/.well-known/did.json");
        const res = await integration.fetch(req, env, {});

        expect(res.status).toBe(404);
        expect(await res.text()).toBe("error");
    });

    it("works without signingKey", async () => {
        mockPds.fetch.mockResolvedValue(new Response(JSON.stringify({ id: "d" }), { status: 200 }));
        
        const integration = integrateLabeler(mockPds, { signingKey: undefined });
        const req = new Request("https://example.com/.well-known/did.json");
        const res = await integration.fetch(req, { ...env, SIGNING_KEY: undefined }, {});
        const doc = await res.json() as any;

        expect(doc.verificationMethod).toBeUndefined();
        expect(doc.service).toBeDefined();
    });

    it("routes /xrpc/com.atproto.label.* to labeler", async () => {
        const integration = integrateLabeler(mockPds);
        const req = new Request("https://example.com/xrpc/com.atproto.label.queryLabels");
        
        // This will call createLabeler() internally and then labeler.fetch()
        const res = await integration.fetch(req, env, {});
        
        // Status might be 200 (if handled) or something else depending on mock, 
        // but it should NOT call mockPds.fetch
        expect(mockPds.fetch).not.toHaveBeenCalled();
    });

    it("falls back to PDS for other paths", async () => {
        mockPds.fetch.mockResolvedValue(new Response("pds response", { status: 200 }));
        
        const integration = integrateLabeler(mockPds);
        const req = new Request("https://example.com/some/other/path");
        const res = await integration.fetch(req, env, {});

        expect(res.status).toBe(200);
        expect(await res.text()).toBe("pds response");
        expect(mockPds.fetch).toHaveBeenCalled();
    });
});
