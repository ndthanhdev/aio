import "zx/globals";
// eslint-disable-next-line unicorn/import-style
import * as path from "node:path";

$.verbose = true;

const root = path.resolve(import.meta.dirname, "../../../");
const apps = path.resolve(root, "apps");
const etc = path.resolve(root, "etc");
const counter = path.resolve(apps, "counter");
const evalSkills = path.resolve(apps, "eval-skills");
const recorder = path.resolve(apps, "recorder");
const site = path.resolve(apps, "site");
const docker = path.resolve(etc, "docker");
const workflowRuntime = path.resolve(etc, "workflow-runtime");
const scripts = path.resolve(etc, "scripts");
const target = path.resolve(root, "target");
const temporary = path.resolve(root, ".tmp");

// eslint-disable-next-line unicorn/prevent-abbreviations
export const workDirs = {
	apps: {
		counter: {
			path: counter,
			target: {
				path: path.resolve(counter, "target"),
				trunk: {
					dist: {
						path: path.resolve(counter, "target/trunk/dist"),
					},
				},
			},
		},
		evalSkills: {
			path: evalSkills,
		},
		path: apps,
		recorder: {
			path: recorder,
			target: {
				path: path.resolve(recorder, "target"),
				trunk: {
					dist: {
						path: path.resolve(recorder, "target/trunk/dist"),
					},
				},
			},
		},
		site: {
			cache: {
				path: path.resolve(site, ".cache"),
			},
			path: site,
			public: {
				path: path.resolve(site, "public"),
			},
		},
	},

	etc: {
		docker: {
			compose: {
				path: path.resolve(docker, "docker-compose.yml"),
			},
			env: {
				path: path.resolve(docker, ".env"),
			},
			path: docker,
		},
		path: etc,
		scripts: {
			path: scripts,
		},
		workflowRuntime: {
			path: workflowRuntime,
		},
	},
	path: root,
	target: {
		apps: {
			path: path.resolve(target, "apps"),
		},
		path: target,
		release: {
			path: path.resolve(target, "release"),
		},
	},
	temporary: {
		path: temporary,
		promptfoo: {
			path: path.resolve(temporary, "promptfoo"),
		},
	},
};
