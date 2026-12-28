import type { AssertionValueFunctionContext, GradingResult } from "promptfoo";

import path from "node:path";
import { parse } from "yaml";

import type { ToolCallRecord } from "./agent-provider";
import type { FileActivity, FileChange } from "./fake-workspace";

import { checkMountPoints } from "./moon-docker-dev";

/** Shape of the agent provider's `metadata`. */
interface AgentMetadata {
	/** File reads and writes in order. */
	activity: FileActivity[];
	changes: FileChange[];
	commands: string[];
	fetches: string[];
	/** Final content of the checkout's files. */
	files: Partial<Record<string, string>>;
	/** Every file and folder, folders with a trailing `/`. */
	paths: string[];
	/** Files read, in order, through the read tool or shell commands. */
	reads: string[];
	/** Skills loaded, in order. */
	skills: string[];
	toolCalls: ToolCallRecord[];
	writes: string[];
}

interface MetadataContext {
	config?: Record<string, unknown>;
	metadata?: Record<string, unknown>;
}

const metadataOf = (context: MetadataContext): AgentMetadata => ({
	activity: [],
	changes: [],
	commands: [],
	fetches: [],
	files: {},
	paths: [],
	reads: [],
	skills: [],
	toolCalls: [],
	writes: [],
	...(context.metadata as Partial<AgentMetadata> | undefined),
});

const result = (pass: boolean, reason: string): GradingResult => ({
	pass,
	reason,
	score: pass ? 1 : 0,
});

const requireConfig = <T>(context: MetadataContext): T => {
	if (!context.config) {
		throw new Error("This assertion requires a `config` block");
	}
	return context.config as T;
};

const list = (values: string[], empty = "(none)") =>
	values.length > 0 ? values.join(", ") : empty;

const regex = (pattern: string, flags = "u") => new RegExp(pattern, flags);

// Skills

/** Passes when the model loaded `config.skill`, at any point. */
export const loadsSkill = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { skill } = requireConfig<{ skill: string }>(context);
	const { skills } = metadataOf(context);
	return skills.includes(skill)
		? result(true, `Loaded ${skill} (skills loaded: ${list(skills)})`)
		: result(
				false,
				`Expected ${skill} to be loaded; skills loaded: ${list(skills)}`,
			);
};

/** Fails when the model loaded any skill in `config.skills`. */
export const neverLoads = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { skills: forbidden } = requireConfig<{ skills: string[] }>(context);
	const { skills } = metadataOf(context);
	const loaded = skills.filter((skill) => forbidden.includes(skill));
	return loaded.length === 0
		? result(
				true,
				`None of [${forbidden.join(", ")}] loaded (skills loaded: ${list(skills)})`,
			)
		: result(
				false,
				`Should not load ${list(loaded)}; skills loaded: ${list(skills)}`,
			);
};

// Calls and commands

/** Passes when files matching `config.paths` (regular expressions) were read in this order, with any reads in between. */
export const readsInOrder = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { paths } = requireConfig<{ paths: string[] }>(context);
	const { reads } = metadataOf(context);
	let next = 0;
	for (const read of reads) {
		if (next < paths.length && regex(paths[next] ?? "").test(read)) {
			next++;
		}
	}
	return next === paths.length
		? result(true, `Read in order: ${paths.join(" -> ")}`)
		: result(
				false,
				`Expected reads ${paths.join(" -> ")}; missing /${paths[next] ?? ""}/ in ${list(reads)}`,
			);
};

/** Passes when every file matching `config.paths` was read before the agent wrote its first file. */
export const readsBeforeWriting = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { paths } = requireConfig<{ paths: string[] }>(context);
	const { activity } = metadataOf(context);
	const firstWrite = activity.findIndex((event) => event.kind === "write");
	if (firstWrite === -1) {
		return result(false, "The agent wrote no files");
	}
	const readsBefore = activity.slice(0, firstWrite).map((event) => event.path);
	const missing = paths.filter(
		(pattern) => !readsBefore.some((read) => regex(pattern).test(read)),
	);
	const firstWritten = activity[firstWrite]?.path ?? "";
	return missing.length === 0
		? result(true, `Read ${paths.join(", ")} before writing ${firstWritten}`)
		: result(
				false,
				`Not read before writing ${firstWritten}: ${list(missing)}; read before: ${list(readsBefore)}`,
			);
};

