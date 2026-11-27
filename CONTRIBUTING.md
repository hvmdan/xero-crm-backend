# Contributing to Xero CRM

Thanks for helping improve a dependable, maintainable CRM. This project has two repositories: this backend and `../crm-frontend`. Clone both side by side.

## Development setup

1. Install Node.js >= 20, npm >= 10, PostgreSQL 16+ and Redis 6.2+.
2. In each repository, copy `.env.example` to `.env` and set local values. Never commit `.env`.
3. Backend: `npm ci`, `npm run prisma:generate`, `npm run prisma:migrate:deploy`.
4. Start API with `npm run start:dev` and worker with `npm run start:worker:dev` in separate terminals.
5. Frontend: `npm ci` and `npm run dev`.
6. Read [docs/INSTALLATION.md](docs/INSTALLATION.md) for cross-platform commands.

## Branching

Use short-lived branches from `master`, for example `fix/webhook-replay` or `docs/installation-linux`. Do not rewrite shared history or force-push.

## Code style

- Follow existing TypeScript/NestJS and React conventions; do not reformat unrelated files.
- Keep DTO validation explicit and tenant scoping in services.
- Prefer additive, documented API changes.
- Add or update tests for every behavioral change.

## Testing requirements

Before opening a pull request, run:

```bash
# backend
npm test -- --runInBand
npm run build
npx prisma validate
npm audit --audit-level=moderate

# frontend
npm run typecheck
npm run build
npm audit --audit-level=moderate
```

E2E and live smoke scripts require disposable local data only; see `LOCAL_SETUP.md`.

## Pull requests

Describe the problem, the change, testing performed and any security implications. Link related issues. Include screenshots only for genuine UI changes. Do not include secrets, real customer data or generated artifacts.

## Bug reports

Use the bug report issue template. Include versions, OS, reproduction steps, expected/actual behavior and sanitized logs. For security vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Feature proposals

Open a feature request describing the user problem, evidence that it affects core CRM workflows, proposed scope and maintenance cost. Avoid unrelated features, AI, accounting, inventory or ERP proposals.

## License and attribution

Contributions are accepted under the project MIT License; ownership information is a documented placeholder pending confirmation. Third-party dependencies remain under their own licenses.
