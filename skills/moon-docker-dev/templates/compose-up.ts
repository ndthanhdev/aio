#!/usr/bin/env -S yarn dlx tsx
import "zx/globals";
import fse from "fs-extra";
import path from "node:path";

import {
	gatewayPort,
	gatewayService,
	getComposeEnv,
	getComposeFile,
	getGatewayServices,
	getRepoRoot,
	projectName,
	toRouteName,
} from "./compose-env";

$.verbose = true;

const repoRoot = await getRepoRoot();
const composeFile = getComposeFile(repoRoot);

// Compose mounts volumes at these paths inside the checkout. Docker creates
// missing mount points on the host owned by root, so create them first.
const volumeMountPoints = [
	"node_modules",
	".moon/cache",
	"__APP_DIR__/.cache",
	"__APP_DIR__/node_modules",
].map((relativePath) => path.join(repoRoot, relativePath));

await Promise.all(
	volumeMountPoints.map((directory) => fse.ensureDir(directory)),
);

const composeEnv = await getComposeEnv(repoRoot);
const compose = $({ env: { ...process.env, ...composeEnv } });
const portless = $({ cwd: repoRoot });

await compose`docker compose -f ${composeFile} up --build --detach`;

const published = await compose({
	quiet: true,
})`docker compose -f ${composeFile} port ${gatewayService} ${String(gatewayPort)}`;
const port = published.stdout.trim().split(":").at(-1) ?? "";
const route = toRouteName(composeEnv.WORKTREE);

try {
	await portless`yarn portless alias ${route} ${port} --force`;
} catch (error) {
	throw new Error(
		`Could not register the portless route ${route}. Start the proxy with \`yarn portless proxy start --wildcard\` (or \`yarn portless service install --wildcard\` to start it at boot), then rerun.`,
		{ cause: error },
	);
}

const list = await portless({ quiet: true })`yarn portless list`;
const gatewayUrl =
	list.stdout
		.split(/\s+/u)
		.find(
			(word) =>
				/^https?:\/\//u.test(word) &&
				new URL(word).hostname === `${route}.localhost`,
		) ?? `https://${route}.localhost`;

const parsedGatewayUrl = new URL(gatewayUrl);
const routedServices = await getGatewayServices(composeFile);
const urls = routedServices.map(
	(service) =>
		`${service}: ${parsedGatewayUrl.protocol}//${service}.${parsedGatewayUrl.host}`,
);

console.log(
	[
		`gateway: ${gatewayUrl}`,
		...urls,
		`logs: docker compose -f ${composeFile} -p ${projectName}-${composeEnv.WORKTREE} logs -f`,
	].join("\n"),
);
