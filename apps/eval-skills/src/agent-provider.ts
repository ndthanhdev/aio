import type { ProviderResponse } from "promptfoo";

import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, stepCountIs, tool, type ToolSet } from "ai";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import { FakeWorkspace, type Mount } from "./fake-workspace";
import {
	distractorSkills,
	type Fixture,
	type FixtureName,
	fixtures,
} from "./fixtures";
import { listSkillFiles, readOtherAgentSkills, readRepoSkills } from "./skills";

/** One tool call the model made, as recorded in `metadata.toolCalls`. */
export interface ToolCallRecord {
	input: Record<string, unknown>;
	name: string;
}

interface AgentProviderConfig {
	/** Environment variable that holds the API key for `baseUrl`. */
	apiKeyEnv: string;
	/** OpenAI-compatible endpoint serving `model`. */
	baseUrl: string;
	maxOutputTokens?: number;
	/** Model steps per test, each one a completion that may call tools. */
	maxSteps?: number;
	model: string;
}

interface AgentVariables {
	/** Checkout the agent works in; defaults to `acme`. */
	fixture?: FixtureName;
	/** Overrides the configured step budget for one test. */
	maxSteps?: number | string;
	/**
	 * Skill the user invoked explicitly. Its content is sent with the task, as
	 * harnesses do for a `/skill` invocation, so the test grades how the agent
	 * follows the skill rather than whether it picks it.
	 */
	skill?: string;
}

interface CallContext {
	vars: Record<string, unknown>;
}

interface CallOptions {
	abortSignal?: AbortSignal;
}

interface CatalogSkill {
	body: string;
	description: string;
	/** Files of a skill from /skills, relative to its folder; empty for other skills. */
	files: Record<string, string>;
	fromRepo: boolean;
	name: string;
}

const readSkillFiles = async (
	directory: string,
): Promise<Record<string, string>> => {
	const files = await listSkillFiles(directory);
	const contents = await Promise.all(
		files.map((file) => readFile(path.join(directory, file), "utf8")),
	);
	return Object.fromEntries(
		files.map((file, index) => [file, contents[index] ?? ""]),
	);
};

/** The skills under evaluation, the repo's other agent skills, and the distractors, sorted by name. */
const loadCatalog = async (): Promise<CatalogSkill[]> => {
	const [repoSkills, otherSkills] = await Promise.all([
		readRepoSkills(),
		readOtherAgentSkills(),
	]);
	const fromRepo = await Promise.all(
		repoSkills.map(async (skill) => ({
			...skill,
			files: await readSkillFiles(skill.directory),
			fromRepo: true,
		})),
	);
	const others = [...otherSkills, ...distractorSkills].map((skill) => ({
		body: skill.body,
		description: skill.description,
		files: {},
		fromRepo: false,
		name: skill.name,
	}));
	return [...fromRepo, ...others].sort((left, right) =>
		left.name.localeCompare(right.name),
	);
};

let catalogPromise: Promise<CatalogSkill[]> | undefined;
const getCatalog = (): Promise<CatalogSkill[]> => {
	catalogPromise ??= loadCatalog();
	return catalogPromise;
};

/** Folder a skill lives in, relative to the checkout. */
const skillLocation = (fixture: Fixture, name: string): string =>
	fixture.repoSkills?.includes(name)
		? `skills/${name}`
		: `.agents/skills/${name}`;

const skillMount = (fixture: Fixture, skill: CatalogSkill): Mount => ({
	aliases: fixture.repoSkills?.includes(skill.name)
		? [`.agents/skills/${skill.name}`]
		: [],
	files: skill.files,
	location: skillLocation(fixture, skill.name),
});

const createWorkspace = (
	fixture: Fixture,
	catalog: CatalogSkill[],
	invokedSkill?: string,
): FakeWorkspace => {
	const mounts: Mount[] = catalog
		.filter(
			(skill) =>
				skill.fromRepo &&
				(fixture.repoSkills?.includes(skill.name) ||
					skill.name === invokedSkill),
		)
		.map((skill) => skillMount(fixture, skill));
	return new FakeWorkspace(fixture, mounts);
};

const escapeXml = (value: string) =>
	value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");

const skillContent = (skill: CatalogSkill, fixture: Fixture): string => {
	const base = `${fixture.root}/${skillLocation(fixture, skill.name)}`;
	return [
		`<skill_content name="${skill.name}">`,
		`# Skill: ${skill.name}`,
		"",
		skill.body.trim(),
		"",
		`Base directory for this skill: ${base}`,
		"Relative paths in this skill (e.g., scripts/, references/, templates/) are relative to this base directory.",
		"",
		"<skill_files>",
		...Object.keys(skill.files).map((file) => `<file>${base}/${file}</file>`),
		"</skill_files>",
		"</skill_content>",
	].join("\n");
};

