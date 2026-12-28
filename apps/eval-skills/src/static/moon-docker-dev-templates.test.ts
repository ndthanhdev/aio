import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { parse } from "yaml";

import { checkMountPoints } from "../moon-docker-dev";
import { skillsDirectory } from "../skills";

const skillDirectory = path.join(skillsDirectory, "moon-docker-dev");
const templatesDirectory = path.join(skillDirectory, "templates");
const PLACEHOLDER = /__[A-Z][\dA-Z_]*__/gu;

/** Values for an aio-like repo, used to check the filled-in templates. */
const VALUES: Record<string, string> = {
	__APP__: "site",
	__APP_DIR__: "apps/site",
	__APP_PORT__: "8000",
	__REPO__: "acme",
};

const skill = await readFile(path.join(skillDirectory, "SKILL.md"), "utf8");
const templateEntries = await readdir(templatesDirectory);
const templateNames = templateEntries.sort();
const templates = Object.fromEntries(
	await Promise.all(
		templateNames.map(
			async (name) =>
				[
					name,
					await readFile(path.join(templatesDirectory, name), "utf8"),
				] as const,
		),
	),
);
const filled: Partial<Record<string, string>> = Object.fromEntries(
	Object.entries(templates).map(([name, source]) => [
		name,
		source.replaceAll(
			PLACEHOLDER,
			(placeholder) => VALUES[placeholder] ?? placeholder,
		),
	]),
);
const template = (name: string): string => {
	const source = filled[name];
	assert.ok(source !== undefined, `templates/${name} exists`);
	return source;
};

void describe("moon-docker-dev templates", () => {
	void it("uses exactly the placeholders SKILL.md documents", () => {
		const documented = [...skill.matchAll(/^- `(__[A-Z][\dA-Z_]*__)`:/gmu)]
			.map((match) => match[1])
			.sort();
		const used = [
			...new Set(
				Object.values(templates).flatMap(
					(source) => source.match(PLACEHOLDER) ?? [],
				),
			),
		].sort();
		assert.deepEqual(used, documented);
		assert.deepEqual(
			Object.keys(VALUES).sort(),
			documented,
			"this test fills every documented placeholder",
		);
	});

	void it("lists every template in the SKILL.md template table", () => {
		const missing = templateNames.filter(
			(name) => !skill.includes(`\`${name}\``),
		);
		assert.deepEqual(missing, []);
	});

	void it("renders a per-worktree compose project with a single Caddy gateway", () => {
		const document = parse(template("docker-compose.yml")) as {
			configs?: Record<string, { content?: string } | undefined>;
			name?: unknown;
			services?: Record<
				string,
				| {
						configs?: unknown[];
						environment?: unknown;
						image?: unknown;
						ports?: unknown[];
				  }
				| undefined
			>;
		};
		assert.equal(document.name, "acme-${WORKTREE:-main}");
		assert.equal(document.services?.gateway?.image, "caddy:2-alpine");
		assert.deepEqual(document.services.gateway.ports, ["127.0.0.1::80"]);
		assert.equal(
			document.services.site?.ports,
			undefined,
			"app services stay internal without host ports",
		);
		const caddyfile = document.configs?.caddyfile?.content ?? "";
		assert.match(caddyfile, /auto_https off/u);
		assert.match(
			caddyfile,
			/http:\/\/site\.\$\{WORKTREE:-main\}\.acme\.localhost/u,
		);
		assert.match(caddyfile, /reverse_proxy site:8000/u);
	});

	void it("declares every named volume it mounts", () => {
		const document = parse(template("docker-compose.yml")) as {
			services: Record<string, { volumes?: string[] }>;
			volumes: Record<string, unknown>;
		};
		const used = Object.values(document.services)
			.flatMap((service) => service.volumes ?? [])
			.map((volume) => volume.split(":")[0] ?? "")
			.filter((source) => !/^[$.~/]/u.test(source));
		assert.deepEqual(
			[...new Set(used)].sort(),
			Object.keys(document.volumes).sort(),
		);
	});

	void it("creates every volume mount point in the Dockerfile and in compose-up first", () => {
		const report = checkMountPoints({
			compose: template("docker-compose.yml"),
			composeUp: template("compose-up.ts"),
			dockerfile: template("Dockerfile"),
		});
		assert.ok(
			report.composePoints.length > 0,
			"the compose file mounts volumes into the checkout",
		);
		assert.deepEqual(
			report.missingInDockerfile,
			[],
			"mount points the Dockerfile does not create",
		);
		assert.deepEqual(
			report.missingInScript,
			[],
			"mount points compose-up does not create",
		);
	});

	void it("keeps the build context to .prototools and installs tools only from it", () => {
		assert.deepEqual(template("Dockerfile.dockerignore").trim().split("\n"), [
			"*",
			"!.prototools",
		]);
		const installs = [
			...template("Dockerfile").matchAll(/proto install([^\n&\\]*)/gu),
		].map((match) => match[1].trim());
		assert.ok(installs.length > 0, "the Dockerfile installs tools with proto");
		for (const install of installs) {
			assert.match(
				install,
				/^[a-z]+$/u,
				`\`proto install ${install}\` takes the version from .prototools`,
			);
		}
	});

	void it("documents every variable the compose file reads in env.example", () => {
		const read = [
			...template("docker-compose.yml").matchAll(/\$\{(\w+)/gu),
		].map((match) => match[1]);
		const declared = [...template("env.example").matchAll(/^(\w+)=/gmu)].map(
			(match) => match[1],
		);
		const set = new Set(["GIT_COMMON_DIR", ...declared]);
		assert.deepEqual(
			[...new Set(read)].filter((name) => !set.has(name)),
			[],
		);
	});

	void it("defines local-only compose tasks that point at the scripts", () => {
		const { tasks } = parse(template("moon-tasks.yml")) as {
			tasks: Record<
				string,
				{ options?: { runInCI?: unknown }; script?: string }
			>;
		};
		for (const name of ["compose-up", "compose-down"]) {
			const task = tasks[name];
			assert.ok(task, `${name} task`);
			assert.equal(task.options?.runInCI, false, `${name} stays out of CI`);
			const script = path.basename(task.script ?? "");
			assert.ok(
				templateNames.includes(script),
				`${name} runs templates/${script}`,
			);
		}
	});

	void it("has TypeScript templates that parse once filled in", () => {
		for (const name of templateNames.filter((file) => file.endsWith(".ts"))) {
			const output = ts.transpileModule(template(name), {
				fileName: name,
				reportDiagnostics: true,
			});
			const messages = (output.diagnostics ?? []).map((diagnostic) =>
				ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
			);
			assert.deepEqual(messages, [], `${name} syntax`);
		}
	});
});
