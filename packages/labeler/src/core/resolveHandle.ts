export async function resolveHandle(handle: string): Promise<string | undefined> {
	// DNS resolution usually requires Node.js environment or DoH
    // In Workers, we mainly use HTTP resolution, but CLI can use Node DNS.
    let dnsRes: string | undefined;
    try {
        const dns = await import("node:dns/promises");
        dnsRes = await resolveDns(dns, handle);
    } catch {
        // Not in Node or dns module unavailable
    }

	if (dnsRes) {
		return dnsRes;
	}

	const httpAbort = new AbortController();
	const httpPromise = resolveHttp(handle, httpAbort.signal).catch(() => undefined);
    
	const res = await httpPromise;
	if (res) {
		return res;
	}
}

async function resolveDns(dns: any, handle: string): Promise<string | undefined> {
	let chunkedResults: string[][];
	try {
		chunkedResults = await dns.resolveTxt(`_atproto.${handle}`);
	} catch (err) {
		return undefined;
	}
	return parseDnsResult(chunkedResults);
}

async function resolveHttp(handle: string, signal?: AbortSignal): Promise<string | undefined> {
	const url = new URL("/.well-known/atproto-did", `https://${handle}`);
	try {
		const res = await fetch(url, signal ? { signal } : undefined);
		const did = (await res.text()).split("\n")[0].trim();
		if (typeof did === "string" && did.startsWith("did:")) {
			return did;
		}
		return undefined;
	} catch (err) {
		return undefined;
	}
}

function parseDnsResult(chunkedResults: string[][]): string | undefined {
	const results = chunkedResults.map((chunks) => chunks.join(""));
	const found = results.filter((i) => i.startsWith("did="));
	if (found.length !== 1) {
		return undefined;
	}
	return found[0].slice("did=".length);
}
