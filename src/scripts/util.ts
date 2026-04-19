import { AtpSessionData, Client, CredentialManager } from "@atcute/client";
import {
	CompositeDidDocumentResolver,
	CompositeHandleResolver,
	DohJsonHandleResolver,
	LocalActorResolver,
	PlcDidDocumentResolver,
	WellKnownHandleResolver,
	AtprotoWebDidDocumentResolver,
} from "@atcute/identity-resolver";

export interface LoginCredentials {
	/** The URL of the PDS where the account is located. Resolved automatically if not provided. */
	pds?: string | undefined;
	/** The account identifier; a DID or handle. */
	identifier: string;
	/** The account password. */
	password: string;
	/** The 2FA code, if 2FA is enabled. */
	code?: string;
}

/**
 * Resolve the PDS URL from a handle or DID using atcute's identity resolver.
 */
export async function resolvePdsFromIdentifier(identifier: string): Promise<{ did: string; handle: string; pds: string }> {
	const handleResolver = new CompositeHandleResolver({
		methods: {
			dns: new DohJsonHandleResolver({ dohUrl: "https://cloudflare-dns.com/dns-query" }),
			http: new WellKnownHandleResolver(),
		},
	});

	const didDocumentResolver = new CompositeDidDocumentResolver({
		methods: {
			plc: new PlcDidDocumentResolver(),
			web: new AtprotoWebDidDocumentResolver(),
		},
	});

	const actorResolver = new LocalActorResolver({
		handleResolver,
		didDocumentResolver,
	});

	const resolved = await actorResolver.resolve(identifier as any);
	let pds = resolved.pds;

	// Special rule: if the resolved PDS is a bsky.network node, redirect to bsky.social
	if (pds.includes("bsky.network")) {
		pds = "https://bsky.social";
	}

	return { did: resolved.did, handle: resolved.handle, pds };
}

let client: Client;
let credentialManager: CredentialManager | undefined;

export async function loginAgent(
	{ pds, ...credentials }: LoginCredentials,
): Promise<{ agent: Client; session: AtpSessionData }> {
	// Auto-resolve PDS if not explicitly provided
	if (!pds) {
		const resolved = await resolvePdsFromIdentifier(credentials.identifier);
		pds = resolved.pds;
	}

	credentialManager ??= new CredentialManager({ service: pds });
	client ??= new Client({ handler: credentialManager });

	if (
		credentialManager.session && credentialsMatchSession(credentials, credentialManager.session)
	) {
		return { agent: client, session: credentialManager.session };
	}
	const session = await credentialManager.login(credentials);
	return { agent: client, session };
}

const credentialsMatchSession = (credentials: LoginCredentials, session: AtpSessionData) =>
	(!!credentials.pds ? credentials.pds === session.pdsUri : true)
	&& [session.did, session.handle, session.email].includes(credentials.identifier);
