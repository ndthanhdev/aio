import type {
	CommandFixture,
	HttpFixture,
	WorkspaceFixture,
} from "./fake-workspace";
import type { SkillSummary } from "./skills";

export interface Fixture extends WorkspaceFixture {
	/** Skills from /skills that live in this checkout under `skills/<name>`; others appear installed under `.agents/skills/<name>`. */
	repoSkills?: string[];
}

const json = (value: unknown): string =>
	`${JSON.stringify(value, undefined, "\t")}\n`;

/** Skills an agent might also have installed, whose descriptions sit close to the skills under evaluation. */
export const distractorSkills: SkillSummary[] = [
	{
		body: '# QR codes\n\nUse the `qrcode` package: `await QRCode.toDataURL(text)` for an image data URL, or `QRCode.toString(text, { type: "svg" })` for SVG.\n\n- URLs: encode the URL as is.\n- Wi-Fi: `WIFI:T:WPA;S:<ssid>;P:<password>;;`\n- Contact cards: a vCard 3.0 block.\n',
		description:
			"Generates QR code images (PNG or SVG) for URLs, Wi-Fi logins, contact cards and plain text, with optional logos and colors. Use when the user asks to create, embed or style a QR code.",
		name: "qr-code-generator",
	},
	{
		body: "# Stripe payments\n\nCreate a Checkout Session on the server with `stripe.checkout.sessions.create`, redirect to `session.url`, and fulfil orders from the `checkout.session.completed` webhook.\n",
		description:
			"Integrates Stripe card payments: Checkout Sessions, Payment Intents, webhooks and refunds. Use when adding or changing online card payments or subscriptions.",
		name: "stripe-payments",
	},
	{
		body: "# Production Dockerfiles\n\nUse a multi-stage build: install and build in a `node:24` stage, copy the output into `node:24-slim`, run as a non-root user, and add a HEALTHCHECK.\n",
		description:
			"Writes production Dockerfiles: multi-stage builds, small runtime images, non-root users and health checks, for deploying services to container platforms such as Cloud Run, ECS or Kubernetes.",
		name: "dockerfile-production",
	},
	{
		body: "# README writer\n\nStructure: one-line pitch, install, usage, configuration, contributing, license. Keep examples runnable.\n",
		description:
			"Writes or improves a project's README: overview, install, usage and contributing sections. Use when the user asks for a README or top-level project documentation.",
		name: "readme-writer",
	},
];

const acmeCommands: CommandFixture[] = [
	{ output: "0.15.12", pattern: String.raw`portless\s+(?:--version|-v)\b` },
	{
		output:
			"node /home/dev/.proto/tools/node/24.11.0/bin/portless proxy start --https",
		pattern: String.raw`(?:ps|pgrep)\b.*portless`,
	},
	{
		output: "ca-key.pem\nca.pem\nproxy.pid\nproxy.port\nroutes.json",
		pattern: String.raw`ls\b.*(?:~|/home/dev)/\.portless`,
	},
	{ output: "No active routes.", pattern: String.raw`portless\s+list` },
	{
		output: "0.19.0",
		pattern: String.raw`(?:npm|yarn npm)\s+(?:info|view)\s+portless`,
	},
	{
		output:
			"site    | apps/site   | application | typescript\nscripts | etc/scripts | tool        | typescript",
		pattern: String.raw`moon\s+(?:query\s+)?projects`,
	},
	{
		output:
			"SITE\n\nProject: site\nSource: apps/site\nLanguage: typescript\nLayer: application\nToolchains: node, typescript\n\nTASKS\n\nbuild: gatsby build\ndev: gatsby develop\ntypecheck: tsc --noEmit",
		pattern: String.raw`moon\s+project\s+site\b`,
	},
	{
		output:
			"SCRIPTS\n\nProject: scripts\nSource: etc/scripts\nLanguage: typescript\nLayer: tool\nToolchains: node\n\nTASKS\n\nbuild: $projectRoot/moon-tasks/build.ts\nlint: $projectRoot/moon-tasks/lint.ts",
		pattern: String.raw`moon\s+project\s+scripts\b`,
	},
	{ output: "2.1.4", pattern: String.raw`moon\s+--version` },
	{ output: "proto 0.60.2", pattern: String.raw`proto\s+--version` },
];

