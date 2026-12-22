# CAHAYA BOUTIQUE POS — Core Development 0.1.0
Master Blueprint V2.0. This is a development-only schema foundation, not a POS service.
- Node 24 / node:sqlite; no third-party dependencies.
- From project root: `cd backend`, `npm test`, `npm run db:migrate`.
- Database path: database/data/cahaya-dev.sqlite. No credentials or initial accounts.
- Four role definitions; access permissions are deliberately unassigned pending implementation.
- Audit triggers prevent application-level update or delete; not protection against a direct database administrator.
- Sync queue is storage only. No network sync worker, API, authentication, inventory, sales, backup or production deploy yet.
- WAL + full synchronous + foreign keys; timestamp values supplied by application in UTC. Migration checksums use normalized CRLF.
- Migrations must not be edited once applied. Back up before any future schema changes.
- The remaining business requirements and proposed parameters in the Master Blueprint must be finalized before their modules are implemented.
