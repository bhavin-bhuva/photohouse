# <n>. <Task title>

- Branch: `<fix|feature|docs|chore>/<kebab-name>`
- Builder: Antigravity · Final review and merge: Claude
- Source: <audit item / issue / Bhavin's request>

## Goal
<One or two sentences: what is wrong or missing, and what is true when this is done.>

## Context
<What the builder needs to know: the flow, the functions involved, why it matters. File paths with line numbers.>

## Files
- `src/...` - <what changes here>

## Steps
1. <Concrete step.>
2. <...>

## Do not touch
- <Files, behaviour, or areas outside the task. Payments, prod data and secrets always.>

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)`
- <Task-specific check: a request to try, a query to run, an e2e step.>

## Done when
- <Observable result 1>
- <Observable result 2>