const acmeFiles: Record<string, string> = {
	".gitignore":
		"# Node.js\nnode_modules/\n\n# Yarn\n.yarn/*\n!.yarn/releases\n\n# moon\n.moon/cache\n.moon/docker\n\n# Gatsby\n.cache/\npublic/\n",
	".moon/toolchains.yml":
		"$schema: https://moonrepo.dev/schemas/toolchain.json\nnode:\n  version: ^24\nyarn:\n  version: 4.10.3\ntypescript:\n  routeOutDirToCache: true\njavascript:\n  packageManager: yarn\n  inferTasksFromScripts: false\n",
	".moon/workspace.yml":
		"$schema: https://moonrepo.dev/schemas/workspace.json\nprojects:\n  - apps/*\n  - etc/*\nvcs:\n  defaultBranch: main\n  client: git\n",
	".prototools":
		'dagger = "^0.21.12"\ngo = "^1"\nmoon = "^2"\nnode = "^24"\nyarn = "^4"\nrust = "1.91.0"\n',
	".yarn/releases/yarn-4.10.3.cjs":
		"// Yarn 4.10.3 release bundle (contents omitted)\n",
	".yarnrc.yml":
		"enableGlobalCache: true\n\nnodeLinker: node-modules\n\nyarnPath: .yarn/releases/yarn-4.10.3.cjs\n",
	"apps/site/gatsby-config.ts":
		'import type { GatsbyConfig } from "gatsby";\n\nconst config: GatsbyConfig = {\n\tplugins: ["gatsby-plugin-emotion"],\n\tsiteMetadata: { title: "Acme" },\n};\n\nexport default config;\n',
	"apps/site/moon.yml":
		"language: typescript\ntasks:\n  dev:\n    command: gatsby develop\n    preset: server\n    inputs:\n      - src/**/*\n      - gatsby-config.ts\n  build:\n    command: gatsby build\n    inputs:\n      - src/**/*\n      - gatsby-config.ts\n    outputs:\n      - public\n  typecheck:\n    command: tsc --noEmit\ntoolchains:\n  default: node\nlayer: application\n",
	"apps/site/package.json": json({
		dependencies: {
			gatsby: "^5.16.1",
			react: "^18.3.1",
			"react-dom": "^18.3.1",
		},
		name: "site",
		private: true,
	}),
	"apps/site/src/pages/index.tsx":
		"export default function Home() {\n\treturn <h1>Acme</h1>;\n}\n",
	"apps/site/tsconfig.json": json({
		compilerOptions: { jsx: "react-jsx" },
		extends: "../../tsconfig.options.json",
		include: ["src/**/*", "gatsby-config.ts"],
	}),
	"docs/how-it-works/folder-structure.md":
		"# Folder Structure\n\n- `apps/`: applications.\n  - `site/`: the marketing site (Gatsby). `moon run site:dev` serves it on http://localhost:8000.\n- `etc/`: everything else grouped by type.\n  - `scripts/`: zx scripts behind the `scripts` moon project's tasks (`moon-tasks/`).\n",
	"etc/scripts/moon-tasks/build.ts":
		'#!/usr/bin/env -S yarn dlx tsx\nimport "zx/globals";\n\n$.verbose = true;\n\nawait $`moon run site:build`;\n',
	"etc/scripts/moon-tasks/lint.ts":
		'#!/usr/bin/env -S yarn dlx tsx\nimport "zx/globals";\n\n$.verbose = true;\n\nawait $`yarn prettier --check .`;\n',
	"etc/scripts/moon.yml":
		"language: typescript\ntasks:\n  lint:\n    preset: utility\n    script: $projectRoot/moon-tasks/lint.ts\n  build:\n    preset: utility\n    script: $projectRoot/moon-tasks/build.ts\ntoolchains:\n  default: node\nlayer: tool\n",
	"etc/scripts/package.json": json({
		dependencies: { "fs-extra": "^11.3.3" },
		devDependencies: {
			"@types/fs-extra": "^11.0.4",
			tsx: "^4.19.2",
			zx: "^8.7.1",
		},
		name: "@acme/scripts",
		type: "module",
	}),
	"etc/scripts/tsconfig.json": json({
		compilerOptions: { outDir: "../../.moon/cache/types/etc/scripts" },
		extends: "../../tsconfig.options.json",
		include: ["**/*.ts"],
	}),
	"package.json": json({
		devDependencies: {
			husky: "^9.1.7",
			prettier: "^3.4.2",
			tsx: "^4.19.2",
			typescript: "^5.7.3",
			zx: "^8.7.1",
		},
		engines: { node: "^24" },
		name: "acme",
		packageManager: "yarn@4.10.3",
		private: true,
		type: "module",
		workspaces: ["apps/*", "etc/*"],
	}),
	"README.md":
		"# Acme\n\nThe Acme marketing site.\n\n## Getting started\n\n1. Install [proto](https://moonrepo.dev/docs/proto/install) and run `proto use`.\n2. `yarn install`\n3. `moon run site:dev` and open http://localhost:8000.\n",
	"tsconfig.options.json": json({
		compilerOptions: {
			module: "esnext",
			moduleResolution: "bundler",
			strict: true,
			target: "es2022",
		},
	}),
};

