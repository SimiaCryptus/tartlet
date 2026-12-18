# Contributing to Tartlet

## Prerequisites

- **Node.js >= 22.0.0**
- **pnpm 9.12.x** (`packageManager` in `package.json`)

## Local Workflow

```bash
pnpm install
pnpm run format      # Format all files with Prettier
pnpm run check       # Run full fail-at-end quality gate
```

## Quality Gates

Every pull request must pass `pnpm run check` with zero warnings:

- **Formatting**: Prettier 3 (`pnpm run format:check`)
- **Linting**: ESLint 9 (`--max-warnings=0`, including `eslint-plugin-security`)
- **Type Safety**: `tsc -p tsconfig.core.json --noEmit` (DOM-free core) and `tsc -p tsconfig.json --noEmit`
- **Testing & Coverage**: Vitest unit + `fast-check` property tests (`pnpm run coverage`)
- **Build**: DOM-free core verification and `pnpm -r --filter "./apps/*" build`

## Architecture Guidelines

- Keep core language, IR, timing, and checking packages (`@tartlet/time`, `@tartlet/ir`, `@tartlet/registry`, `@tartlet/check`, `@tartlet/core`) completely DOM-free and deterministic.
- Never use `eval` or `new Function` in parsing or evaluation.
- Return structured diagnostics rather than swallowing errors into logs.