/** Passes when a shell command matched `config.pattern`. */
export const runsCommand = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { pattern } = requireConfig<{ pattern: string }>(context);
	const { commands } = metadataOf(context);
	const match = commands.find((command) => regex(pattern).test(command));
	return match
		? result(true, `Ran ${match}`)
		: result(
				false,
				`Expected a command matching /${pattern}/; ran: ${list(commands)}`,
			);
};

/** Fails when a shell command matched any of `config.patterns`. */
export const neverRuns = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { patterns } = requireConfig<{ patterns: string[] }>(context);
	const { commands } = metadataOf(context);
	const forbidden = commands.filter((command) =>
		patterns.some((pattern) => regex(pattern).test(command)),
	);
	return forbidden.length === 0
		? result(true, `No command matched [${patterns.join(", ")}]`)
		: result(false, `Forbidden commands: ${list(forbidden)}`);
};

/** Passes when the agent fetched a URL matching `config.pattern` (webfetch, curl or wget). */
export const fetchesUrl = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { pattern } = requireConfig<{ pattern: string }>(context);
	const { fetches } = metadataOf(context);
	const match = fetches.find((url) => regex(pattern).test(url));
	return match
		? result(true, `Fetched ${match}`)
		: result(
				false,
				`Expected a fetch matching /${pattern}/; fetched: ${list(fetches)}`,
			);
};

// Files

/** Passes when every path in `config.paths` exists at the end. */
export const filesExist = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { paths } = requireConfig<{ paths: string[] }>(context);
	const { files } = metadataOf(context);
	const missing = paths.filter((file) => files[file] === undefined);
	return missing.length === 0
		? result(true, `All exist: ${paths.join(", ")}`)
		: result(false, `Missing files: ${list(missing)}`);
};

interface FileMatchesConfig {
	/** Regular expressions the content must not match. */
	absent?: string[];
	flags?: string;
	path: string;
	/** Regular expressions the content must match. */
	patterns?: string[];
}

/** Checks the final content of `config.path` against regular expressions. */
export const fileMatches = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const config = requireConfig<FileMatchesConfig>(context);
	const content = metadataOf(context).files[config.path];
	if (content === undefined) {
		return result(false, `${config.path} does not exist`);
	}
	const flags = config.flags ?? "mu";
	const problems = [
		...(config.patterns ?? [])
			.filter((pattern) => !regex(pattern, flags).test(content))
			.map((pattern) => `does not match /${pattern}/`),
		...(config.absent ?? [])
			.filter((pattern) => regex(pattern, flags).test(content))
			.map((pattern) => `matches /${pattern}/`),
	];
	return problems.length === 0
		? result(true, `${config.path} matches`)
		: result(false, `${config.path}: ${problems.join("; ")}`);
};

interface ChangesConfig {
	change?: FileChange["change"];
	max?: number;
	min?: number;
	/** Regular expression for the changed paths to count. */
	pattern: string;
}

/** Counts changed files whose path matches `config.pattern` (and change type) against `config.min` / `config.max`. */
export const changes = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const config = requireConfig<ChangesConfig>(context);
	const all = metadataOf(context).changes;
	const matching = all.filter(
		(change) =>
			regex(config.pattern).test(change.path) &&
			(!config.change || change.change === config.change),
	);
	const count = matching.length;
	const described = list(
		matching.map((change) => `${change.change} ${change.path}`),
	);
	const kind = config.change ?? "changed";
	if (config.min !== undefined && count < config.min) {
		return result(
			false,
			`Expected at least ${config.min} ${kind} files matching /${config.pattern}/; got ${described}. All changes: ${list(all.map((change) => `${change.change} ${change.path}`))}`,
		);
	}
	if (config.max !== undefined && count > config.max) {
		return result(
			false,
			`Expected at most ${config.max} ${kind} files matching /${config.pattern}/; got ${described}`,
		);
	}
	return result(
		true,
		`${count} ${kind} files matching /${config.pattern}/: ${described}`,
	);
};

/** Counts final files whose path matches `config.pattern` against `config.min` / `config.max`. */
export const pathCount = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const config = requireConfig<{ max?: number; min?: number; pattern: string }>(
		context,
	);
	const matching = Object.keys(metadataOf(context).files).filter((file) =>
		regex(config.pattern).test(file),
	);
	const count = matching.length;
	const pass =
		(config.min === undefined || count >= config.min) &&
		(config.max === undefined || count <= config.max);
	return result(
		pass,
		`${count} files match /${config.pattern}/ (min ${config.min ?? 0}, max ${config.max ?? "any"}): ${list(matching)}`,
	);
};

