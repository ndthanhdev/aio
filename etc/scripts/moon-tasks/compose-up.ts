#!/usr/bin/env -S yarn dlx tsx
import "zx/globals";
import {
	ensureComposeMountPoints,
	gatewayPort,
	gatewayService,
	getComposeEnv,
	getGatewayServices,
	projectName,
	toRouteName,
} from "@n8v/scripts/utils/compose-env";
import { workDirs } from "@n8v/scripts/utils/work-dirs";

$.verbose = true;

await ensureComposeMountPoints();

const composeEnv = await getComposeEnv();
const compose = $({ env: { ...process.env, ...composeEnv } });
const portless = $({ cwd: workDirs.path });
const composeFile = workDirs.etc.docker.compose.path;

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
