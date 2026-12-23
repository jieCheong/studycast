# StudyCast 2.0 release checklist

Planning only. Do not push, promote, migrate or change service settings until release approval. Reuse the existing projects, domains, accounts, database, bucket and queue. Never paste credentials into tickets, logs or command arguments.

## Release gates

- Record the current Vercel production deployment, Railway API and worker revisions, domains, build roots, start commands, Git triggers and configuration versions. Confirm these point at the intended StudyCast project. Disable automatic production promotion and hold both Railway services before pushing a release revision. Do not let the frontend or worker update first.
- Include all new application code, shared backend TypeScript sources, lockfiles, Dockerfile and migrations in the reviewed release. Keep all real environment files and evaluation keys out of Git. Confirm that any previously tracked live credentials have already been replaced. No secret changes are part of this plan.
- Vercel uses repository root, Node 22, npm ci with development build dependencies, npm run build and dist. Keep vercel.json for SPA deep links. Set Production VITE_API_URL to the existing public HTTPS Railway API origin without /api or a trailing slash. This is a public build variable. Vite's local proxy does not run on Vercel.
- Railway uses backend/ as the Docker build context. API start command is node dist/index.js with Railway's PORT and /health as the service health check. Worker start command is node dist/worker.js with no HTTP health check. Use the same release revision for both. Confirm an existing worker slot before rollout. npm run worker uses development tools removed from the runtime image.
- Set NODE_ENV=production on both. Keep the same database, private S3 bucket, region and providers. Required backend settings are DATABASE_URL, AWS_REGION, AWS_S3_BUCKET, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and OPENAI_API_KEY. Keep JWT_SECRET on the API unchanged if secure and at least 32 bytes. Worker requires REDIS_URL for the same Redis database and ai-pipeline queue. Keep shared settings if already configured. Use rediss:// for TLS Redis and confirm noeviction. Confirm private S3 read/write permissions and browser GET/HEAD and Range access from the portfolio origin for playback and waveform requests. Do not make objects public or change lifecycle policies.
- Use a direct Neon endpoint for migrations and the worker. The worker holds session advisory locks. A compatible existing pooled endpoint is acceptable for the HTTP API. Runtime DATABASE_URL must omit SSL query parameters because backend/src/db.ts enforces certificate validation itself. Use a distinct verified TLS connection configuration for database tools. Confirm pgvector and pgcrypto availability. Check the existing free-generation and tutor limits. Keep TUTOR_ROUTING on rules. RESET_APP_ORIGIN, RESET_MAIL_URL and RESET_MAIL_KEY are optional as a group. Leave all unset if recovery email is unavailable. SENTRY_DSN is optional.

## After approval

1. Hold writes and new submissions, drain active work and gracefully stop old workers. Verify the Redis waiting, active, delayed and failed queues against SQL. Never flush Redis or delete queued jobs. Stop on any unexplained backlog. The new worker reconciles unfinished SQL jobs automatically.
2. With read-only access, compare public.pgmigrations against the ordered files in backend/migrations. If the first nine match, the eight additions end with 1797600000007_lessons. If the history is absent, divergent or partially applied, reconcile before continuing. Do not mark migrations applied manually. Run these preflight checks and stop on nonzero duplicate or ownership counts.

```sql
SELECT name FROM public.pgmigrations ORDER BY id;
SELECT count(*) FROM (SELECT upload_id,chunk_index FROM chunks GROUP BY 1,2 HAVING count(*)>1) d;
SELECT count(*) FROM (SELECT job_id FROM outputs GROUP BY 1 HAVING count(*)>1) d;
SELECT count(*) FROM jobs j JOIN uploads u ON u.id=j.upload_id WHERE j.user_id<>u.user_id;
SELECT count(*) FROM chunks h JOIN uploads u ON u.id=h.upload_id WHERE h.user_id<>u.user_id;
SELECT status,count(*) FROM jobs GROUP BY status;
SELECT (SELECT count(*) FROM users) users, (SELECT count(*) FROM uploads) uploads,
       (SELECT count(*) FROM chunks) chunks, (SELECT count(*) FROM outputs) outputs,
       (SELECT count(*) FROM outputs WHERE audio_url IS NOT NULL) audio;
```

3. Save the counts and a verified restore point. Use a trusted PostgreSQL client matching the server major, a protected libpq service definition named studycast_backup for the direct endpoint with sslmode=verify-full, and a protected password file. Use a new timestamped filename on encrypted storage outside the repository. Never overwrite an existing backup.

```sh
pg_dump --dbname=service=studycast_backup --format=custom --file=studycast-pre2.dump
pg_restore --list studycast-pre2.dump
pg_restore --dbname=service=studycast_disposable_restore --no-owner --no-acl --exit-on-error --single-transaction studycast-pre2.dump
```

The restore target must be an empty, isolated, access-controlled PostgreSQL database with pgvector, never the live database. Verify counts and rehearse the migration there. Confirm the existing S3 recovery mechanism and privately preserve a manifest of referenced upload and audio keys. A SQL dump does not contain those S3 objects. Do not proceed without a restorable backup.

4. From the approved backend revision, use a trusted one-off runner with npm ci --include=dev and a secret-injected direct migration DATABASE_URL with verified TLS. Run npm run migrate:up once. The pruned runtime image lacks node-pg-migrate. Compare migration history and counts again. Leave legacy uploads and audio intact. Do not mass-reindex or regenerate.
5. Release the API with public writes still gated. Verify /health and /health-db, existing login, history, a historical signed MP3 and course reads. Start the matching worker only after confirming no unexpected jobs will run. Check Redis readiness, worker logs and reconciliation. Do not submit paid jobs as smoke tests. Deploy the Vercel build last. Check deep links, sign-in, source listing, playback and download. Reopen traffic once the checks pass.

## Rollback

Keep writes gated and stop the new worker. Restore the previous Vercel deployment and only restore matched Railway revisions if verified against the upgraded database. Otherwise keep maintenance mode and roll forward. Never run migrate:down. Before reopening writes, an incompatible database can be recovered by restoring the tested backup into an isolated target and switching the matched services after verification. Preserve the upgraded database and S3 objects. If traffic has resumed, capture and reconcile new writes, jobs and object keys before any database switch. Do not overwrite post-release data with a pre-release snapshot.
