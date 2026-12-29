# Baseline Arena — Database Operations Guide

**Author:** Infrastructure & Backend Engineering  
**Scope:** PostgreSQL Architecture, Local Container Setup, Prisma ORM, Migrations, Operations, and Production Deployments (Coolify / Self-Managed VM / Deployka)  
**Database Target:** PostgreSQL 18.x (Alpine)  

---

## 1. Architecture Overview

PostgreSQL is treated strictly as **external runtime infrastructure**, not as repository-managed application code.

### Architectural Principles
- **Separation of Concerns**: The application codebase contains only the Prisma schema, canonical migrations, and data access logic. It does not manage container lifecycles or host orchestration.
- **External Runtime**: Local development uses an existing operator-managed PostgreSQL container bound to the loopback interface (`127.0.0.1:5432`) with persistent storage.
- **Standardized Connectivity**: All runtime environments connect via the canonical `DATABASE_URL` environment variable.
- **No Repository Infrastructure Artifacts**: No `docker-compose.yml`, root `.env`, or root `.env.example` files exist in the application root for the database.
- **Target Parity**: The local PostgreSQL 18 instance mirrors the future production topology where PostgreSQL runs as an independent database resource alongside the API service.

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Host Machine / Production VM                                            │
│                                                                         │
│   ┌───────────────────────────┐         ┌───────────────────────────┐   │
│   │ Node.js / Express API     │         │ PostgreSQL 18.x Container │   │
│   │ (Prisma Client + PG)      │────────►│ (postgres:18.x-alpine)    │   │
│   │                           │ DATABASE│                           │   │
│   └───────────────────────────┘   _URL  └─────────────┬─────────────┘   │
│                                                       │                 │
│                                                       ▼                 │
│                                         ┌───────────────────────────┐   │
│                                         │ Persistent Named Volume   │   │
│                                         │ (mount: /var/lib/postgres)│   │
│                                         └───────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Local Development Database

The approved local development target is the existing `pickleball_razorpay_dev` database on the loopback PostgreSQL instance. Verify the current container, port, database identity and `server/.env.local` target before any database operation. Preserve the existing connection and PostgreSQL objects outside the application scope.

The completed baseline reset used the existing instance and database. Database-backed application tests use an explicitly approved scratch schema in that database, with synthetic records and a restricted login. Future migration authoring may use a shadow database as described in the migration workflow below.

Use the existing operator-managed container lifecycle and storage. The normal application must have a usable PostgreSQL connection.

---

## 3. Prisma & Database Configuration

### Database URL Specification
For local development, the backend and Prisma read missing database configuration from the ignored `server/.env.local`:
```ini
DATABASE_URL=postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@localhost:5432/pickleball_razorpay_dev?sslmode=disable
```

Both use the shared [backend loader](../../server/src/config/load-environment.js). Explicit process variables take precedence. If backend `NODE_ENV` is unset or `development`, the loader reads the local file relative to the server package. In `test`, `staging`, and `production` it skips the local file. Prisma 7 obtains its datasource from `prisma.config.ts`, which invokes that loader. Client generation and schema validation do not require a database connection. Migration and seed commands require the intended target connection.

For staging and production, set the backend `NODE_ENV` and `DATABASE_URL` in the deployment platform or secret manager before running either migrations or the API. Use a distinct database connection and credentials for each deployment. Keep `NODE_ENV` and the other deployment variables consistent between migration, initialization and API processes. Install development dependencies for release build and migration stages with `npm ci --include=dev`, because npm otherwise omits them by default in production and Prisma CLI is a development dependency.

### Connection Adapter & SSL/TLS Architecture (`server/src/lib/prisma.js`)
The API uses Prisma ORM 7 with the `@prisma/adapter-pg` driver delegating to `pg` (node-postgres v8.21.0):

