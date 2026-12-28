# Folder Structure

- `apps/`: Contains all the applications that are developed.
  - `site/`: My personal website.
    - `content/handbook/`: The website's handbook, one folder per section (`concepts/`, `how-tos/`, `how-it-works/`). Each MDX file becomes a page at `/handbook/<section>/<file>`.
  - `eval-skills/`: Local evals for the agent skills in `skills/`: static checks, skill triggering and task quality, run with promptfoo against an OpenAI-compatible model. See [Skill evals](eval-skills.md).
- `libs/`: Contains all the libraries that are used in the `apps` or `libs`.
- `skills/`: Agent skills developed in this repo, one folder per skill. `.agents/skills/` links to them (except `vietqr-quick-link`, kept standalone).
- `etc/`: Contains everything else grouped by `type`.
  - `docker/`: Docker Compose setup for local development. `moon run scripts:compose-up` starts a single inline Caddy `gateway` (`caddy:2-alpine`) alongside `site` and `eval-skills` (promptfoo viewer) in the background against the checkout, with dependencies and caches in isolated Docker volumes, and prints their URLs and logs command. Only `gateway` publishes a Docker-assigned loopback port (`127.0.0.1::80`); app services stay on the internal Compose network so restarting or rebuilding an app never changes any host port. `compose-up` aliases `<worktree>.aio` (`main.aio` in the main checkout, `<folder>.aio` in a linked worktree) to `gateway` port 80, and the host [portless](https://portless.sh) proxy running with `--wildcard` (`yarn portless service install --wildcard` or `yarn portless proxy start --wildcard`) forwards `https://<service>.<worktree>.aio.localhost` (`site`, `eval-skills`) to it while exact host routes still take precedence if ever used. Each linked worktree gets its own compose project (`aio-main`, `aio-<folder>`). `moon run scripts:compose-eval` runs `eval-skills` tasks inside the `eval-skills` container (rewriting loopback `EVAL_SKILLS_LLM_BASE_URL` to `host.docker.internal`). `moon run scripts:compose-down` removes the `<worktree>.aio` route and stops the containers. Copy `etc/docker/.env.example` to `etc/docker/.env` to override the worktree name or the container UID/GID. Tool versions come from `.prototools`.
  - `workflow-runtime/`: Provide runtime and utils to run `etc/scripts/workflows/`.
  - `scripts/`
    - `utils/`: Contains utility modules for reuse in other scripts.
    - `moon-tasks/`: Scripts behind the `scripts` project's moon tasks, including `compose-up.ts`, `compose-down.ts`, and `compose-eval.ts`.
    - `actions/`: Contains scripts that perform small tasks should be able to run independently. Requires `tsx` to be installed
    - `workflows/`: Contains scripts that run a series of `actions` inside `workflow-runtime`