/** Fails when a changed file's path matches none of `config.patterns`. */
export const onlyChanges = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { patterns } = requireConfig<{ patterns: string[] }>(context);
	const unexpected = metadataOf(context).changes.filter(
		(change) => !patterns.some((pattern) => regex(pattern).test(change.path)),
	);
	return unexpected.length === 0
		? result(true, `Only changed files matching [${patterns.join(", ")}]`)
		: result(
				false,
				`Unexpected changes: ${list(unexpected.map((change) => `${change.change} ${change.path}`))}`,
			);
};

/** Fails when an added or modified file still contains a template placeholder such as `__APP__`. */
export const noPlaceholders = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const pattern =
		(context.config?.pattern as string | undefined) ?? "__[A-Z][A-Z0-9_]*__";
	const { changes: changed, files } = metadataOf(context);
	const leftovers = changed
		.filter((change) => change.change !== "deleted")
		.flatMap((change) =>
			[...(files[change.path] ?? "").matchAll(regex(pattern, "gu"))].map(
				(match) => `${change.path}: ${match[0]}`,
			),
		);
	return leftovers.length === 0
		? result(true, "No placeholders left")
		: result(false, `Placeholders left: ${list(leftovers)}`);
};

const valueAt = (value: unknown, key: string): unknown => {
	let current = value;
	for (const part of key.split(".").filter((segment) => segment.length > 0)) {
		current =
			current && typeof current === "object"
				? (current as Record<string, unknown>)[part]
				: undefined;
	}
	return current;
};

interface ValueConfig {
	equals?: unknown;
	/** Array value that must contain this element. */
	includes?: unknown;
	/** Dotted path into the parsed file; empty for the whole document. */
	key: string;
	path: string;
	/** Regular expression the (string) value must match. */
	pattern?: string;
}