#### 1. Security Distinctions
- **Transport Encryption**: Ensures that network traffic between Node.js and PostgreSQL is encrypted via TLS. Eavesdroppers cannot read plaintext queries or payloads.
- **Certificate Validation**: Verifies that the server certificate is cryptographically valid and signed by a trusted Certificate Authority (CA). Protects against untrusted certificates and MITM attacks.
- **CA Trust**: Confirms that the issuing CA chains up to a recognized authority (either Node.js's built-in Mozilla CA trust store or an explicit CA file).
- **Hostname Verification**: Confirms that the host name in the connection string matches the Common Name (CN) or Subject Alternative Name (SAN) in the certificate.

#### 2. Supported PostgreSQL `sslmode` Values in Connection Strings
- `?sslmode=disable`: Disables TLS entirely. Standard for local development (`127.0.0.1:5432`) and private Coolify internal Docker bridge networks where traffic never leaves the host kernel.
- `?sslmode=verify-full`: **Recommended for public/cloud databases** (AWS RDS, Neon, Supabase, external VMs). Requires TLS, validates the server certificate against trusted CAs, and verifies that the hostname matches the certificate SAN/CN.
- `?sslmode=verify-ca`: Requires TLS and validates the server certificate against the trusted CA, but skips hostname matching (useful for internal container hostnames or IP addresses that do not match the certificate's SAN).
- `?sslmode=require`: In libpq C semantics, this requires TLS but does **NOT** verify CA or hostname unless a root cert is provided. In node-postgres v8.x, `require` was treated as an alias for `verify-full` (with a deprecation warning preparing for libpq alignment in v9.0). To ensure unambiguous security across all drivers, use `verify-full` or `verify-ca` rather than bare `require`.
- `?sslmode=no-verify`: Enables TLS encryption but explicitly disables certificate validation (`rejectUnauthorized: false`). **Only** used when connecting to private, self-signed databases where a CA cannot be distributed, and NEVER used as a global default in application code.

#### 3. Custom / Private CA Trust (e.g. Self-Signed or Internal CAs)
If a database uses a private or internal CA, trust is established without compromising security:
- **Option 1 (Connection String)**: `?sslmode=verify-full&sslrootcert=/path/to/ca.crt` (or `sslmode=verify-ca` if hostname does not match).
- **Option 2 (Runtime Environment)**: Pass `NODE_EXTRA_CA_CERTS=/path/to/ca.crt` to the Node.js process, which automatically injects the certificate into Node's root CA store.

#### 4. Clean Application Code
`server/src/lib/prisma.js` contains zero hardcoded `rejectUnauthorized: false` bypasses and zero brittle hostname heuristics (`localhost`, `db`, `postgres`). SSL policy is driven strictly by the environment's `DATABASE_URL`.

### Prisma Schema (`server/prisma/schema.prisma`)
- Datasource provider: `postgresql`
- Generator: `prisma-client-js` targeting `@prisma/client`.
- Engine type: Driver adapter (`@prisma/adapter-pg`).

---

## 4. Database migrations and initialization

The starting migration is a single consolidated baseline that includes all application models, enums, indexes, foreign keys, SQL checks, both active booking protections, payment/coupon/refund integrity constraints and extension requirements.

The baseline at `server/prisma/migrations/20261220120000_baseline/migration.sql` was verified against the historical migration chain in a restricted scratch schema and successfully applied to `pickleball_razorpay_dev` following the approved in-place reset. The existing development database is initialized and ready for normal forward migrations.

### Initial database setup

1. Verify that `DATABASE_URL` targets the intended existing database and schema. For a first installation, use an empty application schema.
2. Apply the committed migrations with `npm run db:deploy` and generate Prisma Client with `npm run db:generate` from the repository root.
3. For initial launch configuration, set the designated private `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` and run `npm run db:seed`. The seed creates required launch configuration and the first administrator atomically when every application table is empty.
4. A repeat seed validates existing data and reports discrepancies without application data writes. Missing data and changed grants, prices, schedules, venue, reward or identity configuration need separately authorized repair through current operator workflows.
5. Confirm the migration ledger, schema integrity, seed expectations and readiness before starting the normal app.

### Development and production migration workflows

| Root command | Server-directory equivalent | Purpose |
| --- | --- | --- |
| `npm run db:migrate` | `npm run prisma:migrate` | Run `prisma migrate dev` to author migrations and apply them during local development |
| `npm run db:deploy` | `npm run prisma:deploy` | Run `prisma migrate deploy` to apply pending migration files in development, staging or production |
| `npm run db:generate` | `npm run prisma:generate` | Regenerate Prisma Client from the current schema |

**Authoring a development migration**

1. Verify the local `DATABASE_URL` and bring the local database up to date with committed migrations. Update `server/prisma/schema.prisma` for the required change.
2. Once shadow database use is permitted for that development task, draft the next migration from the repository root:

   ```bash
   npm run db:migrate -- --name add_feature --create-only
   ```

3. Review the generated SQL for data preservation, backfills, locking, and PostgreSQL-specific integrity protections such as checks, partial indexes and exclusion constraints. Amend the SQL as necessary before its first application.
4. Apply the reviewed migration locally with `npm run db:deploy`, run `npm run db:generate`, and verify the affected functionality.
5. Commit the updated schema and new timestamped migration directory together. Keep previously applied migration files, including the baseline, immutable.

Running `npm run db:migrate -- --name add_feature` without `--create-only` generates and applies the new migration interactively. Both forms require a shadow database. Prisma normally creates and removes a temporary shadow database automatically, or can use a separately configured development shadow database. Even `--create-only` may encounter a reset prompt when drift is detected. Stop and investigate unexpected drift or reset requests before proceeding. The restored script is available for future development, and the completed reset created no shadow database. [Prisma migrate dev](https://www.prisma.io/docs/cli/v7/migrate/dev), [shadow database behavior](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database).

If shadow database creation is unavailable or prohibited for a particular task, draft SQL with `prisma migrate diff --from-schema <previous_schema> --to-schema <updated_schema> --script` and review it before placing it in a new migration directory. Account explicitly for database features Prisma cannot represent. [Prisma migrate diff](https://www.prisma.io/docs/cli/v7/migrate/diff).

**Applying migrations in staging and production**

The positive base-price migration replaces the non-negative check with a validated range of ₹0.01 through ₹99,999,999.99. Before deployment, inspect `base_prices` for amounts outside that range and resolve each invalid rate with the venue operator. The migration does not change amounts. A repeat seed reports edited launch rates without resetting them.

The admin revision migration adds `updated_at` to existing schedule exceptions, pricing rules and coupons and initializes their timestamps. Apply it before starting the matching API and web release. Schedule, pricing and reward edits use the revision returned by their latest read. See [ADR-017](../adrs/ADR-017-admin-workflows.md).

Run `npm run db:deploy` from the repository root (or `npm run prisma:deploy` from `server/`) as a coordinated release or CI/CD step, using the intended deployment database connection. The command applies pending committed migrations in order, records their results in the Prisma migration ledger, and requires no shadow database. Provision the intended target database in advance and verify the connection, because Prisma can create a missing target database. Generate Prisma Client separately during the build, and run the seed separately when first-time initialization is required. Use the development migration command exclusively in development. [Prisma migrate deploy](https://www.prisma.io/docs/cli/v7/migrate/deploy).

### Database-backed test isolation

Tests receive a separately supplied `TEST_DATABASE_URL` using a restricted login (the existing `pickleball_user` or an explicitly approved temporary `pickleball_<scratch-schema>` login) and an authorized `TEST_DATABASE_SCHEMA` matching `cleanup_verify_*`. Database-backed npm test commands load optional `.env.scratch` followed by committed synthetic `.env.test`; injected process values take precedence over the files, and the later test file controls overlapping file settings. Keep `.env.scratch` limited to the restricted test connection and schema. Every pooled test connection checks actual database name, schema and search path, the login identity, and the absence of privileges to read, write or create application objects in `public`, including column-level grants. The test Prisma adapter is schema-qualified and raw SQL uses the same scratch search path. Create a short-lived restricted role only when explicitly authorized and remove it after testing. Do not widen application grants to bypass the checks. Verify scratch schema ownership, scope and dependencies before teardown. Test data must be synthetic, and real provider credentials must be absent.

The `20261229120000_remove_court_blocks` migration deletes retired ledger entries and their audit events, then removes the obsolete enum values. It rebuilds both slot overlap protections, the customer request-key index and the coupon rejection check against the current enums. Apply it with `npm run db:deploy` before starting the matching API and web build. Use the restricted test schema and synthetic cash, gateway and wallet records for database tests.

## 5. Backup and recovery

For this development reset, use one approved encrypted custom-format PostgreSQL archive stored outside Git, the repository and cloud-synchronized locations. Stream the dump directly into authenticated encryption and avoid plaintext files or staging directories. Restrict storage and decryption access to the owner. Keep the archive for 30 days after the reset and accepted verification, with explicit disposal approval. Keep credentials, archive contents and key material out of command output, logs and documentation.

Verify encrypted-file integrity, authenticated decryption, and archive readability by generating restoration SQL without connecting to a database. A full restore is a separate exercise with explicit authorization and safe isolation. Record which checks actually ran. Do not restore historical records into the clean development baseline. Recovery scope and key access must be documented privately.

## 6. Development migration history

The pre-launch consolidation is complete. Earlier schema evolution is retained in Git. From the consolidated baseline onward, maintain chronological forward migrations in `server/prisma/migrations/` and retain applied migration files.

---

## 7. Coolify Production Deployment

In production, the platform runs on a dedicated Linux VM managed via Coolify.

### Architecture
Coolify manages both the Node.js API application and the PostgreSQL database as distinct resources:
```
Coolify Host VM
  ├── Docker Network (Coolify Internal Bridge)
  │     ├── Pickleball API Container
  │     └── Standalone PostgreSQL 18 Container
  └── Host Volume Storage (/var/lib/docker/volumes/...)
```

### Setup Steps
1. **Create Database Resource**:
   - In Coolify, select **New Resource → Database → PostgreSQL**.
   - Select version: **PostgreSQL 18** (major line).
   - Coolify assigns an internal service hostname and generates strong random credentials.
2. **Persistent Storage**:
   - Coolify mounts host persistent storage to `/var/lib/postgresql`. Do not alter this to `/data`.
3. **Application Connection & SSL Configurations**:
   - **Configuration A (Standard & Recommended — Internal Docker Network)**:
     Because both the API and database containers reside on the same private Docker bridge network inside the VM, port 5432 is not exposed publicly. SSL is disabled internally:
     ```ini
     DATABASE_URL=postgresql://<COOLIFY_PG_USER>:<COOLIFY_PG_PASSWORD>@<COOLIFY_INTERNAL_HOST>:5432/<COOLIFY_PG_DB>?sslmode=disable
     ```
   - **Configuration B (SSL Enabled with Coolify-Generated Certificates)**:
     When SSL is toggled on in Coolify, Coolify generates a self-signed server certificate. Because the internal hostname is a container UUID or local alias rather than a public domain, `verify-full` will fail hostname verification. The correct approaches are:
     * **With CA Validation**: Mount or copy the Coolify CA certificate into the API container and configure:
       `DATABASE_URL=postgresql://...?sslmode=verify-ca&sslrootcert=/certs/coolify-ca.crt` (or set `NODE_EXTRA_CA_CERTS=/certs/coolify-ca.crt`).
     * **Without CA Validation (Internal Only)**: If CA distribution is not feasible on the private network, use `?sslmode=no-verify` in the connection string.
   - Do not expose PostgreSQL port 5432 to the public internet.
4. **Coolify Automated Backups**:
   - Enable Coolify's native PostgreSQL backup feature (under Database Settings → Backups).
   - Configure recurring snapshots (e.g., daily at 02:00 UTC) with S3 or local disk storage retention. Do not rely solely on Docker volume persistence.
5. **Initial Database Setup**:
   - Start the pre-launch Razorpay deployment with an empty database. Apply the current migrations and populate the site with approved production seed data. Keep development recovery archives private and separate from deployed data.
6. **Deployment Command**:
   - Set the application pre-deploy command to apply committed migrations from the `server/` application directory:
     ```bash
     npm run prisma:deploy
     ```
   - For a deployment working from the repository root, use `npm run db:deploy`. Generate Prisma Client during the application build.

---

## 8. Deployka Deployment Architecture

### Platform Capabilities
Deployka is a Platform-as-a-Service (PaaS) designed for hosting web applications, APIs, and bots. It does **not** provide managed, stateful PostgreSQL database clusters.

### Supported Architecture
If Deployka is utilized for hosting the Pickleball application:
1. **API Hosting**: The Node.js Express server is deployed on Deployka.
2. **Database Hosting**: PostgreSQL 18 is hosted externally (e.g., on a dedicated Hetzner/Coolify VM or managed PostgreSQL provider like AWS RDS or Neon).
3. **Configuration**:
   - Configure `DATABASE_URL` in Deployka's environment variable dashboard.
   - Enforce full TLS encryption with certificate and hostname validation (`?sslmode=verify-full`) across the public internet between Deployka and the external database.
   - Restrict database firewall access to Deployka's outbound IP ranges where possible.

---

## 9. Self-Managed VM Deployment (Alternative)

For manual Linux VM deployment (Ubuntu 24.04 LTS / Debian 12):

### 1. Standalone Docker Setup
Run the official PostgreSQL 18 container with a restart policy suitable for production servers (`always` or `unless-stopped`):
```bash
docker run -d \
  --name pickleball_postgres \
  --restart unless-stopped \
  -e POSTGRES_DB=pickleball_prod \
  -e POSTGRES_USER=pickleball_admin \
  -e POSTGRES_PASSWORD=<STRONG_GENERATED_SECRET> \
  -v pickleball_prod_pgdata:/var/lib/postgresql \
  -p 127.0.0.1:5432:5432 \
  --health-cmd "pg_isready -U pickleball_admin -d pickleball_prod" \
  postgres:18.6-alpine
```

### 2. Security & Firewall
- Bind strictly to `127.0.0.1:5432` if the Node.js API runs on the same VM.
- If the database resides on a private VPC network, bind to the private network interface only.
- Configure UFW:
  ```bash
  sudo ufw default deny incoming
  sudo ufw allow 22/tcp
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  sudo ufw enable
  ```
  *(Never open port 5432 publicly).*

### 3. Automated Cron Backups
Set up a daily cron job (`/etc/cron.daily/postgres-backup`):
Use a scheduled authenticated-encryption backup workflow to an owner-approved restricted location. Verify restoration in a separately approved environment and apply the documented retention policy with authorized disposal.

---

## 10. PostgreSQL version maintenance

The current development instance runs PostgreSQL 18.6. Version upgrades are a separate operational task. Verify the actual image, storage, database inventory, extension compatibility, application compatibility and recovery archive before approving any change. Perform minor or major upgrades using an owner-approved maintenance and restore procedure. The current cleanup preserves the existing PostgreSQL instance and database identity.

## 11. Disaster recovery

Inspect the actual database/container/storage identity before recovery. Preserve damaged storage and existing archives until a recovery method and target are approved. A recovery archive must be decrypted only by its authorized owner and restoration requires a separately reviewed compatible schema and application version. Avoid exposing credential material, tokens or financial records in logs and temporary files. The development reset itself does not restore historical business data or provision another PostgreSQL instance.

---

## 12. Troubleshooting Common Issues

| Symptom | Cause | Solution |
| :--- | :--- | :--- |
| `EADDRINUSE 0.0.0.0:5432` | Another container or process owns port 5432 | Check `Get-NetTCPConnection -LocalPort 5432` and the existing instance identity; coordinate any conflicting service change with its owner. |
| `Connection refused 127.0.0.1:5432` | Container is stopped | Inspect the existing owner-managed container with `docker ps` and use its approved lifecycle controls. |
| `SSL connection has been closed unexpectedly` | SSL enforced against non-SSL local server | Ensure `?sslmode=disable` is present in `DATABASE_URL` for local development. |
| `directory "/var/lib/postgresql/data" exists but is not empty` | Mounting volume to deprecated subpath in PG 18+ | Mount persistent volume directly to `/var/lib/postgresql`. |
| `password authentication failed` | Password mismatch between the configured environment and database user | Verify the private connection settings and designated account. Review any credential change separately. |

---

## 13. Security Rules

1. **Zero Secret Commits**: Passwords, API tokens, and credentials must never be committed to Git.
2. **Loopback Only**: Development databases must bind strictly to `127.0.0.1`. Never bind `0.0.0.0:5432` on public or shared machines.
3. **TLS Enforcement**: Production database connections across external networks must require TLS and certificate verification (`sslmode=verify-full` where supported).
4. **Least Privilege**: The application database user must not be a superuser in production. Create an application-specific user owning only the application database.
5. **Clean Repositories**: Infrastructure files, temporary scripts, and `.dump`/`.sql` exports belong outside version control.

---

## 14. Repository Tracking Guidelines

### What Should Be Committed
- `server/prisma/schema.prisma`
- `server/prisma/migrations/**/*.sql`
- `server/prisma/migrations/migration_lock.toml`
- `server/src/lib/prisma.js`
- `server/.env.example`
- `server/.env.test` (synthetic test settings)
- `docs/operations/03-DATABASE-OPERATIONS.md`

### What Must NEVER Be Committed
- `server/.env.local` and any other private environment file, including `.env.scratch`
- Deployment credentials and secret-manager exports
- `/backups/` or any `.sql` / `.dump` data files
- Root `docker-compose.yml` or database infrastructure manifests
