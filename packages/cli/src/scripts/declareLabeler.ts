import { ComAtprotoLabelDefs, ComAtprotoRepoPutRecord } from "@atcute/atproto";
import { AppBskyLabelerService } from "@atcute/bluesky";
import { is } from "@atcute/lexicons";
import { loginAgent, LoginCredentials } from "./util.js";

/**
 * Declare the labels this labeler will apply. 
 */
export async function declareLabeler(
	credentials: LoginCredentials,
	labelDefinitions: Array<ComAtprotoLabelDefs.LabelValueDefinition>,
	overwriteExisting?: boolean,
): Promise<void> {
	const { agent, session } = await loginAgent(credentials);
	const labelValues = labelDefinitions.map(({ identifier }) => identifier);

	const existingService = (await getLabelerService(credentials)).service;
	if (existingService) {
		const existingLabelDefinitions = existingService.policies?.labelValueDefinitions;

		if (existingLabelDefinitions && existingLabelDefinitions.length && !overwriteExisting) {
			if (overwriteExisting === false) return;
			else if (overwriteExisting === undefined) {
				throw new Error(
					"Label definitions already exist. Use `overwriteExisting: true` to update them.",
				);
			}
		}
	}

	const record: AppBskyLabelerService.Main = {
		$type: "app.bsky.labeler.service",
		policies: { labelValues, labelValueDefinitions: labelDefinitions },
		// We implement com.atproto.moderation.createReport,
		// so we enable receiving reports:
		reasonTypes: ['com.atproto.moderation.defs#reasonOther'],
		subjectTypes: [
            'com.atproto.admin.defs#repoRef',
            'com.atproto.repo.strongRef'
        ],
		subjectCollections: [],
		createdAt: new Date().toISOString(),
	};

	const data: ComAtprotoRepoPutRecord.$input = {
		collection: "app.bsky.labeler.service",
		rkey: "self",
		repo: session.did,
		record,
		validate: true,
	};

	if (existingService) {
		await agent.post("com.atproto.repo.putRecord", { input: data });
	} else {
		await agent.post("com.atproto.repo.createRecord", { input: data });
	}
}

export async function getLabelerService(
	credentials: LoginCredentials,
): Promise<{ service?: AppBskyLabelerService.Main }> {
	const { agent, session } = await loginAgent(credentials);
	const response = await agent.get("com.atproto.repo.getRecord", {
		params: { collection: "app.bsky.labeler.service", rkey: "self", repo: session.did },
	});

	if (response.ok && is(AppBskyLabelerService.mainSchema, response.data)) {
		return { service: response.data };
	}

	return {};
}

export async function deleteLabelerDeclaration(credentials: LoginCredentials): Promise<void> {
	const { agent, session } = await loginAgent(credentials);
	await agent.post("com.atproto.repo.deleteRecord", {
		input: { collection: "app.bsky.labeler.service", rkey: "self", repo: session.did },
	});
}
