import { parse } from "yaml";

/** Where the checkout is mounted in the dev container. */
const WORKSPACE = "/workspace/";

interface ComposeFile {
	name?: unknown;
	services?: Record<string, ComposeService | undefined>;
}

interface ComposeService {
	ports?: unknown[];
	volumes?: unknown[];
}

export const parseCompose = (source: string): ComposeFile => {
	const parsed: unknown = parse(source);
	return parsed && typeof parsed === "object" ? (parsed as ComposeFile) : {};
};

const isNamedVolume = (source: string) =>
	source.length > 0 && !/^[$.~/]/u.test(source);

/**
 * Checkout paths (relative to the repo root) that named volumes are mounted
 * on, across all services. Docker creates these on the host, owned by root,
 * unless they exist before `docker compose up`.
 */
export const composeMountPoints = (source: string): string[] => {
	const points = new Set<string>();
	for (const service of Object.values(parseCompose(source).services ?? {})) {
		for (const volume of service?.volumes ?? []) {
			let from = "";
			let to = "";
			if (typeof volume === "string") {
				[from = "", to = ""] = volume.split(":");
			} else if (volume && typeof volume === "object") {
				const { source: volumeSource, target } = volume as {
					source?: unknown;
					target?: unknown;
				};
				from = typeof volumeSource === "string" ? volumeSource : "";
				to = typeof target === "string" ? target : "";
			}
			if (isNamedVolume(from) && to.startsWith(WORKSPACE)) {
				points.add(to.slice(WORKSPACE.length).replace(/\/$/u, ""));
			}
		}
	}
	return [...points].sort();
};

/** Checkout paths the Dockerfile creates with `mkdir` under /workspace, so new volumes are owned by the dev user. */
export const dockerfileMountPoints = (source: string): string[] => {
	const points = new Set<string>();
	const joined = source.replaceAll(/\\\r?\n/gu, " ");
	for (const match of joined.matchAll(/\bmkdir\b([^&;\n]*)/gu)) {
		for (const word of match[1].trim().split(/\s+/u)) {
			const unquoted = word.replaceAll(/["']/gu, "");
			if (unquoted.startsWith(WORKSPACE)) {
				points.add(unquoted.slice(WORKSPACE.length).replace(/\/$/u, ""));
			}
		}
	}
	return [...points].sort();
};

const STRING_LITERAL = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/gu;

/**
 * Whether `compose-up.ts` names `point`, so it can create it before
 * `docker compose up`: as one string (`"apps/site/.cache"`) or as string
 * segments joined in order (`path.join(root, "apps/site", ".cache")`).
 */
export const scriptMentionsPath = (script: string, point: string): boolean => {
	const literals = new Set(
		[...script.matchAll(STRING_LITERAL)].map((match) =>
			match[2].replaceAll(/^\.?\/+|\/+$/gu, ""),
		),
	);
	const segments = point.split("/");
	const reachable = new Set<number>([0]);
	for (let start = 0; start < segments.length; start++) {
		if (!reachable.has(start)) {
			continue;
		}
		for (let end = start + 1; end <= segments.length; end++) {
			if (literals.has(segments.slice(start, end).join("/"))) {
				reachable.add(end);
			}
		}
	}
	return reachable.has(segments.length);
};

export interface MountPointReport {
	composePoints: string[];
	missingInDockerfile: string[];
	missingInScript: string[];
}

/** Compares the compose volume mount points with the Dockerfile `mkdir` list and the compose-up script. */
export const checkMountPoints = (files: {
	compose: string;
	composeUp: string;
	dockerfile: string;
}): MountPointReport => {
	const composePoints = composeMountPoints(files.compose);
	const dockerfilePoints = new Set(dockerfileMountPoints(files.dockerfile));
	return {
		composePoints,
		missingInDockerfile: composePoints.filter(
			(point) => !dockerfilePoints.has(point),
		),
		missingInScript: composePoints.filter(
			(point) => !scriptMentionsPath(files.composeUp, point),
		),
	};
};
