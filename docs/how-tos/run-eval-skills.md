# Run the skill evals

Run the checks for the agent skills in `skills/` in Docker, and add a case when a skill changes.

## Details

### Static checks (no model)

```bash
moon run scripts:compose-eval -- static
```

Run this after editing anything in `skills/`. It fails on frontmatter that breaks the Agent Skills spec, broken links, files `SKILL.md` never mentions, missing `.agents/skills` links, and moon-docker-dev template drift. `vietqr-quick-link` is kept out of `.agents/skills` on purpose (`STANDALONE_SKILLS` in `apps/eval-skills/src/static/agent-skill-links.test.ts`).

### Model evals

1. Copy `.env.example` to `.env` at the repo root and set `EVAL_SKILLS_LLM_BASE_URL`, `EVAL_SKILLS_LLM_API_KEY` and `EVAL_SKILLS_LLM_MODEL` for an OpenAI-compatible endpoint. Variables set in the shell take precedence.
2. Start the dev containers (if not already running) and run a suite, or all three layers in order:

   ```bash
   moon run scripts:compose-up                          # starts site + promptfoo viewer
   moon run scripts:compose-eval -- static
   moon run scripts:compose-eval -- eval-trigger
   moon run scripts:compose-eval -- eval-task
   moon run scripts:compose-eval                        # runs static -> eval-trigger -> eval-task
   ```

   If `eval-skills` is already running from `scripts:compose-up`, `scripts:compose-eval` reuses it via `docker compose exec`; otherwise it runs a one-shot container (`docker compose run --rm`). If `EVAL_SKILLS_LLM_BASE_URL` points to `localhost`, `127.0.0.1`, or `[::1]`, `scripts:compose-eval` rewrites the host to `host.docker.internal` for container networking (the local LLM server on the host must listen on `0.0.0.0`, not strictly `127.0.0.1`).

3. Read the summary in the terminal, open `apps/eval-skills/target/promptfoo/<suite>/report.html` (latest run only), or open the promptfoo viewer with every past run at `https://eval-skills.main.aio.localhost` (`https://eval-skills.<worktree>.aio.localhost` in a linked worktree). The viewer is served by `moon run scripts:compose-up` via the Caddy `gateway` and the host [portless](https://portless.sh) proxy running with `--wildcard` (`yarn portless service install --wildcard` once, or `yarn portless proxy start --wildcard`).

A suite fails below a 90% pass rate (`PROMPTFOO_PASS_RATE_THRESHOLD`). Pass promptfoo flags after `--`, for example:

```bash
moon run scripts:compose-eval -- eval-task -- --filter-pattern "Quick Link"
```

### Adding a case

- Trigger: add an entry to `apps/eval-skills/trigger/tests/<skill>.yaml` with `fixture`, `task`, and a `loadsSkill` or `neverLoads` assertion. Near-misses (requests that look related but shouldn't load the skill) are as valuable as matches.
- Task: add an entry to `apps/eval-skills/task/tests/<skill>.yaml` with `skill: <skill>`, a `fixture` and a `task`. Assert on the final files and calls with the functions in `apps/eval-skills/src/assertions.ts`, and use `llm-rubric` with `transform: file://../src/assertions.ts:replyAndChanges` for qualities rules can't check.
- If the agent needs a file, command output or HTTP response that doesn't exist yet, add it to the fixture in `apps/eval-skills/src/fixtures.ts`.

## Related

- [Skill evals](../how-it-works/eval-skills.md)
