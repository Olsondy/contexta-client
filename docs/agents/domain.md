# Domain docs

This repository uses a single-context domain documentation layout.

## Consumer rules

- Read root `AGENTS.md` first for project-wide scope, architecture, product, and documentation rules.
- Read root `CONTEXT.md` when it exists and the task touches domain terminology or boundaries.
- Read relevant ADRs in `docs/decisions/` before changing established product or architecture decisions.
- Follow the domain-specific document routing already defined in `AGENTS.md`.
- Treat accepted ADRs and current executable code as the baseline; surface contradictions instead of silently overriding them.

If `CONTEXT.md` does not exist, continue without creating it. The domain-modeling workflow may add it later when the repository needs an explicit domain vocabulary.

## Layout

```text
contexta-client/
├── CONTEXT.md          # Optional root domain model
└── docs/
    └── decisions/      # Accepted ADRs
```
