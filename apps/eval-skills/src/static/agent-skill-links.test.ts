import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { lstat, readdir, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import {
	agentSkillsDirectory,
	skillsDirectory,
	workspaceRoot,
} from "../skills";

/** Skills kept out of .agents/skills on purpose; remove a name once its link is added. */
const STANDALONE_SKILLS = new Set(["vietqr-quick-link"]);

/** Skill folders agent harnesses read in this repository. */
const AGENT_SKILL_DIRECTORIES = [
	".agents/skills",
	".claude/skills",
	".cursor/skills",
	".opencode/skills",
];

const skillEntries = await readdir(skillsDirectory, { withFileTypes: true });
const skillNames = skillEntries
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name);

const lstatOrUndefined = async (file: string) => {
	try {
		return await lstat(file);
	} catch {
		return;
	}
};

void describe(".agents/skills links", () => {
	for (const name of skillNames) {
		const link = path.join(agentSkillsDirectory, name);
		if (STANDALONE_SKILLS.has(name)) {
			void it(`${name} stays standalone`, async () => {
				assert.equal(
					await lstatOrUndefined(link),
					undefined,
					`${name} is linked now; remove it from STANDALONE_SKILLS`,
				);
			});
			continue;
		}
		void it(`links ${name} to ../../skills/${name}`, async () => {
			const stats = await lstatOrUndefined(link);
			assert.ok(stats?.isSymbolicLink(), `.agents/skills/${name} is a symlink`);
			assert.equal(await readlink(link), `../../skills/${name}`);
			assert.equal(await realpath(link), path.join(skillsDirectory, name));
		});
	}
});

void describe("agent skill folders", () => {
	for (const directory of AGENT_SKILL_DIRECTORIES) {
		const absolute = path.join(workspaceRoot, directory);
		if (!existsSync(absolute)) {
			continue;
		}
		void it(`${directory} has no dangling or misnamed links`, async () => {
			const problems: string[] = [];
			for (const entry of await readdir(absolute, { withFileTypes: true })) {
				if (!entry.isSymbolicLink()) {
					continue;
				}
				const link = path.join(absolute, entry.name);
				let target: string;
				try {
					target = await realpath(link);
				} catch {
					problems.push(
						`${entry.name} -> ${await readlink(link)} does not resolve`,
					);
					continue;
				}
				if (
					target.startsWith(`${skillsDirectory}/`) &&
					path.basename(target) !== entry.name
				) {
					problems.push(
						`${entry.name} points at skills/${path.basename(target)}`,
					);
				}
			}
			assert.deepEqual(problems, []);
		});
	}
});