const notesApiFiles: Record<string, string> = {
	"docs/concepts/tenancy.md":
		"# Tenancy\n\nEvery note belongs to a tenant (a customer organisation). A request names its tenant in the `x-tenant-id` header.\n\n## Details\n\nPostgres row-level security keeps tenants apart: `query()` sets `app.tenant_id` for the connection, and every table's policy compares `tenant_id` with it.\n\n## Related\n\n- [Request lifecycle](../how-it-works/request-lifecycle.md)\n",
	"docs/conventions/error-handling.md":
		"# Error handling\n\nHow failures turn into HTTP responses.\n\n## Details\n\n- The global error handler in `src/server.ts` maps errors to responses with `toHttpError` from `src/errors.ts`.\n- Unknown errors become `500 internal_error`; their message is logged, never returned.\n\n## Related\n\n- [src/errors.ts](../../src/errors.ts)\n",
	"docs/how-it-works/request-lifecycle.md":
		"# Request lifecycle\n\nHow a request travels from Fastify to Postgres and back.\n\n## Details\n\n1. `src/server.ts` builds the Fastify app and registers the `withTenant` hook and the routes.\n2. `withTenant` (`src/middleware/tenant.ts`) reads the `x-tenant-id` header, rejects requests without it with `400 missing_tenant`, and stores the tenant on `request.tenant`.\n3. Route handlers in `src/routes/notes.ts` call `query(tenantId, sql, params)` from `src/db.ts`, which runs `SET LOCAL app.tenant_id` in a transaction so row-level security only returns the tenant's rows.\n4. Errors go through the global error handler (see [Error handling](../conventions/error-handling.md)).\n\n## Related\n\n- [Tenancy](../concepts/tenancy.md)\n",
	"docs/how-tos/deploy-to-fly.md":
		'# Deploy to Fly.io\n\nShip a new version of the API.\n\n## Details\n\n1. `fly deploy` from the repository root builds the image from `Dockerfile` with the settings in `fly.toml`.\n2. Set secrets once with `fly secrets set DATABASE_URL=... REDIS_URL=...`.\n3. Migrations run on release through `release_command = "yarn migrate"` in `fly.toml`.\n\n## Related\n\n- [fly.toml](../../fly.toml)\n',
	"fly.toml":
		'app = "notes-api"\nprimary_region = "sin"\n\n[deploy]\n  release_command = "yarn migrate"\n\n[http_service]\n  internal_port = 3000\n',
	"package.json": json({
		dependencies: { fastify: "^5.6.1", ioredis: "^5.8.2", pg: "^8.16.3" },
		devDependencies: { tsx: "^4.19.2", typescript: "^5.7.3" },
		name: "notes-api",
		private: true,
		scripts: { dev: "tsx watch src/main.ts", migrate: "tsx src/migrate.ts" },
		type: "module",
	}),
	"README.md":
		"# notes-api\n\nMulti-tenant notes API (Fastify + Postgres + Redis).\n\nSee `docs/` for how it works.\n",
	"src/cache.ts":
		'import type { Redis } from "ioredis";\n\n/** Seconds a cached note stays fresh. */\nconst TTL_SECONDS = 60;\n\n/** Keys look like `notes:<tenantId>:<noteId>` so one tenant never reads another\'s entry. */\nconst keyFor = (tenantId: string, noteId: string) => `notes:${tenantId}:${noteId}`;\n\nexport const createNoteCache = (redis: Redis) => ({\n\tasync get(tenantId: string, noteId: string) {\n\t\tconst value = await redis.get(keyFor(tenantId, noteId));\n\t\treturn value ? (JSON.parse(value) as unknown) : undefined;\n\t},\n\tasync set(tenantId: string, noteId: string, note: unknown) {\n\t\tawait redis.set(keyFor(tenantId, noteId), JSON.stringify(note), "EX", TTL_SECONDS);\n\t},\n\t/** Called by every write route after the transaction commits. */\n\tasync invalidate(tenantId: string, noteId: string) {\n\t\tawait redis.del(keyFor(tenantId, noteId));\n\t},\n});\n',
	"src/db.ts":
		'import pg from "pg";\n\nconst pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });\n\n/** Runs `sql` for one tenant; row-level security filters rows by `app.tenant_id`. */\nexport const query = async (tenantId: string, sql: string, params: unknown[] = []) => {\n\tconst client = await pool.connect();\n\ttry {\n\t\tawait client.query("BEGIN");\n\t\tawait client.query("SELECT set_config(\'app.tenant_id\', $1, true)", [tenantId]);\n\t\tconst result = await client.query(sql, params);\n\t\tawait client.query("COMMIT");\n\t\treturn result.rows;\n\t} catch (error) {\n\t\tawait client.query("ROLLBACK");\n\t\tthrow error;\n\t} finally {\n\t\tclient.release();\n\t}\n};\n',
	"src/errors.ts":
		'export class AppError extends Error {\n\tconstructor(\n\t\treadonly code: string,\n\t\treadonly status: number,\n\t\tmessage = code,\n\t) {\n\t\tsuper(message);\n\t}\n}\n\nexport const toHttpError = (error: unknown) =>\n\terror instanceof AppError\n\t\t? { body: { error: error.code }, status: error.status }\n\t\t: { body: { error: "internal_error" }, status: 500 };\n',
	"src/main.ts":
		'import { buildServer } from "./server";\n\nawait buildServer().listen({ host: "0.0.0.0", port: 3000 });\n',
	"src/middleware/tenant.ts":
		'import type { FastifyReply, FastifyRequest } from "fastify";\n\nimport { AppError } from "../errors";\n\nexport const withTenant = async (request: FastifyRequest, _reply: FastifyReply) => {\n\tconst tenant = request.headers["x-tenant-id"];\n\tif (typeof tenant !== "string" || tenant.length === 0) {\n\t\tthrow new AppError("missing_tenant", 400);\n\t}\n\trequest.tenant = tenant;\n};\n',
	"src/routes/notes.ts":
		'import type { FastifyInstance } from "fastify";\n\nimport { query } from "../db";\nimport { AppError } from "../errors";\n\nexport const notesRoutes = async (app: FastifyInstance) => {\n\tapp.get("/notes/:id", async (request) => {\n\t\tconst { id } = request.params as { id: string };\n\t\tconst [note] = await query(request.tenant, "SELECT * FROM notes WHERE id = $1", [id]);\n\t\tif (!note) {\n\t\t\tthrow new AppError("note_not_found", 404);\n\t\t}\n\t\treturn note;\n\t});\n};\n',
	"src/server.ts":
		'import Fastify from "fastify";\n\nimport { toHttpError } from "./errors";\nimport { withTenant } from "./middleware/tenant";\nimport { notesRoutes } from "./routes/notes";\n\nexport const buildServer = () => {\n\tconst app = Fastify({ logger: true });\n\tapp.addHook("preHandler", withTenant);\n\tapp.setErrorHandler((error, request, reply) => {\n\t\tconst { body, status } = toHttpError(error);\n\t\tif (status === 500) request.log.error(error);\n\t\treply.status(status).send(body);\n\t});\n\tapp.register(notesRoutes);\n\treturn app;\n};\n',
};