const instructions = (fixture: Fixture, catalog: CatalogSkill[]): string =>
	[
		"You are a coding agent working in the user's repository. Use the tools to inspect and change files and to run shell commands, then reply to the user.",
		"",
		`- The repository is checked out at ${fixture.root}; relative paths are relative to it.`,
		"- Prefer the read, glob, grep, write and edit tools over shell commands for files.",
		"- You run non-interactively: do not ask the user questions. Make reasonable assumptions, state them in your reply, and finish the task.",
		"- Keep the final reply short: what you did or found, and anything the user must do next.",
		"",
		"Skills provide specialized instructions and workflows for specific tasks.",
		"Use the skill tool to load a skill when a task matches its description.",
		"<available_skills>",
		...catalog.map((skill) =>
			[
				"  <skill>",
				`    <name>${skill.name}</name>`,
				`    <description>${escapeXml(skill.description.replaceAll(/\s+/gu, " "))}</description>`,
				"  </skill>",
			].join("\n"),
		),
		"</available_skills>",
		"",
		"<env>",
		`Working directory: ${fixture.root}`,
		"Is directory a git repo: yes",
		"Platform: linux",
		"</env>",
	].join("\n");

const describeError = (error: unknown) =>
	`Error: ${error instanceof Error ? error.message : String(error)}`;

const READ_LIMIT = 2000;

const createTools = (
	workspace: FakeWorkspace,
	fixture: Fixture,
	catalog: CatalogSkill[],
	calls: ToolCallRecord[],
	loadedSkills: string[],
): ToolSet => {
	const run =
		<Input extends Record<string, unknown>>(
			name: string,
			handler: (input: Input) => string,
		) =>
		(input: Input): string => {
			calls.push({ input, name });
			try {
				return handler(input);
			} catch (error) {
				return describeError(error);
			}
		};
	return {
		bash: tool({
			description:
				"Runs a shell command from the repository root and returns its combined output.",
			execute: run<{ command: string; description?: string }>(
				"bash",
				({ command }) => {
					const result = workspace.run(command);
					return result.exitCode === 0
						? result.output || "(no output)"
						: `Exit code ${result.exitCode}\n${result.output}`;
				},
			),
			inputSchema: z.object({
				command: z.string().describe("The command to run"),
				description: z
					.string()
					.optional()
					.describe("What the command does, in a few words"),
			}),
		}),
		edit: tool({
			description:
				"Replaces exact text in a file. oldString must occur exactly once unless replaceAll is true.",
			execute: run<{
				newString: string;
				oldString: string;
				path: string;
				replaceAll?: boolean;
			}>("edit", (input) =>
				workspace.edit(
					input.path,
					input.oldString,
					input.newString,
					input.replaceAll,
				),
			),
			inputSchema: z.object({
				newString: z.string(),
				oldString: z.string(),
				path: z.string(),
				replaceAll: z.boolean().optional(),
			}),
		}),
		glob: tool({
			description: 'Lists files matching a glob pattern such as "**/*.ts".',
			execute: run<{ path?: string; pattern: string }>(
				"glob",
				({ path: base, pattern }) => {
					const matches = workspace.glob(pattern, base);
					return matches.length > 0 ? matches.join("\n") : "No files found";
				},
			),
			inputSchema: z.object({
				path: z
					.string()
					.optional()
					.describe("Folder to search; defaults to the repository root"),
				pattern: z.string(),
			}),
		}),
		grep: tool({
			description:
				"Searches file contents with a regular expression and returns matching lines as path:line: text.",
			execute: run<{ include?: string; path?: string; pattern: string }>(
				"grep",
				({ include, path: base, pattern }) => {
					const matches = workspace.grep(pattern, base, include);
					return matches.length > 0
						? matches.slice(0, 100).join("\n")
						: "No matches found";
				},
			),
			inputSchema: z.object({
				include: z
					.string()
					.optional()
					.describe('Glob for the files to search, such as "*.ts"'),
				path: z.string().optional(),
				pattern: z.string(),
			}),
		}),
		read: tool({
			description:
				"Reads a file (or lists a folder). Use offset and limit, in lines, for large files.",
			execute: run<{ limit?: number; offset?: number; path: string }>(
				"read",
				({ limit, offset, path: file }) => {
					const content = workspace.read(file);
					if (content === undefined) {
						const relative = workspace.resolve(file);
						if (workspace.isDirectory(relative)) {
							return workspace.list(file, true).join("\n");
						}
						return `Error: file not found: ${file}`;
					}
					const start = Math.max((offset ?? 1) - 1, 0);
					return content
						.split("\n")
						.slice(start, start + (limit ?? READ_LIMIT))
						.join("\n");
				},
			),
			inputSchema: z.object({
				limit: z.number().int().positive().optional(),
				offset: z
					.number()
					.int()
					.positive()
					.optional()
					.describe("First line to read, 1-based"),
				path: z.string(),
			}),
		}),
		skill: tool({
			description:
				"Loads a skill's instructions by name, from the available skills.",
			execute: run<{ name: string }>("skill", ({ name }) => {
				const skill = catalog.find((candidate) => candidate.name === name);
				if (!skill) {
					return `Error: unknown skill "${name}". Available: ${catalog.map((candidate) => candidate.name).join(", ")}`;
				}
				if (skill.fromRepo) {
					workspace.mount(skillMount(fixture, skill));
				}
				loadedSkills.push(name);
				return skillContent(skill, fixture);
			}),
			inputSchema: z.object({
				name: z.string().describe("The name of the skill"),
			}),
		}),
		webfetch: tool({
			description:
				"Fetches a URL with HTTP GET and returns the response body as text.",
			execute: run<{ url: string }>("webfetch", ({ url }) => {
				const response = workspace.fetch(url);
				return response.status < 400
					? response.body
					: `HTTP ${response.status}\n${response.body}`;
			}),
			inputSchema: z.object({ url: z.string() }),
		}),
		write: tool({
			description:
				"Writes a file, replacing it if it exists. Missing folders are created.",
			execute: run<{ content: string; path: string }>(
				"write",
				({ content, path: file }) => workspace.write(file, content),
			),
			inputSchema: z.object({ content: z.string(), path: z.string() }),
		}),
	};
};