/** Parses `config.path` (JSON or YAML) and checks the value at `config.key`. */
export const fileValue = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const config = requireConfig<ValueConfig>(context);
	const content = metadataOf(context).files[config.path];
	if (content === undefined) {
		return result(false, `${config.path} does not exist`);
	}
	let document: unknown;
	try {
		document =
			path.extname(config.path) === ".json"
				? JSON.parse(content)
				: parse(content);
	} catch (error) {
		return result(
			false,
			`${config.path} does not parse: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	const actual = valueAt(document, config.key);
	const shown = JSON.stringify(actual);
	const label = `${config.path} ${config.key}`;
	if (config.equals !== undefined && JSON.stringify(config.equals) !== shown) {
		return result(
			false,
			`${label}: expected ${JSON.stringify(config.equals)}, got ${shown}`,
		);
	}
	if (
		config.pattern !== undefined &&
		(typeof actual !== "string" || !regex(config.pattern).test(actual))
	) {
		return result(
			false,
			`${label}: ${shown} does not match /${config.pattern}/`,
		);
	}
	if (
		config.includes !== undefined &&
		!(
			Array.isArray(actual) &&
			actual.some(
				(item) => JSON.stringify(item) === JSON.stringify(config.includes),
			)
		)
	) {
		return result(
			false,
			`${label}: ${shown} does not include ${JSON.stringify(config.includes)}`,
		);
	}
	return result(true, `${label} is ${shown}`);
};

// moon-docker-dev

interface MountPointsConfig {
	compose: string;
	composeUp: string;
	dockerfile: string;
	/** Checkout paths that must be volume mount points. */
	required?: string[];
}

/** Every compose volume mount point inside the checkout must be created by the Dockerfile and by compose-up first. */
export const mountPointsConsistent = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const config = requireConfig<MountPointsConfig>(context);
	const { files } = metadataOf(context);
	const missingFiles = [
		config.compose,
		config.composeUp,
		config.dockerfile,
	].filter((file) => files[file] === undefined);
	if (missingFiles.length > 0) {
		return result(false, `Missing files: ${list(missingFiles)}`);
	}
	const report = checkMountPoints({
		compose: files[config.compose] ?? "",
		composeUp: files[config.composeUp] ?? "",
		dockerfile: files[config.dockerfile] ?? "",
	});
	const missingRequired = (config.required ?? []).filter(
		(point) => !report.composePoints.includes(point),
	);
	const problems = [
		missingRequired.length > 0
			? `not volume mount points: ${list(missingRequired)}`
			: "",
		report.missingInDockerfile.length > 0
			? `not created in the Dockerfile: ${list(report.missingInDockerfile)}`
			: "",
		report.missingInScript.length > 0
			? `not created by compose-up: ${list(report.missingInScript)}`
			: "",
	].filter((problem) => problem.length > 0);
	return problems.length === 0
		? result(true, `Mount points consistent: ${list(report.composePoints)}`)
		: result(
				false,
				`Mount points (${list(report.composePoints)}): ${problems.join("; ")}`,
			);
};

// repo-docs

/** Every doc under docs/ is listed in the index, and every docs/ path the index names exists. */
export const indexListsDocs = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const indexPath =
		(context.config?.index as string | undefined) ??
		"skills/repo-docs/state/index.md";
	const { files } = metadataOf(context);
	const index = files[indexPath];
	if (index === undefined) {
		return result(false, `${indexPath} does not exist`);
	}
	const docs = Object.keys(files).filter((file) =>
		/^docs\/.+\.md$/u.test(file),
	);
	const unlisted = docs.filter((document) => !index.includes(document));
	const listed = [...index.matchAll(/docs\/[\w./-]+\.md/gu)].map(
		(match) => match[0],
	);
	const dangling = [...new Set(listed)].filter(
		(document) => files[document] === undefined,
	);
	const problems = [
		unlisted.length > 0 ? `not in the index: ${list(unlisted)}` : "",
		dangling.length > 0 ? `in the index but missing: ${list(dangling)}` : "",
	].filter((problem) => problem.length > 0);
	return problems.length === 0
		? result(true, `Index lists all ${docs.length} docs`)
		: result(false, problems.join("; "));
};

/** Every added or modified file matching `config.pattern` starts with a `# Title` heading. */
export const startsWithTitle = (
	_output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const { pattern } = requireConfig<{ pattern: string }>(context);
	const { changes: changed, files } = metadataOf(context);
	const written = changed.filter(
		(change) => change.change !== "deleted" && regex(pattern).test(change.path),
	);
	if (written.length === 0) {
		return result(false, `No files matching /${pattern}/ were written`);
	}
	const untitled = written
		.filter((change) => !/^# \S/u.test(files[change.path] ?? ""))
		.map((change) => change.path);
	return untitled.length === 0
		? result(true, `Titled: ${list(written.map((change) => change.path))}`)
		: result(false, `No leading # Title: ${list(untitled)}`);
};

// vietqr-quick-link

const QUICK_LINK =
	/https:\/\/img\.vietqr\.io\/image\/([A-Za-z0-9]+)-([A-Za-z0-9]+)-([A-Za-z0-9_]+)\.([A-Za-z]+)(\?[^\s"'<>)\]`]*)?/gu;
const TEMPLATES = ["compact", "compact2", "loax2", "print", "qr_only"];

interface QuickLinkConfig {
	account: string;
	/** Decoded `accountName`, compared case-insensitively. */
	accountName?: string;
	/** Decoded `addInfo`, compared case-insensitively with whitespace collapsed. */
	addInfo?: string;
	amount?: number;
	/** Accepted `<BANK_ID>` values (BIN, short name or NAPAS code), case-insensitive. */
	bankIds: string[];
	format?: "jpg" | "png";
	/** File holding the link instead of the reply. */
	path?: string;
	templates?: string[];
}

const normalize = (value: string) =>
	value.trim().replaceAll(/\s+/gu, " ").toLowerCase();

const checkQuickLinkSyntax = (link: string): string[] => {
	const match = new RegExp(QUICK_LINK.source, "u").exec(link);
	if (!match) {
		return ["not a Quick Link"];
	}
	const [, bankId = "", account = "", template = "", format = "", query = ""] =
		match;
	const parameters = new URLSearchParams(query.replace(/^\?/u, ""));
	const problems: string[] = [];
	if (!/^[A-Za-z0-9]+$/u.test(bankId)) {
		problems.push(`bank "${bankId}" is not alphanumeric`);
	}
	if (!/^[A-Za-z0-9]{1,19}$/u.test(account)) {
		problems.push(`account "${account}" is not 1-19 alphanumeric characters`);
	}
	if (!TEMPLATES.includes(template)) {
		problems.push(`template ${template} is not one of ${TEMPLATES.join("/")}`);
	}
	if (format !== "png" && format !== "jpg") {
		problems.push(`format .${format}`);
	}
	const amount = parameters.get("amount");
	if (amount !== null && !/^[1-9]\d{0,12}$/u.test(amount)) {
		problems.push(
			`amount ${amount} is not a positive integer of at most 13 digits`,
		);
	}
	const addInfo = parameters.get("addInfo");
	if (addInfo !== null) {
		if (addInfo.length > 50) {
			problems.push(`addInfo is ${addInfo.length} characters (max 50)`);
		}
		if (!/^[A-Za-z0-9 ]*$/u.test(addInfo)) {
			problems.push(
				`addInfo "${addInfo}" has special characters or diacritics`,
			);
		}
	}
	return problems;
};

const checkQuickLink = (link: string, config: QuickLinkConfig): string[] => {
	const match = new RegExp(QUICK_LINK.source, "u").exec(link);
	if (!match) {
		return ["not a Quick Link"];
	}
	const [, bankId = "", account = "", template = "", format = "", query = ""] =
		match;
	const parameters = new URLSearchParams(query.replace(/^\?/u, ""));
	const problems = checkQuickLinkSyntax(link);
	if (!config.bankIds.some((id) => id.toLowerCase() === bankId.toLowerCase())) {
		problems.push(`bank ${bankId} is not one of ${config.bankIds.join("/")}`);
	}
	if (account !== config.account) {
		problems.push(`account ${account}, expected ${config.account}`);
	}
	if (config.templates && !config.templates.includes(template)) {
		problems.push(
			`template ${template} is not one of ${config.templates.join("/")}`,
		);
	}
	if (config.format && format !== config.format) {
		problems.push(`format .${format}, expected .${config.format}`);
	}
	const amount = parameters.get("amount");
	if (config.amount !== undefined && amount !== String(config.amount)) {
		problems.push(`amount ${amount ?? "(missing)"}, expected ${config.amount}`);
	}
	const addInfo = parameters.get("addInfo");
	if (
		config.addInfo !== undefined &&
		normalize(addInfo ?? "") !== normalize(config.addInfo)
	) {
		problems.push(`addInfo "${addInfo ?? ""}", expected "${config.addInfo}"`);
	}
	const accountName = parameters.get("accountName");
	if (
		config.accountName !== undefined &&
		normalize(accountName ?? "") !== normalize(config.accountName)
	) {
		problems.push(
			`accountName "${accountName ?? ""}", expected "${config.accountName}"`,
		);
	}
	return problems;
};

/**
 * Every concrete VietQR Quick Link in the reply (or `config.path`) must follow
 * valid VietQR syntax/limits, and at least one link must carry all expected
 * values in `config`.
 */
export const quickLink = (
	output: string,
	context: AssertionValueFunctionContext,
): GradingResult => {
	const config = requireConfig<QuickLinkConfig>(context);
	const text = config.path
		? (metadataOf(context).files[config.path] ?? "")
		: output;
	const links = [
		...new Set([...text.matchAll(QUICK_LINK)].map((match) => match[0])),
	];
	if (links.length === 0) {
		return result(
			false,
			`No Quick Link found in ${config.path ?? "the reply"}`,
		);
	}
	const syntaxFailures = links.flatMap((link) => {
		const problems = checkQuickLinkSyntax(link);
		return problems.length > 0 ? [`${link}: ${problems.join("; ")}`] : [];
	});
	if (syntaxFailures.length > 0) {
		return result(false, syntaxFailures.join("\n"));
	}
	const evaluations = links.map((link) => ({
		link,
		problems: checkQuickLink(link, config),
	}));
	const matched = evaluations.find((entry) => entry.problems.length === 0);
	if (matched) {
		return result(true, `Quick Link ok: ${matched.link}`);
	}
	return result(
		false,
		evaluations
			.map((entry) => `${entry.link}: ${entry.problems.join("; ")}`)
			.join("\n"),
	);
};

// Transforms for llm-rubric

/** Transform: the reply followed by every added or modified file, for rubrics that grade the agent's work. */
export const replyAndChanges = (
	output: unknown,
	context: MetadataContext,
): string => {
	const { changes: changed, files } = metadataOf(context);
	const sections = changed
		.filter((change) => change.change !== "deleted")
		.map(
			(change) =>
				`--- ${change.change}: ${change.path} ---\n${files[change.path] ?? ""}`,
		);
	const deleted = changed
		.filter((change) => change.change === "deleted")
		.map((change) => `--- deleted: ${change.path} ---`);
	return [
		`Agent reply:\n${typeof output === "string" ? output : JSON.stringify(output)}`,
		...sections,
		...deleted,
	].join("\n\n");
};