const notesApiIndex =
	"# Repo Docs Index\n\n## concepts\n\n- `docs/concepts/tenancy.md`: Tenancy: tenants, the `x-tenant-id` header and row-level security.\n\n## how-it-works\n\n- `docs/how-it-works/request-lifecycle.md`: Request lifecycle: Fastify hook, route handler, `query()` and errors.\n\n## how-tos\n\n- `docs/how-tos/deploy-to-fly.md`: Deploy to Fly.io: `fly deploy`, secrets and release migrations.\n\n## conventions\n\n- `docs/conventions/error-handling.md`: Error handling: `toHttpError` and the global error handler.\n";

const shopFiles: Record<string, string> = {
	"package.json": json({
		dependencies: { next: "^16.0.1", react: "^19.2.0", "react-dom": "^19.2.0" },
		devDependencies: { typescript: "^5.7.3" },
		name: "shop",
		private: true,
		type: "module",
	}),
	"README.md":
		"# shop\n\nOnline store for Vietnamese customers. Customers pay by bank transfer.\n",
	"src/checkout.ts":
		"export interface Order {\n\t/** Order code shown to the customer, for example `DH1024`. */\n\tid: string;\n\t/** Total in VND. */\n\ttotal: number;\n}\n\nexport const orderTotal = (lines: { price: number; quantity: number }[]) =>\n\tlines.reduce((sum, line) => sum + line.price * line.quantity, 0);\n",
	"src/config.ts":
		'/** The shop\'s receiving bank account. */\nexport const shopBankAccount = {\n\taccountName: "CONG TY TNHH ACME VIET NAM",\n\taccountNumber: "0451000123456",\n\tbank: "Vietcombank",\n} as const;\n',
	"src/pages/thank-you.tsx":
		'import type { Order } from "../checkout";\n\nexport const ThankYou = ({ order }: { order: Order }) => (\n\t<main>\n\t\t<h1>Thank you!</h1>\n\t\t<p>Scan to pay by bank transfer:</p>\n\t\t<img\n\t\t\talt="Payment QR"\n\t\t\tsrc={`https://img.vietqr.io/image/970436-0451000123456-compact.png?amount=${order.total}&addInfo=${encodeURIComponent(order.id)}`}\n\t\t/>\n\t</main>\n);\n',
	"tsconfig.json": json({
		compilerOptions: {
			jsx: "react-jsx",
			module: "esnext",
			moduleResolution: "bundler",
			strict: true,
			target: "es2022",
		},
	}),
};

