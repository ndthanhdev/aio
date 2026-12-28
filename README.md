[![Release Dev](https://github.com/ndthanhdev/aio/actions/workflows/release-dev.yml/badge.svg)](https://github.com/ndthanhdev/aio/actions/workflows/release-dev.yml)
[![Release Stg](https://github.com/ndthanhdev/aio/actions/workflows/release-stg.yml/badge.svg)](https://github.com/ndthanhdev/aio/actions/workflows/release-stg.yml)
[![Release Prod](https://github.com/ndthanhdev/aio/actions/workflows/release-prod.yml/badge.svg)](https://github.com/ndthanhdev/aio/actions/workflows/release-prod.yml)

Welcome to my personal website repository! This repository contains the source code and content for my personal website, where I share posts on tech and life and experiment with various technologies.

- [Website URL](#website-url)
- [Technologies Used](#technologies-used)
- [Getting Started](#getting-started)

## Website URL

Visit [https://ndthanhdev.github.io](https://ndthanhdev.github.io) to see the website live. Other environments are also available:

- [Staging](https://stg-n8v.github.io/)
- [Development](https://dev-n8v.github.io/)

## Technologies Used

- **Frontend**: TypeScript, React, Gatsby, EmotionJS, MDX
- **Hosting**: GitHub Pages
- **Tools**: ESLint, Prettier, Dagger, MoonRepo

## Getting Started

1. Install [proto](https://moonrepo.dev/docs/proto/install)
2. Clone this repository
3. Inside the repo, run `proto use` to lift up the development environment
4. Start the [portless](https://portless.sh) proxy once with `--wildcard`: `yarn portless service install --wildcard` (or `yarn portless proxy start --wildcard`)
5. Run `moon run scripts:compose-up` to start the Caddy `gateway` (`https://main.aio.localhost`), `site` (`https://site.main.aio.localhost`), and the `eval-skills` viewer (`https://eval-skills.main.aio.localhost`) in Docker in the background. Run skill evals in Docker with `moon run scripts:compose-eval`, and stop everything with `moon run scripts:compose-down`.
6. Visit [docs](./docs) for more information
