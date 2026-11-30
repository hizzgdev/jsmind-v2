---
description: "This rule provides standards for documentation organization and file naming conventions"
alwaysApply: false
---

# Documentation Rules

When generating documentation, use kebab-case for filenames (e.g., `missing-features.md`).

- Public product docs stay under `docs/`, organized into `architecture/`, `features/`, and `requirements/` (data format and CLI).
- Internal material goes under `team/`, split by reader — `team/conventions/` (rules), `team/development/` (technical docs & plans), `team/operations/` (how-to manuals), `team/automations/` (flows & agent skills). Archived material goes under `team/archive/`. See `team/README.md`.
