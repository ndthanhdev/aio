import "zx/globals";
import fse from "fs-extra";
import path from "node:path";
import { parseEnv } from "node:util";

/** Prefix of compose project names and last label of portless routes. */
export const projectName = "__REPO__";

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

export const getRepoRoot = async (
	directory = process.cwd(),
): Promise<string> => {
	const output = await $({
		cwd: directory,
		quiet: true,
	})`git rev-parse --show-toplevel`;

	return output.stdout.trim();
};

export const getComposeFile = (repoRoot: string): string =>
	path.join(repoRoot, "etc/docker/docker-compose.yml");

const readEnvFile = async (file: string): Promise<Record<string, string>> =>
	(await fse.pathExists(file))
		? (parseEnv(await fse.readFile(file, "utf8")) as Record<string, string>)
		: {};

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
 * portless route for this worktree's Caddy gateway: `<worktree>.<repo>`, for
 * example `main.<repo>`. With the host portless proxy running in `--wildcard`
 * mode, `<app>.<worktree>.<repo>.localhost` falls back to this route.
 */
export const toRouteName = (worktree: string): string =>
	[worktree, projectName].join(".");

/**
 * Reads the routed service hostnames from the inline Caddyfile in
 * etc/docker/docker-compose.yml.
 */
export const getGatewayServices = async (
	composeFile: string,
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
export const getComposeEnv = async (repoRoot: string): Promise<ComposeEnv> => {
	const fileEnv = await readEnvFile(path.join(repoRoot, "etc/docker/.env"));
	const override = process.env.WORKTREE ?? (fileEnv.WORKTREE || undefined);
	const worktree = override
		? toLabel(override)
		: await getWorktreeName(repoRoot);

	if (!worktree) {
		throw new Error(
			`WORKTREE must contain letters or digits, got "${override ?? ""}"`,
		);
	}

	return {
		GIT_COMMON_DIR: await getGitCommonDirectory(repoRoot),
		WORKTREE: worktree,
	};
};
