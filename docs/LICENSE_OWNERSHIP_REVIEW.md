# MIT license ownership review

**Status: CONFIRMED BY PROJECT OWNER (2026-12-01).** The project owner supplied the copyright holder and year.

## Current license text

Both `LICENSE` files contain the complete, standard MIT license text. The copyright line is:

`Copyright (c) 2026 hvmdan1`

The placeholder has been replaced per owner confirmation.

## Evidence reviewed

- Git authors in both repositories: one author identity appears in history (`hvmdan1 <hvmdan1@gmail.com>`). Git author metadata is not proof of legal ownership.
- `package.json`: backend `license` was `UNLICENSED` and frontend had no `license` field before this review; both are now set to `MIT` for metadata consistency, without naming a holder.
- Tracked source files contain no separate copyright headers or third-party copyright notices.
- Application source appears original for this project; dependencies are installed from npm and are not tracked. A line-by-line third-party provenance audit was not performed.
- No contributorLicense agreement, assignment document, or ownership statement was found in the repositories.

## Uncertainties

- The legal owner of the original code has not been verified.
- Contributions from other people cannot be ruled out solely from Git author metadata.
- Any adapted third-party snippets would need separate attribution; none were identified in tracked files during this review.
- The placeholder must not be published as if it were a confirmed legal notice.

## Resolution

The project owner confirmed the copyright holder (`hvmdan1`) and year (2026) and directed that the placeholder be replaced in both `LICENSE` files. The owner accepts responsibility for the licensing of the published source.
