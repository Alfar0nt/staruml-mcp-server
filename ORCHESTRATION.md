# ORCHESTRATION.md

Rules for multi-agent orchestration inside **Herdr** sessions on **Windows 11 (WSL Debian)**.

## 1. Pre-Flight Setup
1. Read and follow `AGENTS.md` (including WSL Linux `node`/`npm` verification via `command -v`, local skill paths in `./agents/skills/`, browser testing tools, Git commit/push restrictions, and role boundaries).
2. Load and read the **Herdr** skill (`./agents/skills/herdr/SKILL.md` / `https://github.com/herdrdev/herdr/blob/v0.9.5/skills/herdr/SKILL.md`) to understand session/panel orchestration in Herdr.
3. Inspect existing project state in `.ai/`:
   - `.ai/PRD.md`
   - `.ai/TRD.md`
   - `.ai/APP-FLOW.md`
   - `.ai/DESIGN.md`
   - `.ai/IMPLEMENTATION-PLAN.md`
   - `.ai/STATUS.md` (if present)

## 2. Confirm Worker Count Before Planning Execution
- Before finalizing parallel execution across multiple agents, **ask the user how many worker agents** should be used for the session (and confirm scope/ambiguities if any).
- Wait for the user's confirmation before dispatching parallel work.

## 3. Plan Structure, Agent Blocks & Definition of Done (DoD)
- The **Planner Agent** writes a complete, parallel-ready plan in `.ai/IMPLEMENTATION-PLAN.md`.
- Split work into independent tasks with clear **scope / file or module ownership** so parallel workers do not overwrite each other's changes.
- Create/prepare a **dedicated section/block for each assigned worker agent** in `.ai/IMPLEMENTATION-PLAN.md` and `.ai/STATUS.md` (for example, `## Worker 1`, `## Worker 2`, etc.) so ownership and status reporting stay isolated.
- Every task in `.ai/IMPLEMENTATION-PLAN.md` must include an explicit **Definition of Done (DoD)** (including required build/lint checks, **Playwright MCP** flow verification, and **Brave DevTools** debugging/audit checks where applicable).

## 4. Pre-Execution Critique & Plan Revision Loop
1. Before full implementation/delegation, **fire a briefing prompt to all worker agents** presenting the draft plan from `.ai/IMPLEMENTATION-PLAN.md` and their respective assigned blocks.
2. Ask worker agents for **critique, technical feedback, edge cases, and suggestions** on the plan.
3. Review the workers' feedback together with the **user and Planner Agent**.
4. Revise `.ai/IMPLEMENTATION-PLAN.md` (and per-agent blocks) if needed before dispatching execution tasks.

## 5. Git Worktree Isolation for Parallel Workers
- For parallel execution across multiple workers, the **Planner Agent** creates an isolated **Git worktree** and dedicated branch for each worker (e.g., `git worktree add ../wt-worker-1 -b worker/1-<task>`) so workers never collide on files, builds, or checkouts.
- Keep in mind that repositories under `/mnt/c/` or `/mnt/d/` can have slower Git/file I/O in WSL than native Linux paths (`~`), so factor build/test speed into task sizing and keep workers strictly within their assigned worktree path.
- Ensure required local/untracked setup files are prepared in each worktree before starting work, and workers must **never** run `git commit` or `git push` automatically unless explicitly instructed by the user.

## 6. Execution, Scoped Status Tracking & Periodic Polling
1. Dispatch scoped implementation tasks to each worker agent in Herdr, specifying its exact worktree path, assigned block, and DoD.
2. **Planner Agent is allowed to poll / check status periodically** after firing prompts to monitor progress without requiring manual checking by the user. Keep polling intervals sensible rather than spamming tight loops.
3. Each worker agent updates only its own assigned status block (in `.ai/STATUS.md` when working in a shared directory, or via its assigned block report in its worktree/session output without touching `.ai/IMPLEMENTATION-PLAN.md`, `docs/*`, or `README.md`) so the Planner can consolidate progress cleanly without merge conflicts.

## 7. Local Integration, Verification, Checklist & Cleanup
- Once a worker completes its task, the **Planner Agent** reviews the worker's branch, merges it into the target local integration branch, and verifies the **Definition of Done (DoD)** (running build/tests, **Playwright MCP** flow checks, and **Brave DevTools** audits as defined in the plan).
- Do **not** automatically `git commit` or `git push` to GitHub without explicit user instruction.
- A task in `.ai/IMPLEMENTATION-PLAN.md` may only be checked off (`[x]`) **after its DoD is met and verified** on the integrated branch.
- **Only the Planner Agent** checks off completed items in `.ai/IMPLEMENTATION-PLAN.md` and updates project documentation / `README.md`.
- Remove completed Git worktrees (`git worktree remove <path>`) and delete merged temporary worker branches (`git branch -d <branch>`) after verification.
- Record any orchestration failures, WSL/Windows path or `PATH` issues, merge conflicts, or recurring bugs in `LESSONS.md`.