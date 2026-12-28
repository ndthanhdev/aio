import path from "node:path";

/** A shell command answered verbatim; checked against the whole command line before the built-in commands. */
export interface CommandFixture {
	exitCode?: number;
	output: string;
	/** Regular expression matched against the whole command line. */
	pattern: string;
}

export interface FileActivity {
	kind: "read" | "write";
	path: string;
}

export interface FileChange {
	change: "added" | "deleted" | "modified";
	path: string;
}

/** An HTTP GET response, for the webfetch tool and curl/wget. */
export interface HttpFixture {
	body: string;
	contentType?: string;
	/** Regular expression matched against the URL. */
	pattern: string;
	status?: number;
}

/** Files mounted into the workspace at `location`, for example a skill folder. */
export interface Mount {
	/** Other paths that lead to the same folder, like `.agents/skills/<name>` symlinks. */
	aliases: string[];
	files: Record<string, string>;
	location: string;
}

export interface ShellResult {
	exitCode: number;
	output: string;
}

export interface WorkspaceFixture {
	commands?: CommandFixture[];
	/** Folders that exist without files in them. */
	directories?: string[];
	files: Record<string, string>;
	http?: HttpFixture[];
	/** Absolute path of the checkout, as the agent sees it. */
	root: string;
}

interface Redirect {
	append: boolean;
	target: string;
}

const HOME = "/home/dev";
const SANDBOX_HINT = "is not available in this evaluation sandbox";