/**
 * promptfoo provider for a coding agent with skills: the model gets the skill
 * catalog and the usual coding tools, and works on an in-memory checkout from
 * src/fixtures.ts over several steps. Tests grade the skills it loads, the
 * calls it makes and the files it leaves behind.
 */
export default class SkillAgentProvider {
	private readonly config: AgentProviderConfig;
	private readonly providerId: string;

	constructor(options: {
		config: AgentProviderConfig;
		id?: string;
		label?: string;
	}) {
		this.config = options.config;
		this.providerId = options.label ?? options.id ?? "skill-agent";
	}

	callApi = async (
		prompt: string,
		context: CallContext,
		options?: CallOptions,
	): Promise<ProviderResponse> => {
		const { apiKeyEnv, baseUrl, model } = this.config;
		if (!baseUrl) {
			return { error: "Provider config baseUrl is empty" };
		}
		const apiKey = process.env[apiKeyEnv];
		if (!apiKey) {
			return { error: `Missing environment variable ${apiKeyEnv}` };
		}

		const variables = context.vars as AgentVariables;
		const fixtureName = variables.fixture ?? "acme";
		const fixture = (fixtures as Partial<Record<string, Fixture>>)[fixtureName];
		if (!fixture) {
			return { error: `Unknown fixture ${fixtureName}` };
		}
		const catalog = await getCatalog();
		const invoked = variables.skill
			? catalog.find((skill) => skill.name === variables.skill)
			: undefined;
		if (variables.skill && !invoked) {
			return { error: `Unknown skill ${variables.skill}` };
		}

		const workspace = createWorkspace(fixture, catalog, invoked?.name);
		const calls: ToolCallRecord[] = [];
		const loadedSkills: string[] = invoked ? [invoked.name] : [];
		const metadata = () => ({
			activity: workspace.activity,
			changes: workspace.changes(),
			commands: workspace.commands,
			fetches: workspace.fetches,
			files: workspace.snapshot(),
			paths: workspace.allPaths(),
			reads: workspace.reads,
			skills: loadedSkills,
			toolCalls: calls,
			writes: workspace.writes,
		});

		const provider = createOpenAICompatible({
			apiKey,
			// eslint-disable-next-line @typescript-eslint/naming-convention -- the provider's option name
			baseURL: baseUrl,
			name: this.providerId,
		});
		const maxSteps = Number(variables.maxSteps ?? this.config.maxSteps ?? 30);
		try {
			const result = await generateText({
				abortSignal: options?.abortSignal,
				instructions: instructions(fixture, catalog),
				maxOutputTokens: this.config.maxOutputTokens,
				messages: [
					{
						content: invoked
							? `${skillContent(invoked, fixture)}\n\n${prompt}`
							: prompt,
						role: "user",
					},
				],
				model: provider.chatModel(model),
				stopWhen: stepCountIs(maxSteps),
				tools: createTools(workspace, fixture, catalog, calls, loadedSkills),
			});
			const usage = result.totalUsage;
			if (!result.text && calls.length === 0) {
				return {
					error: `No output (finishReason: ${result.finishReason})`,
					metadata: metadata(),
				};
			}
			return {
				metadata: metadata(),
				output: result.text,
				tokenUsage: {
					completion: usage.outputTokens,
					numRequests: result.steps.length,
					prompt: usage.inputTokens,
					total: usage.totalTokens,
				},
			};
		} catch (error) {
			return {
				error: error instanceof Error ? error.message : String(error),
				metadata: metadata(),
			};
		}
	};

	id = (): string => this.providerId;
}
