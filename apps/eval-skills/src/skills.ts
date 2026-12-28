import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export const workspaceRoot = fileURLToPath(
	new URL("../../../", import.meta.url),
);

/** Skills developed in this repository, one folder each. */
export const skillsDirectory = path.join(workspaceRoot, "skills");

/** Skills every agent in this repository sees (symlinks into /skills and generated OpenSpec skills). */
export const agentSkillsDirectory = path.join(workspaceRoot, ".agents/skills");

export interface Skill {
	body: string;
	description: string;
	/** Absolute folder holding SKILL.md. */
	directory: string;
	frontmatter: Record<string, unknown>;
	name: string;
}

export interface SkillSummary {
	body: string;
	description: string;
	name: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/u;

/** Splits SKILL.md into its YAML frontmatter and markdown body. */
export const parseSkillFile = (
	source: string,
): { body: string; frontmatter: Record<string, unknown> } => {
	const match = FRONTMATTER.exec(source);
	if (!match) {
		throw new Error("SKILL.md must start with a `---` YAML frontmatter block");
	}
	const [, yamlSource = "", body = ""] = match;
	const frontmatter: unknown = parse(yamlSource);
	if (
		!frontmatter ||
		typeof frontmatter !== "object" ||
		Array.isArray(frontmatter)
	) {
		throw new Error("SKILL.md frontmatter must be a YAML mapping");
	}
	return { body, frontmatter: frontmatter as Record<string, unknown> };
};

export const readSkill = async (directory: string): Promise<Skill> => {
	const source = await readFile(path.join(directory, "SKILL.md"), "utf8");
	const { body, frontmatter } = parseSkillFile(source);
	return {
		body,
		description:
			typeof frontmatter.description === "string"
				? frontmatter.description.trim()
				: "",
		directory,
		frontmatter,
		name:
			typeof frontmatter.name === "string"
				? frontmatter.name
				: path.basename(directory),
	};
};

const listSkillDirectories = async (parent: string): Promise<string[]> => {
	const entries = await readdir(parent, { withFileTypes: true });
	return entries
		.filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
		.map((entry) => path.join(parent, entry.name))
		.sort();
};

/** The skills in /skills, the ones under evaluation. */
export const readRepoSkills = async (): Promise<Skill[]> => {
	const directories = await listSkillDirectories(skillsDirectory);
	return Promise.all(directories.map((directory) => readSkill(directory)));
};

/** Skills in .agents/skills that do not come from /skills, such as the generated OpenSpec skills. */
export const readOtherAgentSkills = async (): Promise<Skill[]> => {
	const repoSkillNames = new Set(await readdir(skillsDirectory));
	const directories = await listSkillDirectories(agentSkillsDirectory);
	return Promise.all(
		directories
			.filter((directory) => !repoSkillNames.has(path.basename(directory)))
			.map((directory) => readSkill(directory)),
	);
};

/**
 * Skill files relative to the skill folder. Runtime state (anything in a
 * `state/` folder except `.gitkeep`) is left out, as it is git-ignored.
 */
export const listSkillFiles = async (directory: string): Promise<string[]> => {
	const entries = await readdir(directory, {
		recursive: true,
		withFileTypes: true,
	});
	return entries
		.filter((entry) => entry.isFile())
		.map((entry) =>
			path.relative(directory, path.join(entry.parentPath, entry.name)),
		)
		.filter((file) => !file.startsWith("state/") || file === "state/.gitkeep")
		.sort();
};