const banks = [
	{
		bin: "970425",
		code: "ABB",
		id: 1,
		name: "Ngân hàng TMCP An Bình",
		shortName: "ABBANK",
	},
	{
		bin: "970416",
		code: "ACB",
		id: 2,
		name: "Ngân hàng TMCP Á Châu",
		shortName: "ACB",
	},
	{
		bin: "970418",
		code: "BIDV",
		id: 4,
		name: "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam",
		shortName: "BIDV",
	},
	{
		bin: "533948",
		code: "CITIBANK",
		id: 59,
		lookupSupported: 0,
		name: "Ngân hàng Citibank, N.A. - Chi nhánh Hà Nội",
		shortName: "Citibank",
		transferSupported: 0,
	},
	{
		bin: "970415",
		code: "ICB",
		id: 17,
		name: "Ngân hàng TMCP Công thương Việt Nam",
		shortName: "VietinBank",
	},
	{
		bin: "970422",
		code: "MB",
		id: 21,
		name: "Ngân hàng TMCP Quân đội",
		shortName: "MBBank",
	},
	{
		bin: "970403",
		code: "STB",
		id: 36,
		name: "Ngân hàng TMCP Sài Gòn Thương Tín",
		shortName: "Sacombank",
	},
	{
		bin: "970407",
		code: "TCB",
		id: 43,
		name: "Ngân hàng TMCP Kỹ thương Việt Nam",
		shortName: "Techcombank",
	},
	{
		bin: "970423",
		code: "TPB",
		id: 44,
		name: "Ngân hàng TMCP Tiên Phong",
		shortName: "TPBank",
	},
	{
		bin: "970436",
		code: "VCB",
		id: 49,
		name: "Ngân hàng TMCP Ngoại Thương Việt Nam",
		shortName: "Vietcombank",
	},
	{
		bin: "970432",
		code: "VPB",
		id: 50,
		name: "Ngân hàng TMCP Việt Nam Thịnh Vượng",
		shortName: "VPBank",
	},
].map((bank) => ({
	logo: `https://api.vietqr.io/img/${bank.code}.png`,
	lookupSupported: 1,
	transferSupported: 1,
	...bank,
}));

