import { describe, expect, it, vi, beforeEach } from "vitest";
import { resolveHandle } from "../resolveHandle.js";

vi.mock("node:dns/promises", () => ({
    resolveTxt: vi.fn()
}));

describe("resolveHandle", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());
        vi.resetModules();
    });

    it("resolves via DNS if available", async () => {
        const dns = await import("node:dns/promises");
        (dns.resolveTxt as any).mockResolvedValueOnce([["did=did:plc:dns"]]);
        const result = await resolveHandle("example.com");
        expect(result).toBe("did:plc:dns");
    });

    it("returns undefined for multiple did= lines in DNS", async () => {
        const dns = await import("node:dns/promises");
        (dns.resolveTxt as any).mockResolvedValueOnce([["did=1"], ["did=2"]]);
        const result = await resolveHandle("multi.com");
        expect(result).toBeUndefined();
    });

    it("resolves via HTTP if DNS fails", async () => {
        const dns = await import("node:dns/promises");
        (dns.resolveTxt as any).mockRejectedValue(new Error("DNS failed"));
        (global.fetch as any).mockResolvedValueOnce(new Response("did:plc:http"));
        const result = await resolveHandle("example.com");
        expect(result).toBe("did:plc:http");
    });

    it("returns undefined if both fail", async () => {
        const dns = await import("node:dns/promises");
        (dns.resolveTxt as any).mockRejectedValue(new Error("DNS fail"));
        (global.fetch as any).mockRejectedValueOnce(new Error("HTTP fail"));
        const result = await resolveHandle("invalid.com");
        expect(result).toBeUndefined();
    });

    it("returns undefined for malformed HTTP response", async () => {
        const dns = await import("node:dns/promises");
        (dns.resolveTxt as any).mockRejectedValue(new Error("DNS fail"));
        (global.fetch as any).mockResolvedValueOnce(new Response("not a did"));
        const result = await resolveHandle("bad.com");
        expect(result).toBeUndefined();
    });
});
