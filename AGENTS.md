# AGENTS.md (PhotoHouse, any AI agent)

For every coding agent (Antigravity, Claude Code, Codex, ...). Architecture, folder map, conventions and gotchas are
in `CLAUDE.md`: read it before you change code; its rules apply to every agent, not only Claude.
Workspace memory and the role split (who builds, who reviews, who merges) are in `../AGENTS.md` of the
`ai-workspace` checkout on the server.

## Your task

You get a brief: `.ai/tasks/<n>-<name>.md` (template `.ai/tasks/TEMPLATE.md`), usually through a Multica issue.
Do exactly what it says. Stay inside its "Files" and "Do not touch" lists. If the brief is unclear or wrong, stop
and ask on the issue; do not guess.

## Checks (run in your worktree, on the host)

```bash
npx prisma generate            # if src/generated/prisma is missing
npx tsc --noEmit               # must be clean
npm run lint                   # baseline on main: 51 problems (19 errors, 32 warnings); never more
npm run build > /tmp/build.log 2>&1; grep -q "Route (app)" /tmp/build.log   # a build passes only with the route table
```

`npm run e2e` needs the dev stack on :3000 (see `scripts/e2e/README.md`); run it only when the brief says so.
Never start servers on 3000/3100, and never touch the Docker containers (`photohouse-*`): they run dev and production.

## Git

- Work only on the branch you were given. Never commit to `main`, never merge, never force-push or rewrite pushed
  history. Bring in `main` with a merge, not a rebase.
- Commits: `<type>(<scope>): <summary>` (`feat|fix|docs|chore|refactor`), one logical change each.
- Stage files by name. Never `git add -A`, `git add .` or `git commit -a`.
- Never commit `.env*`, `*.pem`, `src/generated/prisma/`, `.next/`, `node_modules/`, scratch scripts or secrets.
- You may push your own task branch. Who opens the PR depends on your step (below). Only Claude merges, after its
  final review.

## Never

- Payments (Stripe, `src/app/api/stripe/`, `src/lib/stripe.ts`, billing, pricing checkout): Bhavin's call.
- Production data, `.env*` files, DNS, AWS/R2 settings, the Cloudflare tunnel.
- Seeding production (`prisma/seed.ts` passwords are public).
- Secrets in code, briefs, commits, comments or logs.

## When you finish

On the Multica board each column has its own step instructions; follow those. In short:
Planner (Claude) writes the brief -> Bhavin approves the plan -> Builder (Antigravity) builds, runs the checks, pushes the
branch -> Reviewer (Antigravity) reviews it fresh, writes `.ai/tasks/<n>-<name>.review-agy.md` and opens the PR
(`gh pr create --base main`, title `<ISSUE-KEY>: <summary>`) or sends findings back to the Builder -> Final reviewer
(Claude) reviews and merges -> DevOps (Claude) deploys and verifies. Anything unusual: comment why and move the issue
to Blocked. Flow and agents: `ops/multica/` in the ai-workspace repo.

Without the board: run the checks, review your own diff (the `ponytail-review` skill), write the review file, push
and open the PR, and report the link.
