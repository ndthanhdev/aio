import "zx/globals";
import { workDirs } from "@n8v/scripts/utils/work-dirs";
import fse from "fs-extra";
// eslint-disable-next-line unicorn/import-style
import * as path from "node:path";
import { parseEnv } from "node:util";

/** Prefix of compose project names and last label of portless routes. */
export const projectName = "aio";

/** Compose service and internal port for the Caddy reverse-proxy gateway. */
export const gatewayService = "gateway";
export const gatewayPort = 80;

/** Variables etc/docker/docker-compose.yml reads. */
export interface ComposeEnv {
	/**
	 * Absolute path of the repository's shared `.git`. A linked worktree's `.git`
	 * file points into it, so compose mounts it at the same path.
	 */
	GIT_COMMON_DIR: string;
	WORKTREE: string;
}

export interface ContainerEvalEnv {
	overrides: Record<string, string>;
	rewrittenBaseUrl?: { from: string; to: string };
}

const EVAL_ENV_KEYS = [
	"EVAL_SKILLS_LLM_API_KEY",
	"EVAL_SKILLS_LLM_BASE_URL",
	"EVAL_SKILLS_LLM_MODEL",
	"PROMPTFOO_PASS_RATE_THRESHOLD",
] as const;

const LOOPBACK_HOSTS = new Set(["::1", "[::1]", "127.0.0.1", "localhost"]);

/**
 * Checkout paths where compose mounts named volumes (plus `.tmp/promptfoo` for
 * the viewer). Docker creates missing volume mount points on the host owned by
 * root, so scripts ensure them before invoking Docker Compose.
 */
export const composeMountPoints = [
	path.join(workDirs.path, "node_modules"),
	path.join(workDirs.path, ".moon/cache"),
	workDirs.apps.site.cache.path,
	workDirs.apps.site.public.path,
	path.join(workDirs.apps.site.path, "node_modules"),
	path.join(workDirs.apps.evalSkills.path, "node_modules"),
	workDirs.temporary.promptfoo.path,
];

export const ensureComposeMountPoints = async (): Promise<void> => {
	await Promise.all(
		composeMountPoints.map((directory) => fse.ensureDir(directory)),
	);
};

/**
 * Rewrites a loopback URL (`localhost`, `127.0.0.1`, `[::1]`) to
 * `host.docker.internal` so a container can reach an LLM server running on the
 * host via Docker's `host-gateway`. Remote URLs are returned unchanged.
 */
export const rewriteLoopbackUrlForContainer = (
	value: string,
): { rewritten: boolean; url: string } => {
	try {
		const parsed = new URL(value);
		if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
			return { rewritten: false, url: value };
		}
		const hadTrailingSlash = value.endsWith("/");
		parsed.hostname = "host.docker.internal";
		const serialized = parsed.toString();
		return {
			rewritten: true,
			url:
				!hadTrailingSlash && serialized.endsWith("/")
					? serialized.slice(0, -1)
					: serialized,
		};
	} catch {
		return { rewritten: false, url: value };
	}
};

const readEnvFile = async (file: string): Promise<Record<string, string>> =>
	(await fse.pathExists(file))
		? (parseEnv(await fse.readFile(file, "utf8")) as Record<string, string>)
		: {};

/**
 * Collects eval-skills env overrides to pass into the container: any supported
 * variable set in the host shell (taking precedence over root `.env`), plus a
 * container-reachable `EVAL_SKILLS_LLM_BASE_URL` if it points at loopback.
 */
export const getContainerEvalEnv = async (
	rootEnvFile = path.join(workDirs.path, ".env"),
): Promise<ContainerEvalEnv> => {
	const fileEnv = await readEnvFile(rootEnvFile);
	const overrides: Record<string, string> = {};

	for (const key of EVAL_ENV_KEYS) {
		const shellValue = process.env[key];
		if (shellValue !== undefined) {
			overrides[key] = shellValue;
		}
	}

	const effectiveBaseUrl =
		process.env.EVAL_SKILLS_LLM_BASE_URL ?? fileEnv.EVAL_SKILLS_LLM_BASE_URL;
	if (effectiveBaseUrl) {
		const rewritten = rewriteLoopbackUrlForContainer(effectiveBaseUrl);
		if (rewritten.rewritten) {
			overrides.EVAL_SKILLS_LLM_BASE_URL = rewritten.url;
			return {
				overrides,
				rewrittenBaseUrl: { from: effectiveBaseUrl, to: rewritten.url },
			};
		}
	}

	return { overrides };
};

const toLabel = (value: string): string =>
	value
		.toLowerCase()
		.replaceAll(/[^a-z\d-]+/gu, "-")
		.replaceAll(/^-+|-+$/gu, "");

/** `main` in the main checkout; the linked worktree's folder name otherwise. */
export const getWorktreeName = async (directory: string): Promise<string> => {
	const git = $({ cwd: directory, quiet: true });
	const outputs = await Promise.all([
		git`git rev-parse --path-format=absolute --git-dir`,
		git`git rev-parse --path-format=absolute --git-common-dir`,
		git`git rev-parse --show-toplevel`,
	]);
	const [gitDirectory, commonDirectory, topLevel] = outputs.map((output) =>
		output.stdout.trim(),
	);

	if (gitDirectory === commonDirectory) {
		return "main";
	}

	return toLabel(path.basename(topLevel));
};

/**
 * portless route for this worktree's Caddy gateway: `main.aio`, or `bk.aio` in
 * worktree `bk`. With the host portless proxy running in `--wildcard` mode,
 * `<service>.<worktree>.aio.localhost` falls back to this route.
 */
export const toRouteName = (worktree: string): string =>
	[worktree, projectName].join(".");

/**
 * Reads the routed service hostnames from the inline Caddyfile in
 * etc/docker/docker-compose.yml (`http://<service>.${WORKTREE:-main}.aio.localhost`).
 */
export const getGatewayServices = async (
	composeFile = workDirs.etc.docker.compose.path,
): Promise<string[]> => {
	const source = await fse.readFile(composeFile, "utf8");
	const matches = [
		...source.matchAll(/^\s*http:\/\/([a-z\d-]+)\.\$\{WORKTREE[^}]*\}\./gmu),
	];
	return [...new Set(matches.map((match) => match[1]))];
};

const getGitCommonDirectory = async (directory: string): Promise<string> => {
	const output = await $({
		cwd: directory,
		quiet: true,
	})`git rev-parse --path-format=absolute --git-common-dir`;

	return output.stdout.trim();
};

/**
 * Resolves WORKTREE from the shell environment, then etc/docker/.env, then the
 * worktree itself. Empty values count as unset, as they do in compose's
 * `${VAR:-default}`.
 */
export const getComposeEnv = async ({
	directory = workDirs.path,
	envFile = workDirs.etc.docker.env.path,
}: { directory?: string; envFile?: string } = {}): Promise<ComposeEnv> => {
	const fileEnv = await readEnvFile(envFile);
	const override = process.env.WORKTREE ?? (fileEnv.WORKTREE || undefined);
	const worktree = override
		? toLabel(override)
		: await getWorktreeName(directory);

	if (!worktree) {
		throw new Error(
			`WORKTREE must contain letters or digits, got "${override ?? ""}"`,
		);
	}

	return {
		GIT_COMMON_DIR: await getGitCommonDirectory(directory),
		WORKTREE: worktree,
	};
};
