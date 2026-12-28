#!/usr/bin/env -S yarn dlx tsx
import "zx/globals";
import {
	ensureComposeMountPoints,
	getComposeEnv,
	getContainerEvalEnv,
} from "@n8v/scripts/utils/compose-env";
import { workDirs } from "@n8v/scripts/utils/work-dirs";

const ALLOWED_TASKS = new Set([
	"eval",
	"eval-task",
	"eval-trigger",
	"static",
	"typecheck",
]);

const cliArguments = process.argv.slice(2);
const task = cliArguments.at(0) ?? "eval";
const restArguments = cliArguments.slice(1);

if (!ALLOWED_TASKS.has(task)) {
	throw new Error(
		`Unknown eval-skills task "${task}". Expected one of: ${[...ALLOWED_TASKS].join(", ")}.\n` +
			"Usage: moon run scripts:compose-eval [-- <task> [-- <promptfoo flags>]]",
	);
}

const passthrough =
	restArguments.at(0) === "--" ? restArguments.slice(1) : restArguments;

const composeEnv = await getComposeEnv();
const evalEnv = await getContainerEvalEnv();

if (evalEnv.rewrittenBaseUrl) {
	console.log(
		`Rewriting EVAL_SKILLS_LLM_BASE_URL for container access: ${evalEnv.rewrittenBaseUrl.from} -> ${evalEnv.rewrittenBaseUrl.to}`,
	);
}

const composeFile = workDirs.etc.docker.compose.path;
const envKeys = Object.keys(evalEnv.overrides);
// Pass `-e KEY` without `=VALUE` so Docker Compose reads the value from its
// process environment and secrets are never placed on the command line.
const envFlags = envKeys.flatMap((key) => ["-e", key]);
const dockerEnv = {
	...process.env,
	...composeEnv,
	...evalEnv.overrides,
};

const moonCommand = [
	"moon",
	"run",
	`eval-skills:${task}`,
	...(passthrough.length > 0 ? ["--", ...passthrough] : []),
];

const running = await $({
	env: dockerEnv,
	quiet: true,
})`docker compose -f ${composeFile} ps --status running --services`;
const runningServices = new Set(
	running.stdout
		.split(/\r?\n/u)
		.map((line) => line.trim())
		.filter(Boolean),
);

const result = runningServices.has("eval-skills")
	? await $({
			env: dockerEnv,
			nothrow: true,
			stdio: "inherit",
		})`docker compose -f ${composeFile} exec ${envFlags} eval-skills ${moonCommand}`
	: await (async () => {
			await ensureComposeMountPoints();
			return $({
				env: dockerEnv,
				nothrow: true,
				stdio: "inherit",
			})`docker compose -f ${composeFile} run --rm --no-deps ${envFlags} eval-skills bash -lc ${'yarn install && exec "$@"'} -- ${moonCommand}`;
		})();

process.exitCode = result.exitCode ?? 1;
