import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import { listSkillFiles, readRepoSkills } from "../skills";

const LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu;
const FENCE = /^```[\s\S]*?^```/gmu;

const skills = await readRepoSkills();

void describe("skill files", () => {
	for (const skill of skills) {
		void describe(skill.name, () => {
			void it("has relative markdown links that resolve", async () => {
				const files = await listSkillFiles(skill.directory);
				const markdown = files.filter((file) => file.endsWith(".md"));
				const broken: string[] = [];
				for (const file of markdown) {
					const raw = await readFile(path.join(skill.directory, file), "utf8");
					const source = raw.replaceAll(FENCE, "");
					for (const [, target = ""] of source.matchAll(LINK)) {
						if (/^[a-z][\d+.a-z-]*:/iu.test(target) || target.startsWith("#")) {
							continue;
						}
						const resolved = path.resolve(
							skill.directory,
							path.dirname(file),
							decodeURI(target.split("#")[0] ?? ""),
						);
						if (!existsSync(resolved)) {
							broken.push(`${file} -> ${target}`);
						}
					}
				}
				assert.deepEqual(broken, [], "broken links");
			});

			void it("mentions every bundled file in SKILL.md", async () => {
				const source = await readFile(
					path.join(skill.directory, "SKILL.md"),
					"utf8",
				);
				const files = await listSkillFiles(skill.directory);
				const bundled = files.filter(
					(file) =>
						file !== "SKILL.md" &&
						!file.startsWith("state/") &&
						!path.basename(file).startsWith("."),
				);
				const orphans = bundled.filter(
					(file) =>
						!source.includes(path.basename(file)) && !source.includes(file),
				);
				assert.deepEqual(orphans, [], "files SKILL.md never points to");
			});
		});
	}
});
