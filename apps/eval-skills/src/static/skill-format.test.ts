import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readRepoSkills } from "../skills";

/** Frontmatter fields defined by the Agent Skills specification (agentskills.io/specification). */
const SPEC_FIELDS = new Set([
	"allowed-tools",
	"compatibility",
	"description",
	"license",
	"metadata",
	"name",
]);
const NAME = /^[a-z\d]+(?:-[a-z\d]+)*$/u;
const MAX_LINES = 500;
/** About 5000 tokens, the spec's recommended ceiling for the SKILL.md body. */
const MAX_BODY_CHARACTERS = 20_000;

const skills = await readRepoSkills();

void describe("SKILL.md format", () => {
	for (const skill of skills) {
		const folder = skill.directory.split("/").at(-1) ?? "";
		void describe(folder, () => {
			void it("has a spec-compliant name that matches its folder", () => {
				const { name } = skill.frontmatter;
				assert.equal(typeof name, "string", "name is required");
				assert.ok(
					typeof name === "string" && name.length <= 64,
					"name is at most 64 characters",
				);
				assert.match(
					String(name),
					NAME,
					"lowercase letters, digits and single hyphens, not at either end",
				);
				assert.equal(name, folder, "name matches the folder name");
			});

			void it("has a description of 1 to 1024 characters", () => {
				const { description } = skill.frontmatter;
				assert.equal(typeof description, "string", "description is required");
				const text = String(description).trim();
				assert.ok(text.length > 0, "description is not empty");
				assert.ok(
					text.length <= 1024,
					`description is ${text.length} characters`,
				);
			});

			void it("uses only frontmatter fields from the spec, with valid values", () => {
				const unknown = Object.keys(skill.frontmatter).filter(
					(key) => !SPEC_FIELDS.has(key),
				);
				assert.deepEqual(unknown, [], "unknown frontmatter fields");
				const { compatibility, metadata } = skill.frontmatter;
				if (compatibility !== undefined) {
					assert.ok(
						typeof compatibility === "string" &&
							compatibility.length > 0 &&
							compatibility.length <= 500,
						"compatibility is 1 to 500 characters",
					);
				}
				if (metadata !== undefined) {
					assert.ok(
						metadata !== null &&
							typeof metadata === "object" &&
							Object.values(metadata).every(
								(value) => typeof value === "string",
							),
						"metadata maps strings to strings",
					);
				}
				const allowedTools = skill.frontmatter["allowed-tools"];
				if (allowedTools !== undefined) {
					assert.equal(
						typeof allowedTools,
						"string",
						"allowed-tools is a space-separated string",
					);
				}
			});

			void it(`keeps SKILL.md under ${MAX_LINES} lines and about 5000 tokens`, () => {
				const lines = skill.body.split("\n").length;
				assert.ok(skill.body.trim().length > 0, "the body has instructions");
				assert.ok(lines < MAX_LINES, `SKILL.md body has ${lines} lines`);
				assert.ok(
					skill.body.length <= MAX_BODY_CHARACTERS,
					`SKILL.md body has ${skill.body.length} characters`,
				);
			});
		});
	}
});