/** Splits a command line into words, honouring quotes and backslash escapes. */
export const shellWords = (input: string): string[] => {
	const words: string[] = [];
	let current = "";
	let started = false;
	let quote: string | undefined;
	for (let index = 0; index < input.length; index++) {
		const char = input.charAt(index);
		if (quote) {
			if (char === quote) {
				quote = undefined;
			} else if (
				char === "\\" &&
				quote === '"' &&
				/["$\\`]/u.test(input.charAt(index + 1))
			) {
				index++;
				current += input.charAt(index);
			} else {
				current += char;
			}
			continue;
		}
		if (char === "'" || char === '"') {
			quote = char;
			started = true;
		} else if (char === "\\") {
			index++;
			current += input.charAt(index);
			started = true;
		} else if (/\s/u.test(char)) {
			if (started) {
				words.push(current);
			}
			current = "";
			started = false;
		} else {
			current += char;
			started = true;
		}
	}
	if (started) {
		words.push(current);
	}
	return words;
};

interface Chain {
	/** Operator joining this pipeline to the previous one. */
	operator: string;
	stages: string[];
}

/** Splits a command line into pipelines joined by `&&`, `||`, `;` or newlines, each split on `|`. */
export const splitCommandLine = (input: string): Chain[] => {
	const chains: Chain[] = [];
	let stages: string[] = [];
	let current = "";
	let operator = ";";
	let quote: string | undefined;
	const endChain = (next: string) => {
		stages.push(current.trim());
		if (stages.some((stage) => stage.length > 0)) {
			chains.push({
				operator,
				stages: stages.filter((stage) => stage.length > 0),
			});
		}
		stages = [];
		current = "";
		operator = next;
	};
	for (let index = 0; index < input.length; index++) {
		const char = input.charAt(index);
		const pair = input.slice(index, index + 2);
		if (quote) {
			current += char;
			if (char === quote) {
				quote = undefined;
			} else if (char === "\\" && quote === '"') {
				index++;
				current += input.charAt(index);
			}
		} else if (char === "'" || char === '"') {
			quote = char;
			current += char;
		} else if (char === "\\") {
			index++;
			current +=
				input.charAt(index) === "\n" ? " " : `\\${input.charAt(index)}`;
		} else if (pair === "&&" || pair === "||") {
			endChain(pair);
			index++;
		} else if (char === ";" || char === "\n") {
			endChain(";");
		} else if (char === "|") {
			stages.push(current.trim());
			current = "";
		} else {
			current += char;
		}
	}
	endChain(";");
	return chains;
};

const HEREDOC =
	/^(?:cat\s*(?:>(?<appendBefore>>?)\s*(?<targetBefore>\S+)\s*)?<<-?\s*["']?(?<tag>\w+)["']?(?:\s*>(?<appendAfter>>?)\s*(?<targetAfter>\S+))?|tee\s+(?<teeAppend>-a\s+)?(?<teeTarget>\S+)\s*<<-?\s*["']?(?<teeTag>\w+)["']?[^\n]*)\n(?<content>[\s\S]*?)\n(?<end>\w+)\s*$/u;

const globToRegExp = (pattern: string): RegExp =>
	new RegExp(
		`^${pattern
			.replaceAll(/[$()+.[\\\]^{}|]/gu, String.raw`\$&`)
			.replaceAll("*", ".*")
			.replaceAll("?", ".")}$`,
		"u",
	);

const unquoteSedScript = (
	script: string,
): { flags: string; pattern: string; replacement: string } | undefined => {
	if (!script.startsWith("s") || script.length < 4) {
		return undefined;
	}
	const delimiter = script.charAt(1);
	const parts: string[] = [];
	let current = "";
	for (let index = 2; index < script.length; index++) {
		const char = script.charAt(index);
		if (char === "\\" && script.charAt(index + 1) === delimiter) {
			current += delimiter;
			index++;
		} else if (char === delimiter) {
			parts.push(current);
			current = "";
		} else {
			current += char;
		}
	}
	parts.push(current);
	if (parts.length < 2) {
		return undefined;
	}
	const [pattern = "", replacement = "", flags = ""] = parts;
	return {
		flags,
		pattern,
		replacement: replacement
			.replaceAll("&", "$&")
			.replaceAll(/\\(\d)/gu, "$$$1"),
	};
};

/**
 * An in-memory checkout the agent works in. Tools read and write its files,
 * and shell commands are answered from the fixture or by small built-in
 * stand-ins for common commands; nothing touches the host.
 */
export class FakeWorkspace {
	/** File reads and writes in order. */
	readonly activity: FileActivity[] = [];
	readonly commands: string[] = [];
	readonly fetches: string[] = [];
	readonly reads: string[] = [];
	readonly root: string;
	readonly writes: string[] = [];
	private readonly aliases: [string, string][];
	private readonly directories: Set<string>;
	private readonly files: Map<string, string>;
	private readonly fixture: WorkspaceFixture;
	private readonly initial: Map<string, string>;
	private readonly mountLocations: string[];

	constructor(fixture: WorkspaceFixture, mounts: Mount[] = []) {
		this.fixture = fixture;
		this.root = fixture.root;
		this.files = new Map(Object.entries(fixture.files));
		this.directories = new Set(fixture.directories ?? []);
		this.aliases = [];
		this.mountLocations = [];
		this.initial = new Map(this.files);
		for (const mount of mounts) {
			this.mount(mount);
		}
	}

	/** Every file and folder in the workspace, folders with a trailing `/`. */
	allPaths(): string[] {
		const directories = new Set(this.directories);
		for (const file of this.files.keys()) {
			let parent = path.posix.dirname(file);
			while (parent !== ".") {
				directories.add(parent);
				parent = path.posix.dirname(parent);
			}
		}
		return [
			...[...directories].map((directory) => `${directory}/`),
			...this.files.keys(),
		].sort();
	}

	/** Files added, modified or deleted since the start. */
	changes(): FileChange[] {
		const changes: FileChange[] = [];
		for (const [file, content] of this.files) {
			const before = this.initial.get(file);
			if (before === undefined) {
				changes.push({ change: "added", path: file });
			} else if (before !== content) {
				changes.push({ change: "modified", path: file });
			}
		}
		for (const file of this.initial.keys()) {
			if (!this.files.has(file)) {
				changes.push({ change: "deleted", path: file });
			}
		}
		return changes.sort((left, right) => (left.path < right.path ? -1 : 1));
	}

	edit(
		file: string,
		oldString: string,
		newString: string,
		replaceAll = false,
	): string {
		const relative = this.resolve(file);
		const content = this.files.get(relative);
		if (content === undefined) {
			return `Error: file not found: ${file}`;
		}
		const occurrences = content.split(oldString).length - 1;
		if (oldString.length === 0 || occurrences === 0) {
			return `Error: oldString not found in ${file}`;
		}
		if (occurrences > 1 && !replaceAll) {
			return `Error: oldString occurs ${occurrences} times in ${file}; add context or set replaceAll`;
		}
		this.writeFile(
			relative,
			replaceAll
				? content.replaceAll(oldString, newString)
				: content.replace(oldString, () => newString),
		);
		return `Edited ${relative}`;
	}

	fetch(url: string): { body: string; status: number } {
		this.fetches.push(url);
		const match = this.fixture.http?.find((fixture) =>
			new RegExp(fixture.pattern, "u").test(url),
		);
		if (!match) {
			return { body: `Not Found: ${url}`, status: 404 };
		}
		return { body: match.body, status: match.status ?? 200 };
	}

	glob(pattern: string, base = ""): string[] {
		const baseRelative = this.resolve(base);
		const prefix = baseRelative ? `${baseRelative}/` : "";
		return [...this.files.keys()]
			.filter((file) => file.startsWith(prefix))
			.filter(
				(file) =>
					path.posix.matchesGlob(file.slice(prefix.length), pattern) ||
					path.posix.matchesGlob(file, pattern),
			)
			.sort();
	}

	grep(pattern: string, base = "", include?: string): string[] {
		let regex: RegExp;
		try {
			regex = new RegExp(pattern, "u");
		} catch {
			regex = new RegExp(
				pattern.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`),
				"u",
			);
		}
		const files = this.listFiles(base).filter(
			(file) =>
				!include ||
				path.posix.matchesGlob(path.posix.basename(file), include) ||
				path.posix.matchesGlob(file, include),
		);
		const matches: string[] = [];
		for (const file of files) {
			for (const [index, line] of (this.files.get(file) ?? "")
				.split("\n")
				.entries()) {
				if (regex.test(line)) {
					matches.push(`${file}:${index + 1}: ${line}`);
				}
			}
		}
		return matches;
	}

	isDirectory(relative: string): boolean {
		return (
			relative === "" ||
			this.directories.has(relative) ||
			[...this.files.keys()].some((file) => file.startsWith(`${relative}/`))
		);
	}

	list(directory: string, all = false): string[] {
		const relative = this.resolve(directory);
		const prefix = relative ? `${relative}/` : "";
		const entries = new Set<string>();
		for (const entry of this.allPaths()) {
			if (!entry.startsWith(prefix) || entry === prefix) {
				continue;
			}
			const rest = entry.slice(prefix.length);
			const [name = "", ...more] = rest.split("/");
			const isFolder = more.length > 0;
			if (all || !name.startsWith(".")) {
				entries.add(isFolder ? `${name}/` : name);
			}
		}
		return [...entries].sort();
	}

	/** Mounts a skill or folder into the workspace without marking its files as agent changes. */
	mount(mount: Mount): void {
		if (this.mountLocations.includes(mount.location)) {
			return;
		}
		this.mountLocations.push(mount.location);
		this.directories.add(mount.location);
		for (const alias of mount.aliases) {
			this.aliases.push([alias, mount.location]);
		}
		for (const [file, content] of Object.entries(mount.files)) {
			const target = path.posix.join(mount.location, file);
			this.files.set(target, content);
			this.initial.set(target, content);
		}
	}

	/** Content of `file`, recording the read; undefined when missing. */
	read(file: string): string | undefined {
		const relative = this.resolve(file);
		const content = this.files.get(relative);
		if (content !== undefined) {
			this.recordRead(relative);
		}
		return content;
	}

	/** Maps a path the agent used to a path relative to the root, following mount aliases. */
	resolve(input: string): string {
		let value = input.trim();
		if (value === "~" || value.startsWith("~/")) {
			value = `${HOME}${value.slice(1)}`;
		}
		if (path.posix.isAbsolute(value)) {
			if (value !== this.root && !value.startsWith(`${this.root}/`)) {
				throw new Error(`${input} is outside the workspace ${this.root}`);
			}
			value = value.slice(this.root.length + 1);
		}
		let relative = path.posix.normalize(value || ".").replace(/\/$/u, "");
		if (relative === "..") {
			throw new Error(`${input} is outside the workspace ${this.root}`);
		}
		if (relative.startsWith("../")) {
			throw new Error(`${input} is outside the workspace ${this.root}`);
		}
		if (relative === ".") {
			relative = "";
		}
		for (const [alias, target] of this.aliases) {
			if (relative === alias || relative.startsWith(`${alias}/`)) {
				return `${target}${relative.slice(alias.length)}`;
			}
		}
		return relative;
	}

	/** Runs a command line against the workspace. */
	run(command: string): ShellResult {
		this.commands.push(command);
		const fixture = this.fixture.commands?.find((candidate) =>
			new RegExp(candidate.pattern, "u").test(command),
		);
		if (fixture) {
			return { exitCode: fixture.exitCode ?? 0, output: fixture.output };
		}
		const heredoc = HEREDOC.exec(command.trim());
		if (heredoc?.groups) {
			return this.runHeredoc(heredoc.groups);
		}
		let last: ShellResult = { exitCode: 0, output: "" };
		const outputs: string[] = [];
		for (const chain of splitCommandLine(command)) {
			if (
				(chain.operator === "&&" && last.exitCode !== 0) ||
				(chain.operator === "||" && last.exitCode === 0)
			) {
				continue;
			}
			let input = "";
			for (const stage of chain.stages) {
				last = this.runStage(stage, input);
				input = last.output;
			}
			if (last.output) {
				outputs.push(last.output.replace(/\n$/u, ""));
			}
		}
		return { exitCode: last.exitCode, output: outputs.join("\n") };
	}

	/** Final content of the checkout's own files and any changed mounted file. */
	snapshot(): Record<string, string> {
		const changed = new Set(this.changes().map((change) => change.path));
		return Object.fromEntries(
			[...this.files].filter(
				([file]) =>
					changed.has(file) ||
					!this.mountLocations.some((location) =>
						file.startsWith(`${location}/`),
					),
			),
		);
	}

	write(file: string, content: string): string {
		const relative = this.resolve(file);
		this.writeFile(relative, content);
		return `Wrote ${relative}`;
	}

	private copy(
		sources: string[],
		destination: string,
		move: boolean,
	): ShellResult {
		const target = this.resolve(destination);
		const intoDirectory =
			sources.length > 1 ||
			destination.endsWith("/") ||
			this.isDirectory(target);
		for (const source of sources) {
			const from = this.resolve(source);
			const to = intoDirectory
				? path.posix.join(target, path.posix.basename(from))
				: target;
			if (this.files.has(from)) {
				this.recordRead(from);
				this.writeFile(to, this.files.get(from) ?? "");
				if (move) {
					this.remove(from);
				}
			} else if (this.isDirectory(from)) {
				for (const file of this.listFiles(from)) {
					this.recordRead(file);
					this.writeFile(
						path.posix.join(to, file.slice(from.length + 1)),
						this.files.get(file) ?? "",
					);
					if (move) {
						this.remove(file);
					}
				}
			} else {
				return {
					exitCode: 1,
					output: `cp: cannot stat '${source}': No such file or directory`,
				};
			}
		}
		return { exitCode: 0, output: "" };
	}

	private docker(words: string[]): ShellResult {
		const joined = words.join(" ");
		if (joined === "--version" || joined === "-v") {
			return { exitCode: 0, output: "Docker version 29.1.0, build 4a5c5d4" };
		}
		if (/^compose\s+(?:version|--version|-v)/u.test(joined)) {
			return { exitCode: 0, output: "Docker Compose version v2.40.3" };
		}
		if (joined.startsWith("version")) {
			return {
				exitCode: 0,
				output:
					"Client: Docker Engine - Community\n Version: 29.1.0\nServer: Docker Engine - Community\n Version: 29.1.0",
			};
		}
		if (joined.startsWith("ps")) {
			return {
				exitCode: 0,
				output:
					"CONTAINER ID   IMAGE   COMMAND   CREATED   STATUS   PORTS   NAMES",
			};
		}
		return {
			exitCode: 1,
			output: `docker ${words[0] ?? ""}: the Docker daemon ${SANDBOX_HINT}; list the commands the user should run instead.`,
		};
	}

	/** Expands `*` and `?` in arguments against workspace paths. */
	private expand(words: string[]): string[] {
		return words.flatMap((word) => {
			if (!/[*?]/u.test(word) || word.startsWith("-")) {
				return [word];
			}
			const pattern = this.resolve(word);
			const matches = this.allPaths()
				.map((entry) => entry.replace(/\/$/u, ""))
				.filter((entry) => path.posix.matchesGlob(entry, pattern));
			return matches.length > 0 ? matches : [word];
		});
	}

	private find(words: string[]): ShellResult {
		const starts: string[] = [];
		const included: RegExp[] = [];
		const excluded: RegExp[] = [];
		let name: RegExp | undefined;
		let type: string | undefined;
		let maxDepth = Number.POSITIVE_INFINITY;
		for (let index = 0; index < words.length; index++) {
			const word = words[index] ?? "";
			const next = words[index + 1] ?? "";
			switch (word) {
				case "-iname":
				case "-name": {
					name = globToRegExp(next);
					index++;

					break;
				}
				case "-maxdepth":
				case "-mindepth": {
					maxDepth = word === "-maxdepth" ? Number(next) : maxDepth;
					index++;

					break;
				}
				case "-path": {
					included.push(globToRegExp(next));
					index++;

					break;
				}
				case "-type": {
					type = next;
					index++;

					break;
				}
				default: {
					if (
						(word === "-not" || word === "!") &&
						(next === "-path" || next === "-name")
					) {
						excluded.push(globToRegExp(words[index + 2] ?? ""));
						index += 2;
					} else if (
						!word.startsWith("-") &&
						!/^[()\\]/u.test(word) &&
						starts.length === index
					) {
						starts.push(word);
					}
				}
			}
		}
		const results: string[] = [];
		for (const start of starts.length > 0 ? starts : ["."]) {
			const base = this.resolve(start);
			for (const entry of this.allPaths()) {
				const isFolder = entry.endsWith("/");
				const relative = entry.replace(/\/$/u, "");
				if (base && relative !== base && !relative.startsWith(`${base}/`)) {
					continue;
				}
				const rest = base
					? relative.slice(base.length).replace(/^\//u, "")
					: relative;
				const shown = rest ? `${start.replace(/\/$/u, "")}/${rest}` : start;
				const depth = rest ? rest.split("/").length : 0;
				if (
					depth <= maxDepth &&
					(!name || name.test(path.posix.basename(relative || start))) &&
					(!type || (type === "d") === isFolder) &&
					included.every((regex) => regex.test(shown)) &&
					!excluded.some((regex) => regex.test(shown))
				) {
					results.push(shown);
				}
			}
		}
		return { exitCode: 0, output: results.join("\n") };
	}

	private git(words: string[]): ShellResult {
		const [subcommand = "", ...rest] = words;
		const absolute = rest.includes("--path-format=absolute");
		switch (subcommand) {
			case "diff": {
				return {
					exitCode: 0,
					output: this.changes()
						.map((change) => `${change.change}: ${change.path}`)
						.join("\n"),
				};
			}
			case "log": {
				return {
					exitCode: 0,
					output:
						"3f2a9c1 feat: add handbook tab\n8d41e07 chore: initial commit",
				};
			}
			case "rev-parse": {
				if (rest.includes("--show-toplevel")) {
					return { exitCode: 0, output: this.root };
				}
				if (rest.includes("--git-dir") || rest.includes("--git-common-dir")) {
					return {
						exitCode: 0,
						output: absolute ? `${this.root}/.git` : ".git",
					};
				}
				if (rest.includes("--abbrev-ref")) {
					return { exitCode: 0, output: "main" };
				}
				return {
					exitCode: 0,
					output: "3f2a9c1d5b7e4f60a1c2b3d4e5f60718293a4b5c",
				};
			}
			case "status": {
				const lines = this.changes().map(
					(change) =>
						`${{ added: "??", deleted: " D", modified: " M" }[change.change]} ${change.path}`,
				);
				return {
					exitCode: 0,
					output: rest.some(
						(word) =>
							word.startsWith("-s") ||
							word === "--short" ||
							word === "--porcelain",
					)
						? lines.join("\n")
						: [
								"On branch main",
								lines.length > 0
									? lines.join("\n")
									: "nothing to commit, working tree clean",
							].join("\n"),
				};
			}
			case "worktree": {
				return { exitCode: 0, output: `${this.root}  3f2a9c1 [main]` };
			}
			default: {
				return { exitCode: 0, output: "" };
			}
		}
	}

	private grepCommand(
		words: string[],
		input: string,
		recursiveDefault: boolean,
	): ShellResult {
		const flags = new Set<string>();
		const operands: string[] = [];
		let pattern: string | undefined;
		for (let index = 0; index < words.length; index++) {
			const word = words[index] ?? "";
			if (word === "-e") {
				pattern = words[index + 1];
				index++;
			} else if (word.startsWith("--include")) {
				index += word.includes("=") ? 0 : 1;
			} else if (word.startsWith("-") && word.length > 1) {
				for (const flag of word.slice(1)) {
					flags.add(flag);
				}
			} else if (pattern === undefined) {
				pattern = word;
			} else {
				operands.push(word);
			}
		}
		if (pattern === undefined) {
			return { exitCode: 2, output: "grep: missing pattern" };
		}
		const caseInsensitive = flags.has("i");
		const fixed = flags.has("F");
		const source = fixed
			? pattern.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)
			: pattern.replaceAll(String.raw`\|`, "|");
		let regex: RegExp;
		try {
			regex = new RegExp(source, caseInsensitive ? "iu" : "u");
		} catch {
			regex = new RegExp(
				pattern.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`),
				caseInsensitive ? "iu" : "u",
			);
		}
		const invert = flags.has("v");
		const filterLines = (text: string) =>
			text.split("\n").filter((line) => regex.test(line) !== invert);
		if (
			operands.length === 0 &&
			!recursiveDefault &&
			!flags.has("r") &&
			!flags.has("R")
		) {
			const lines = filterLines(input);
			return {
				exitCode: lines.length > 0 ? 0 : 1,
				output: flags.has("c") ? String(lines.length) : lines.join("\n"),
			};
		}
		const files = (operands.length > 0 ? this.expand(operands) : ["."]).flatMap(
			(operand) => {
				const relative = this.resolve(operand);
				return this.files.has(relative) ? [relative] : this.listFiles(relative);
			},
		);
		const results: string[] = [];
		for (const file of files) {
			const lines = (this.files.get(file) ?? "").split("\n");
			const matching = lines.flatMap((line, index) =>
				regex.test(line) === invert ? [] : [{ index, line }],
			);
			if (matching.length === 0) {
				continue;
			}
			this.recordRead(file);
			if (flags.has("l")) {
				results.push(file);
				continue;
			}
			for (const { index, line } of matching) {
				const location = flags.has("n") ? `${file}:${index + 1}` : file;
				results.push(
					files.length > 1 ||
						flags.has("r") ||
						flags.has("R") ||
						recursiveDefault
						? `${location}:${line}`
						: line,
				);
			}
		}
		return { exitCode: results.length > 0 ? 0 : 1, output: results.join("\n") };
	}

	private listFiles(base: string): string[] {
		const relative = this.resolve(base);
		return [...this.files.keys()]
			.filter((file) => !relative || file.startsWith(`${relative}/`))
			.sort();
	}

	private node(words: string[]): ShellResult {
		const [first = ""] = words;
		if (first === "--version" || first === "-v") {
			return { exitCode: 0, output: "v24.11.0" };
		}
		if (/repo-docs\/scripts\/prepare\.mjs$/u.test(first)) {
			return this.prepareRepoDocs(first);
		}
		return { exitCode: 1, output: `node: running scripts ${SANDBOX_HINT}` };
	}

	private packageManager(program: string, words: string[]): ShellResult {
		const [subcommand = "", ...rest] = words;
		if (subcommand === "--version" || subcommand === "-v") {
			return { exitCode: 0, output: program === "yarn" ? "4.10.3" : "11.6.2" };
		}
		if (program !== "yarn") {
			return {
				exitCode: 1,
				output: `${program}: this repository uses Yarn (packageManager in package.json)`,
			};
		}
		if (subcommand === "install" || subcommand === "") {
			return {
				exitCode: 0,
				output: "➤ YN0000: · Yarn 4.10.3\n➤ YN0000: · Done in 2s 104ms",
			};
		}
		if (subcommand === "add") {
			return this.yarnAdd(rest);
		}
		return { exitCode: 1, output: `yarn ${subcommand} ${SANDBOX_HINT}` };
	}

	/** Stand-in for skills/repo-docs/scripts/prepare.mjs, resolving the repository root the way the script does. */
	private prepareRepoDocs(script: string): ShellResult {
		const scriptPath = this.resolve(script);
		if (!this.files.has(scriptPath)) {
			return {
				exitCode: 1,
				output: `Error: Cannot find module '${path.posix.join(this.root, scriptPath)}'`,
			};
		}
		const skillDirectory = path.posix.dirname(path.posix.dirname(scriptPath));
		const rootDirectory = path.posix.normalize(
			path.posix.join(skillDirectory, "../.."),
		);
		const docsDirectory = path.posix.join(
			rootDirectory === "." ? "" : rootDirectory,
			"docs",
		);
		const lines: string[] = [];
		for (const folder of [
			"concepts",
			"how-it-works",
			"how-tos",
			"conventions",
		]) {
			const directory = path.posix.join(docsDirectory, folder);
			if (this.isDirectory(directory)) {
				lines.push(`✓ ${folder}/ already exists`);
			} else {
				this.directories.add(directory);
				lines.push(`✚ created ${folder}/`);
			}
		}
		const index = path.posix.join(skillDirectory, "state/index.md");
		if (this.files.has(index)) {
			lines.push("✓ index.md already exists");
		} else {
			this.writeFile(index, "# Repo Docs Index\n");
			lines.push(`✚ wrote ${path.posix.join(this.root, index)}`);
		}
		lines.push("", "docs/ structure is ready.");
		return { exitCode: 0, output: lines.join("\n") };
	}

	private recordRead(relative: string): void {
		this.reads.push(relative);
		this.activity.push({ kind: "read", path: relative });
	}

	private redirect(redirect: Redirect, output: string): void {
		const relative = this.resolve(redirect.target);
		const before = redirect.append ? (this.files.get(relative) ?? "") : "";
		this.writeFile(
			relative,
			`${before}${output}${output && !output.endsWith("\n") ? "\n" : ""}`,
		);
	}

	private remove(relative: string): void {
		this.files.delete(relative);
		this.writes.push(relative);
		this.activity.push({ kind: "write", path: relative });
	}

	private runHeredoc(groups: Record<string, string | undefined>): ShellResult {
		const tag = groups.tag ?? groups.teeTag;
		if (groups.end !== tag) {
			return { exitCode: 2, output: "bash: here-document not terminated" };
		}
		const target =
			groups.targetBefore ?? groups.targetAfter ?? groups.teeTarget;
		const content = `${groups.content ?? ""}\n`;
		if (!target) {
			return { exitCode: 0, output: content };
		}
		const append = Boolean(
			groups.appendBefore ?? groups.appendAfter ?? groups.teeAppend,
		);
		this.redirect({ append, target }, content);
		return { exitCode: 0, output: groups.teeTarget ? content : "" };
	}

	private runStage(stage: string, input: string): ShellResult {
		const words = shellWords(stage);
		const redirects: Redirect[] = [];
		const kept: string[] = [];
		for (let index = 0; index < words.length; index++) {
			const word = words[index] ?? "";
			if (/^\d?>&\d$/u.test(word) || word.startsWith("2>")) {
				index += word === "2>" ? 1 : 0;
			} else if (word === ">" || word === ">>") {
				redirects.push({
					append: word === ">>",
					target: words[index + 1] ?? "",
				});
				index++;
			} else if (/^>>?\S/u.test(word)) {
				redirects.push({
					append: word.startsWith(">>"),
					target: word.replace(/^>>?/u, ""),
				});
			} else {
				kept.push(word);
			}
		}
		while (kept[0] && /^\w+=/u.test(kept[0])) {
			kept.shift();
		}
		let result: ShellResult;
		try {
			result = this.runWords(kept, input);
		} catch (error) {
			result = {
				exitCode: 1,
				output: error instanceof Error ? error.message : String(error),
			};
		}
		const redirect = redirects.at(0);
		if (redirect && result.exitCode === 0) {
			this.redirect(redirect, result.output);
			return { exitCode: 0, output: "" };
		}
		return result;
	}

	private runWords(words: string[], input: string): ShellResult {
		const [program = "", ...rest] = words;
		const parameters = this.expand(rest);
		const operands = parameters.filter((word) => !word.startsWith("-"));
		switch (program) {
			case "": {
				return { exitCode: 0, output: input };
			}
			case "[":
			case "test": {
				const [flag = "", target = ""] = parameters;
				const relative = this.resolve(target);
				const exists = {
					"-d": this.isDirectory(relative),
					"-e": this.isDirectory(relative) || this.files.has(relative),
					"-f": this.files.has(relative),
				}[flag];
				return { exitCode: exists ? 0 : 1, output: "" };
			}
			case "cat": {
				if (operands.length === 0) {
					return { exitCode: 0, output: input };
				}
				const missing = operands.find(
					(operand) => this.read(operand) === undefined,
				);
				if (missing) {
					return {
						exitCode: 1,
						output: `cat: ${missing}: ${this.isDirectory(this.resolve(missing)) ? "Is a directory" : "No such file or directory"}`,
					};
				}
				return {
					exitCode: 0,
					output: operands
						.map((operand) => this.files.get(this.resolve(operand)) ?? "")
						.join(""),
				};
			}
			case "cd":
			case "chmod":
			case "chown":
			case "true": {
				return { exitCode: 0, output: "" };
			}
			case "command":
			case "which": {
				const tool = operands.at(-1) ?? "";
				const known = ["docker", "git", "moon", "node", "proto", "yarn"];
				return known.includes(tool)
					? { exitCode: 0, output: `${HOME}/.proto/shims/${tool}` }
					: { exitCode: 1, output: "" };
			}
			case "cp":
			case "mv": {
				const destination = operands.at(-1);
				if (operands.length < 2 || !destination) {
					return {
						exitCode: 1,
						output: `${program}: missing destination file operand`,
					};
				}
				return this.copy(operands.slice(0, -1), destination, program === "mv");
			}
			case "curl":
			case "wget": {
				const url = parameters.find((word) => /^https?:\/\//u.test(word));
				if (!url) {
					return { exitCode: 2, output: `${program}: no URL specified` };
				}
				const response = this.fetch(url);
				return {
					exitCode: response.status < 400 ? 0 : 22,
					output: response.body,
				};
			}
			case "docker": {
				return this.docker(parameters);
			}
			case "echo": {
				return {
					exitCode: 0,
					output: `${rest.filter((word) => word !== "-n" && word !== "-e").join(" ")}\n`,
				};
			}
			case "false": {
				return { exitCode: 1, output: "" };
			}
			case "find": {
				return this.find(rest);
			}
			case "git": {
				return this.git(rest);
			}
			case "grep":
			case "rg": {
				return this.grepCommand(rest, input, program === "rg" && input === "");
			}
			case "head":
			case "tail": {
				let count = 10;
				let source: string | undefined;
				for (let index = 0; index < parameters.length; index++) {
					const word = parameters[index] ?? "";
					if (word === "-n" || word === "-c") {
						count = Number(parameters[index + 1] ?? count);
						index++;
					} else if (/^-n?\d+$/u.test(word)) {
						count = Number(word.replace(/^-n?/u, ""));
					} else if (!word.startsWith("-")) {
						source = word;
					}
				}
				const text = source === undefined ? input : (this.read(source) ?? "");
				const lines = text.split("\n");
				return {
					exitCode: 0,
					output: (program === "head"
						? lines.slice(0, count)
						: lines.slice(-count)
					).join("\n"),
				};
			}
			case "id": {
				if (parameters.includes("-u")) {
					return { exitCode: 0, output: "1000" };
				}
				if (parameters.includes("-g")) {
					return { exitCode: 0, output: "1000" };
				}
				return {
					exitCode: 0,
					output: "uid=1000(dev) gid=1000(dev) groups=1000(dev),984(docker)",
				};
			}
			case "ls": {
				const all = parameters.some((word) => /^-\w*a/u.test(word));
				const targets = operands.length > 0 ? operands : ["."];
				const sections: string[] = [];
				for (const target of targets) {
					const relative = this.resolve(target);
					if (this.files.has(relative)) {
						sections.push(target);
					} else if (this.isDirectory(relative)) {
						const entries = this.list(target, all).join("\n");
						sections.push(
							targets.length > 1 ? `${target}:\n${entries}` : entries,
						);
					} else {
						return {
							exitCode: 2,
							output: `ls: cannot access '${target}': No such file or directory`,
						};
					}
				}
				return { exitCode: 0, output: sections.join("\n\n") };
			}
			case "mkdir": {
				for (const operand of operands) {
					this.directories.add(this.resolve(operand));
				}
				return { exitCode: 0, output: "" };
			}
			case "node": {
				return this.node(parameters);
			}
			case "npx":
			case "pnpm":
			case "yarn": {
				return this.packageManager(program, parameters);
			}
			case "printf": {
				return {
					exitCode: 0,
					output: (rest[0] ?? "")
						.replaceAll(String.raw`\n`, "\n")
						.replaceAll("%s", () => rest[1] ?? ""),
				};
			}
			case "pwd": {
				return { exitCode: 0, output: this.root };
			}
			case "rm": {
				for (const operand of operands) {
					const relative = this.resolve(operand);
					for (const file of this.files.has(relative)
						? [relative]
						: this.listFiles(relative)) {
						this.remove(file);
					}
					this.directories.delete(relative);
				}
				return { exitCode: 0, output: "" };
			}
			case "sed": {
				return this.sed(rest);
			}
			case "sort": {
				return { exitCode: 0, output: input.split("\n").sort().join("\n") };
			}
			case "touch": {
				for (const operand of operands) {
					const relative = this.resolve(operand);
					if (!this.files.has(relative)) {
						this.writeFile(relative, "");
					}
				}
				return { exitCode: 0, output: "" };
			}
			case "wc": {
				return {
					exitCode: 0,
					output: String(
						input.split("\n").filter((line) => line.length > 0).length,
					),
				};
			}
			case "whoami": {
				return { exitCode: 0, output: "dev" };
			}
			default: {
				return {
					exitCode: 127,
					output: `bash: ${program} ${SANDBOX_HINT}. Use the read, glob, grep, write and edit tools for files.`,
				};
			}
		}
	}

	private sed(words: string[]): ShellResult {
		const inPlace = words.some((word) => word.startsWith("-i"));
		const print = words.includes("-n");
		const scripts: string[] = [];
		const operands: string[] = [];
		for (let index = 0; index < words.length; index++) {
			const word = words[index] ?? "";
			if (word === "-e") {
				scripts.push(words[index + 1] ?? "");
				index++;
			} else if (word.startsWith("-")) {
				continue;
			} else if (scripts.length === 0) {
				scripts.push(word);
			} else {
				operands.push(word);
			}
		}
		const files = this.expand(operands);
		const range = /^(\d+),(\d+)p$/u.exec(scripts[0] ?? "");
		if (print && range && files[0]) {
			const lines = (this.read(files[0]) ?? "").split("\n");
			return {
				exitCode: 0,
				output: lines.slice(Number(range[1]) - 1, Number(range[2])).join("\n"),
			};
		}
		const substitutions = scripts
			.flatMap((script) => script.split(/;\s*(?=s)/u))
			.map((script) => unquoteSedScript(script));
		if (substitutions.some((substitution) => !substitution)) {
			return {
				exitCode: 1,
				output: `sed: only s/// substitutions and -n 'N,Mp' are available in this evaluation sandbox`,
			};
		}
		const apply = (text: string) => {
			let current = text;
			for (const substitution of substitutions) {
				if (substitution) {
					const flags = `${substitution.flags.includes("g") ? "g" : ""}${substitution.flags.includes("I") ? "i" : ""}u`;
					const pattern = substitution.pattern
						.replaceAll(String.raw`\(`, "(")
						.replaceAll(String.raw`\)`, ")");
					current = current.replace(
						new RegExp(pattern, flags),
						substitution.replacement,
					);
				}
			}
			return current;
		};
		if (!inPlace) {
			return {
				exitCode: 0,
				output:
					files.length > 0
						? files.map((file) => apply(this.read(file) ?? "")).join("")
						: apply(""),
			};
		}
		for (const file of files) {
			const relative = this.resolve(file);
			const content = this.files.get(relative);
			if (content === undefined) {
				return {
					exitCode: 2,
					output: `sed: can't read ${file}: No such file or directory`,
				};
			}
			this.writeFile(relative, apply(content));
		}
		return { exitCode: 0, output: "" };
	}

	private writeFile(relative: string, content: string): void {
		this.files.set(relative, content);
		this.writes.push(relative);
		this.activity.push({ kind: "write", path: relative });
	}

	private yarnAdd(words: string[]): ShellResult {
		const dev = words.includes("-D") || words.includes("--dev");
		const packages = words.filter((word) => !word.startsWith("-"));
		const manifest = this.files.get("package.json");
		if (manifest === undefined) {
			return { exitCode: 1, output: "Usage Error: No project found" };
		}
		const parsed = JSON.parse(manifest) as Record<
			string,
			Record<string, string> | undefined
		>;
		const field = dev ? "devDependencies" : "dependencies";
		const dependencies = { ...parsed[field] };
		for (const specifier of packages) {
			const at = specifier.lastIndexOf("@");
			const name = at > 0 ? specifier.slice(0, at) : specifier;
			const range = at > 0 ? specifier.slice(at + 1) : "^0.19.0";
			dependencies[name] = /^\d/u.test(range) ? `^${range}` : range;
		}
		parsed[field] = Object.fromEntries(
			Object.entries(dependencies).sort(([left], [right]) =>
				left.localeCompare(right),
			),
		);
		this.writeFile(
			"package.json",
			`${JSON.stringify(parsed, undefined, "\t")}\n`,
		);
		return {
			exitCode: 0,
			output: `➤ YN0000: · Yarn 4.10.3\n➤ YN0085: │ + ${packages.join(", ")}\n➤ YN0000: · Done in 3s 211ms`,
		};
	}
}