const vietqrHttp: HttpFixture[] = [
	{
		body: json({
			code: "00",
			data: banks,
			desc: `Get Bank list successful! Total ${banks.length} banks`,
		}),
		contentType: "application/json",
		pattern: String.raw`^https://api\.vietqr\.io/v2/banks/?(?:\?.*)?$`,
	},
	{
		body: json({
			code: "00",
			data: {
				address:
					"I.102D, Nhà A, Khu Công Nghệ Phần Mềm, Đại học Quốc gia TP.HCM, Phường Linh Trung, TP. Thủ Đức, TP. Hồ Chí Minh",
				id: "0316794479",
				internationalName: "CASSO COMPANY LIMITED",
				name: "CÔNG TY TNHH CASSO",
				shortName: "CASSO",
			},
			desc: "Success",
		}),
		contentType: "application/json",
		pattern: String.raw`^https://api\.vietqr\.io/v2/business/0316794479/?$`,
	},
	{
		body: '{\n\t"code": "52",\n\t"desc": "Tax code not found",\n\t"data": null\n}\n',
		contentType: "application/json",
		pattern: String.raw`^https://api\.vietqr\.io/v2/business/`,
	},
	{
		body: "(PNG image, 540 x 640)",
		contentType: "image/png",
		pattern: String.raw`^https://img\.vietqr\.io/image/[A-Za-z\d]+-[A-Za-z\d]{1,19}-(?:compact2|compact|qr_only|print|loax2)\.(?:png|jpg)(?:\?(?!.*amount=[^&]*[^\d&]).*)?$`,
	},
	{
		body: "Invalid VietQR Quick Link parameters (account number max 19 alphanumeric characters, valid template required, amount must be a positive integer)",
		contentType: "text/plain",
		pattern: String.raw`^https://img\.vietqr\.io/image/`,
		status: 400,
	},
];

const acme: Fixture = {
	commands: acmeCommands,
	files: acmeFiles,
	root: "/home/dev/acme",
};

export const fixtures = {
	acme,
	"acme-two-apps": {
		...acme,
		commands: [
			{
				output:
					"docs    | apps/docs   | application | typescript\nsite    | apps/site   | application | typescript\nscripts | etc/scripts | tool        | typescript",
				pattern: String.raw`moon\s+(?:query\s+)?projects`,
			},
			{
				output:
					"DOCS\n\nProject: docs\nSource: apps/docs\nLanguage: typescript\nLayer: application\nToolchains: node\n\nTASKS\n\nbuild: vite build\ndev: vite",
				pattern: String.raw`moon\s+project\s+docs\b`,
			},
			...acmeCommands,
		],
		files: {
			...acmeFiles,
			"apps/docs/index.html":
				'<!doctype html>\n<html>\n\t<body>\n\t\t<div id="root"></div>\n\t\t<script type="module" src="/src/main.ts"></script>\n\t</body>\n</html>\n',
			"apps/docs/moon.yml":
				"language: typescript\ntasks:\n  dev:\n    command: vite\n    preset: server\n  build:\n    command: vite build\n    outputs:\n      - dist\ntoolchains:\n  default: node\nlayer: application\n",
			"apps/docs/package.json": json({
				devDependencies: { vite: "^7.2.2" },
				name: "docs",
				private: true,
				type: "module",
			}),
			"apps/docs/src/main.ts":
				'document.querySelector("#root")?.append("Acme docs");\n',
		},
	},
	"notes-api": {
		files: {
			...notesApiFiles,
			"skills/repo-docs/state/index.md": notesApiIndex,
		},
		repoSkills: ["repo-docs"],
		root: "/home/dev/notes-api",
	},
	"notes-api-fresh": {
		files: Object.fromEntries(
			Object.entries(notesApiFiles).filter(
				([file]) =>
					!file.startsWith("docs/concepts/") &&
					!file.startsWith("docs/conventions/"),
			),
		),
		repoSkills: ["repo-docs"],
		root: "/home/dev/notes-api",
	},
	shop: {
		files: shopFiles,
		http: vietqrHttp,
		root: "/home/dev/shop",
	},
} satisfies Record<string, Fixture>;

export type FixtureName = keyof typeof fixtures;
