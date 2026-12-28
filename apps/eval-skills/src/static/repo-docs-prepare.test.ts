import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
	cp,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";

import { skillsDirectory } from "../skills";

const run = promisify(execFile);
const FOLDERS = ["concepts", "how-it-works", "how-tos", "conventions"];

let temporary = "";
let repo = "";

/** A fresh repository with the skill copied to skills/repo-docs, without runtime state. */
const createRepo = async (): Promise<string> => {
	const directory = await mkdtemp(path.join(temporary, "repo-"));
	await cp(
		path.join(skillsDirectory, "repo-docs"),
		path.join(directory, "skills/repo-docs"),
		{
			filter: (source) =>
				!source.includes("/state/") || source.endsWith("/state/.gitkeep"),
			recursive: true,
		},
	);
	return directory;
};

const prepare = (script: string, cwd: string) =>
	run(process.execPath, [script], { cwd });

void describe("repo-docs scripts/prepare.mjs", () => {
	before(async () => {
		temporary = await mkdtemp(path.join(tmpdir(), "eval-skills-"));
		repo = await createRepo();
	});

	after(async () => {
		await rm(temporary, { force: true, recursive: true });
	});

	void it("creates the docs folders and the index", async () => {
		const { stdout } = await prepare(
			"skills/repo-docs/scripts/prepare.mjs",
			repo,
		);
		for (const folder of FOLDERS) {
			assert.ok(existsSync(path.join(repo, "docs", folder)), `docs/${folder}/`);
		}
		assert.equal(
			await readFile(
				path.join(repo, "skills/repo-docs/state/index.md"),
				"utf8",
			),
			"# Repo Docs Index\n",
		);
		assert.match(stdout, /docs\/ structure is ready/u);
	});

	void it("keeps existing docs and the index on a second run", async () => {
		const index = "# Repo Docs Index\n\n- docs/how-tos/deploy.md\n";
		await writeFile(path.join(repo, "skills/repo-docs/state/index.md"), index);
		await writeFile(path.join(repo, "docs/how-tos/deploy.md"), "# Deploy\n");
		const { stdout } = await prepare(
			"skills/repo-docs/scripts/prepare.mjs",
			repo,
		);
		assert.equal(
			await readFile(
				path.join(repo, "skills/repo-docs/state/index.md"),
				"utf8",
			),
			index,
		);
		assert.equal(
			await readFile(path.join(repo, "docs/how-tos/deploy.md"), "utf8"),
			"# Deploy\n",
		);
		assert.match(stdout, /index\.md already exists/u);
	});

	void it("finds the repository root from its own location, not the working directory", async () => {
		const other = await createRepo();
		await prepare(
			path.join(other, "skills/repo-docs/scripts/prepare.mjs"),
			temporary,
		);
		assert.ok(existsSync(path.join(other, "docs/how-it-works")));
		assert.ok(!existsSync(path.join(temporary, "docs")));
	});

	void it("writes to the repository root when run through the .agents/skills symlink", async () => {
		const linked = await createRepo();
		await mkdir(path.join(linked, ".agents/skills"), { recursive: true });
		await symlink(
			"../../skills/repo-docs",
			path.join(linked, ".agents/skills/repo-docs"),
		);
		await prepare(".agents/skills/repo-docs/scripts/prepare.mjs", linked);
		assert.ok(
			existsSync(path.join(linked, "docs/how-tos")),
			"docs/ at the repository root",
		);
		assert.ok(
			!existsSync(path.join(linked, ".agents/docs")),
			"not next to the symlink",
		);
		assert.ok(existsSync(path.join(linked, "skills/repo-docs/state/index.md")));
	});
});
