import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	composeMountPoints,
	dockerfileMountPoints,
	scriptMentionsPath,
} from "./moon-docker-dev";

void describe("moon-docker-dev analysis", () => {
	void it("finds named-volume mount points inside the checkout only", () => {
		const compose = [
			"services:",
			"  site:",
			"    volumes:",
			"      - ../..:/workspace",
			"      - ${GIT_COMMON_DIR:-../../.git}:${GIT_COMMON_DIR:-/workspace/.git}",
			"      - node_modules:/workspace/node_modules",
			"      - yarn_cache:/home/dev/.yarn/berry",
			"      - type: volume",
			"        source: site_cache",
			"        target: /workspace/apps/site/.cache",
		].join("\n");
		assert.deepEqual(composeMountPoints(compose), [
			"apps/site/.cache",
			"node_modules",
		]);
	});

	void it("reads multi-line mkdir lists from the Dockerfile", () => {
		const dockerfile =
			"RUN mkdir -p \\\n\t\t/workspace/node_modules \\\n\t\t/home/dev/.yarn/berry \\\n\t&& chown -R dev:dev /workspace";
		assert.deepEqual(dockerfileMountPoints(dockerfile), ["node_modules"]);
	});

	void it("accepts mount points written whole or as joined segments", () => {
		assert.ok(
			scriptMentionsPath(
				'const points = ["apps/site/.cache"];',
				"apps/site/.cache",
			),
		);
		assert.ok(
			scriptMentionsPath(
				'path.join(root, "apps/site", ".cache")',
				"apps/site/.cache",
			),
		);
		assert.ok(
			scriptMentionsPath(
				"path.join(root, 'apps', 'site', '.cache')",
				"apps/site/.cache",
			),
		);
		assert.ok(
			!scriptMentionsPath(
				'path.join(siteDirectory, ".cache")',
				"apps/site/.cache",
			),
		);
	});
});
