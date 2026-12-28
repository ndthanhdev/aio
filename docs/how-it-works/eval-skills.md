# Skill evals

How `apps/eval-skills` checks the agent skills in [`skills/`](../../skills), modeled on the prompt evals in mcp-browser-kit (`apps/prompt-evals`).

## Details

There are three layers, one moon task each. All are local only: `type: run` keeps them out of `moon check`, and `runInCI: false` keeps them out of `moon ci`.

| Task                       | Model | What it checks                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `eval-skills:static`       | none  | `SKILL.md` frontmatter against the [Agent Skills spec](https://agentskills.io/specification), relative links, that `SKILL.md` mentions every bundled file, the `.agents/skills` symlinks, the moon-docker-dev templates (placeholders, compose ports and volumes, mount points, the `.prototools`-only build context), and `skills/repo-docs/scripts/prepare.mjs` run in temporary repos. Also tests the harness itself. |
| `eval-skills:eval-trigger` | yes   | Does the agent load the right skill for a request, and leave it alone for near-misses?                                                                                                                                                                                                                                                                                                                                   |
| `eval-skills:eval-task`    | yes   | Given the skill, does the agent do the job the way the skill says?                                                                                                                                                                                                                                                                                                                                                       |

Each model suite writes `target/promptfoo/<suite>/report.html` and `results.json`, and records the run in promptfoo's local database under `.tmp/promptfoo`. Both paths live on the bind-mounted checkout so runs persist and stay readable on the host.

### Docker container

`etc/docker/docker-compose.yml` defines an `eval-skills` service built from the shared `.prototools` dev image:

- `moon run scripts:compose-up` starts `eval-skills` alongside `site` behind the single inline Caddy `gateway` service (`gateway` publishes port `80` on an ephemeral loopback port, aliased to `<worktree>.aio` in portless). With the host portless proxy running in `--wildcard` mode, `https://eval-skills.<worktree>.aio.localhost` routes through `gateway` to `eval-skills:15500` on the internal Compose network.
- `eval-skills` uses its own `node_modules` and `.moon/cache` Docker volumes (sharing only `yarn_cache`), so it never races with `site` on concurrent `yarn install` calls.
- `moon run scripts:compose-eval [-- <task> [-- <promptfoo flags>]]` executes `moon run eval-skills:<task>` inside the running `eval-skills` container via `docker compose exec` (or falls back to `docker compose run --rm --no-deps` when stopped), forwards shell env overrides without exposing secrets on the command line, and rewrites loopback `EVAL_SKILLS_LLM_BASE_URL` hosts to `host.docker.internal` (backed by `host-gateway`).

### Agent provider

[`src/agent-provider.ts`](../../apps/eval-skills/src/agent-provider.ts) is a promptfoo provider built on the Vercel AI SDK (`ai` with `@ai-sdk/openai-compatible`). It talks to any OpenAI-compatible endpoint (`EVAL_SKILLS_LLM_*` in the root `.env`). It gives the model:

- a system prompt listing every skill it could load, the way agent harnesses list skills. The list holds the skills in `skills/`, the repo's other `.agents/skills` (the OpenSpec skills), and look-alike distractors (a generic QR-code skill, Stripe payments, production Dockerfiles, a README writer) from [`src/fixtures.ts`](../../apps/eval-skills/src/fixtures.ts);
- the usual coding tools: `skill`, `read`, `glob`, `grep`, `write`, `edit`, `bash` and `webfetch`.

In the task suite, `vars.skill` sends the skill's content with the request, as if the user had invoked it, so those tests grade how well the agent follows the skill rather than whether it picked it.

### Fake workspace

Nothing the model does touches the host, mirroring the fake browser in mcp-browser-kit's evals. [`src/fake-workspace.ts`](../../apps/eval-skills/src/fake-workspace.ts) is an in-memory checkout built from a fixture (`acme`: an aio-like moon repo; `notes-api`: a repo with docs and an index; `shop`: a store taking VietQR payments). The real files from `skills/` are mounted into it. Shell commands are answered from the fixture or by small stand-ins (`cat`, `ls`, `find`, `grep`, `cp`, `sed -i`, heredocs, redirects, `git`, `yarn add`, the repo-docs prepare script). Anything else gets a "not available in this sandbox" reply. `webfetch` and `curl` get canned VietQR API responses. A test compares the prepare-script stand-in with the real script so the two stay in sync.

The provider reports the skills loaded, the tool calls, the commands run, the URLs fetched, the order of reads and writes, and the final files. The JavaScript assertions in [`src/assertions.ts`](../../apps/eval-skills/src/assertions.ts) grade those. `llm-rubric` assertions grade what rules can't, with the same model, using the `replyAndChanges` transform so the grader sees the reply and every changed file.

The moon-docker-dev mount-point rule lives in [`src/moon-docker-dev.ts`](../../apps/eval-skills/src/moon-docker-dev.ts), shared by the static template check and the task assertions. Every named volume mounted inside the checkout must be created by the Dockerfile and by `compose-up` first, so the skill's own templates are held to the same rule as the agent's output.

### Not covered

The evals don't run the generated Docker setup. As in mcp-browser-kit, they grade what the agent writes and does, not whether the infrastructure starts.

## Related

- [Run the skill evals](../how-tos/run-eval-skills.md)
- [apps/eval-skills/moon.yml](../../apps/eval-skills/moon.yml)
