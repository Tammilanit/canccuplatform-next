# Contributing

Welcome. The rules for people and AI tools alike are in [AGENTS.md](AGENTS.md); this page gets your machine ready.

## 1. Get the code
- **Write access:** clone the repo and work in a branch `<n>-short-name`.
- **Everyone else:** fork, clone your fork, branch the same way, and open the PR from your fork. A maintainer approves the first CI run for forks and first-time contributors.

Pick an issue labelled `ready`, assign yourself (or comment "I'll take this"), and open a draft PR early.

## 2. Your computer
You need git and Docker with Compose.
- **Linux:** Docker Engine with the Compose plugin.
- **Windows:** WSL2 with a Linux distribution and Docker (Docker Desktop with the WSL2 backend, or Docker Engine inside WSL). Clone **inside WSL** (e.g. `~/code`), not under `C:`, or file access is slow. Give WSL 6–8 GB of memory in `%UserProfile%\.wslconfig`:
  ```ini
  [wsl2]
  memory=8GB
  ```
  then run `wsl --shutdown` and start it again.
- **macOS:** Docker Desktop.

## 3. Run the demo event
Run `setup/install`: it checks Docker, writes `deploy/.env` and starts the whole platform with one Docker Compose command (`docker compose -f deploy/compose.yml up -d`). `http://localhost/api/hello/health` answers when it is up. A host reachable from outside uses `sudo setup/install --boot` instead, which puts the firewall in place first (see [setup/README.md](setup/README.md)). The demo event (`events/demo/`) becomes the demo tenant once the tenants module lands.

Each module's README names its own check command (lint, types, unit tests); run it for every module you touch before asking for review.

## 4. Cast and other LAN features
Devices on your LAN cannot easily reach containers inside WSL or on a Mac. Test Cast and anything else that needs other devices on the shared test VM, which runs main: merge your work first, then try it there.

## 5. Merging
You never merge by hand. Run the checks, then mark your PR ready. Every PR then gets an independent review by a reviewer that did not write it (in Claude Code, a fresh session running `/code-review` at an effort set by the PR's risk (`medium` for low and normal, `high` for high risk); the step's deep review is the full one, at `high`). The reviewer posts as the reviewer account (repo variable `REVIEWER_LOGIN`) and ends its PR comment with `Review verdict: <pass|changes|manual — reason> <head sha>`. Never post a verdict line yourself; the gate ignores it.
- On `changes`, fix the findings once and push; a narrow fix-check gives the verdict for the new head.
- On `pass`, the dispatcher (maintainer tooling) or a maintainer enables auto-merge, and GitHub merges the PR when CI and the `review-gate` check are green. You never enable auto-merge yourself.
- Any push voids the verdict, so ask for a new review after it.

A maintainer accepts only high-risk PRs (breaking contract changes, destructive migrations, `.github/`, `setup/`, agent config, and code or config for security, sign-in, rights, sessions, secrets, tenancy/RLS, money or personal data), plan-tier plans and step briefs (the verdict `manual`). A contract doc that only adds is normal risk; the maintainer reviews the step's PRs that changed `contracts/` together at the checkpoint. For fork and first-time PRs a maintainer approves the CI run and arranges the review. See AGENTS.md, Merge rules.
