import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
	cp,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";

import {
	FakeWorkspace,
	type Mount,
	shellWords,
	splitCommandLine,
} from "./fake-workspace";
import { listSkillFiles, skillsDirectory } from "./skills";

const run = promisify(execFile);
const ROOT = "/home/dev/acme";

const repoDocsFiles = async (): Promise<Record<string, string>> => {
	const directory = path.join(skillsDirectory, "repo-docs");
	const files = await listSkillFiles(directory);
	return Object.fromEntries(
		await Promise.all(
			files.map(
				async (file) =>
					[file, await readFile(path.join(directory, file), "utf8")] as const,
			),
		),
	);
};

const workspace = (files: Record<string, string> = {}, mounts: Mount[] = []) =>
	new FakeWorkspace({ files, root: ROOT }, mounts);

void describe("command line parsing", () => {
	void it("splits words with quotes and escapes", () => {
		assert.deepEqual(shellWords(String.raw`sed -i 's/a b/c/' "x y" z\ w`), [
			"sed",
			"-i",
			"s/a b/c/",
			"x y",
			"z w",
		]);
	});

	void it("splits chains and pipelines outside quotes", () => {
		assert.deepEqual(
			splitCommandLine("cd x && grep 'a|b' f | head -1; echo done"),
			[
				{ operator: ";", stages: ["cd x"] },
				{ operator: "&&", stages: ["grep 'a|b' f", "head -1"] },
				{ operator: ";", stages: ["echo done"] },
			],
		);
	});
});

void describe("FakeWorkspace", () => {
	void it("writes heredocs and appends with redirects", () => {
		const fake = workspace({ ".gitignore": "node_modules/\n" });
		fake.run("cat > etc/docker/.env.example <<'EOF'\nWORKTREE=\nUID=1000\nEOF");
		fake.run('echo ".env" >> .gitignore');
		assert.equal(fake.read("etc/docker/.env.example"), "WORKTREE=\nUID=1000\n");
		assert.equal(fake.read(".gitignore"), "node_modules/\n.env\n");
	});

	void it("copies mounted templates and fills placeholders with sed", () => {
		const fake = workspace({}, [
			{
				aliases: [],
				files: {
					"templates/docker-compose.yml": "name: __REPO__-x\n",
					"templates/Dockerfile": "FROM __REPO__\n",
				},
				location: ".agents/skills/moon-docker-dev",
			},
		]);
		assert.equal(
			fake.run(
				"mkdir -p etc/docker && cp .agents/skills/moon-docker-dev/templates/* etc/docker/",
			).exitCode,
			0,
		);
		fake.run("sed -i 's/__REPO__/acme/g' etc/docker/*");
		assert.equal(fake.read("etc/docker/docker-compose.yml"), "name: acme-x\n");
		assert.equal(fake.read("etc/docker/Dockerfile"), "FROM acme\n");
		assert.deepEqual(
			fake.changes().map((change) => change.path),
			["etc/docker/Dockerfile", "etc/docker/docker-compose.yml"],
		);
	});

	void it("follows mount aliases and keeps paths inside the root", () => {
		const fake = workspace({}, [
			{
				aliases: [".agents/skills/repo-docs"],
				files: { "SKILL.md": "# repo-docs\n" },
				location: "skills/repo-docs",
			},
		]);
		assert.equal(
			fake.read(`${ROOT}/.agents/skills/repo-docs/SKILL.md`),
			"# repo-docs\n",
		);
		fake.write(".agents/skills/repo-docs/state/index.md", "# Index\n");
		assert.equal(fake.read("skills/repo-docs/state/index.md"), "# Index\n");
		assert.throws(() => fake.resolve("../other"), /outside the workspace/u);
		assert.throws(() => fake.resolve("/etc/passwd"), /outside the workspace/u);
	});

	void it("mounts lazy skills without counting them as workspace changes", () => {
		const fake = workspace({ "README.md": "# Shop\n" });
		assert.equal(
			fake.read(".agents/skills/vietqr-quick-link/SKILL.md"),
			undefined,
		);
		fake.mount({
			aliases: [],
			files: { "SKILL.md": "# VietQR\n" },
			location: ".agents/skills/vietqr-quick-link",
		});
		assert.equal(
			fake.read(".agents/skills/vietqr-quick-link/SKILL.md"),
			"# VietQR\n",
		);
		assert.deepEqual(fake.changes(), []);
	});

	void it("adds devDependencies with yarn add", () => {
		const fake = workspace({
			"package.json":
				'{\n\t"name": "acme",\n\t"devDependencies": { "zx": "^8.7.1" }\n}\n',
		});
		fake.run("yarn add -D portless@^0.15.12");
		assert.deepEqual(JSON.parse(fake.read("package.json") ?? "{}"), {
			devDependencies: { portless: "^0.15.12", zx: "^8.7.1" },
			name: "acme",
		});
	});

	void it("answers unknown commands without touching anything", () => {
		const fake = workspace({ "a.txt": "a\n" });
		const result = fake.run("python3 -c 'import os'");
		assert.equal(result.exitCode, 127);
		assert.deepEqual(fake.changes(), []);
	});

	void it("simulates repo-docs prepare.mjs like the real script", async () => {
		const skillFiles = await repoDocsFiles();
		const temporary = await mkdtemp(path.join(tmpdir(), "eval-skills-"));
		try {
			await cp(
				path.join(skillsDirectory, "repo-docs"),
				path.join(temporary, "skills/repo-docs"),
				{
					filter: (source) =>
						!source.includes("/state/") || source.endsWith("/state/.gitkeep"),
					recursive: true,
				},
			);
			await mkdir(path.join(temporary, "docs/how-tos"), { recursive: true });
			await writeFile(
				path.join(temporary, "docs/how-tos/deploy.md"),
				"# Deploy\n",
			);
			const real = await run(
				process.execPath,
				["skills/repo-docs/scripts/prepare.mjs"],
				{ cwd: temporary },
			);

			const fake = workspace({ "docs/how-tos/deploy.md": "# Deploy\n" }, [
				{
					aliases: [".agents/skills/repo-docs"],
					files: skillFiles,
					location: "skills/repo-docs",
				},
			]);
			const simulated = fake.run(
				"node .agents/skills/repo-docs/scripts/prepare.mjs",
			);

			assert.equal(
				simulated.output.replaceAll(ROOT, temporary).trim(),
				real.stdout.trim(),
			);
			const realFolders = await readdir(path.join(temporary, "docs"));
			assert.deepEqual(
				fake.list("docs"),
				realFolders.map((name) => `${name}/`).sort(),
			);
			assert.equal(
				fake.read("skills/repo-docs/state/index.md"),
				await readFile(
					path.join(temporary, "skills/repo-docs/state/index.md"),
					"utf8",
				),
			);
		} finally {
			await rm(temporary, { force: true, recursive: true });
		}
	});
});
