# STRIKER 5 — Phase 1 foundation

Original fictional 5v5 football universe. This repository is a Phase 1 foundation, not yet a complete online game. The architecture separates the web client, shared game rules and persistent data so later phases can add simulation and multiplayer without coupling them to menu components.

## Stack
- Next.js 15, React 19 and TypeScript for the responsive web shell.
- Three.js dependency reserved for the 3D match client (Phase 2).
- Shared `@striker5/game-core` package for deterministic, server-reusable rules and validation.
- PostgreSQL + Prisma for accounts, football data, competitions, matches and progression.
- Redis service reserved for presence, queues and matchmaking (Phase 3/4).
- Docker Compose for local infrastructure.

## Requirements
- Node.js 20.11+; pnpm 9+
- Docker Desktop or Docker Engine

## Run locally
```bash
pnpm install
cp .env.example .env
 docker compose -f infra/docker-compose.yml up -d
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```
Open http://localhost:3000.

The Phase 1 seed creates 3 fictional countries, 5 leagues, 100 clubs and 2,300 fictional players (23 per club). Re-running the seed is safe: it uses stable IDs and upserts.

## Tests and checks
```bash
pnpm test
pnpm build
```

## Authentication status
The user/account schema and environment contract are present. OAuth/email provider configuration and production session flows are intentionally not activated until provider credentials and callback URLs are supplied. Do not deploy with the sample secrets.

## Data/IP policy
All seed names, clubs, leagues and players are fictional. `licensedData`, `badgeUrl` and `imageUrl` fields plus `DataImportJob` establish the data provenance and asset-import foundation. Only import real-world football data and media when the relevant licence permits it.

## Planned service boundaries
- `apps/web`: menus, profile, squad builder and game canvas.
- `packages/game-core`: pure rules, attributes, lineups and shared simulation contracts.
- `packages/db`: Prisma schema and seed/import jobs.
- Future `apps/game-server`: Colyseus authoritative rooms and server-owned simulation.
- Future `apps/api`: authenticated API, validation, rate limiting and admin endpoints.

## Phase 1 scope
Included: responsive home hub, fictional clubs showcase, match mode selection UI, database schema, repeatable seed data, Docker services and critical shared-rule tests.
Not included yet: live authentication, actual matches, online rooms, matchmaking, voice, payment/store transactions or deployed infrastructure. Those are later phases and require provider credentials/hosting decisions.
