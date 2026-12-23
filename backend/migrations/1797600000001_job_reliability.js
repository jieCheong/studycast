exports.up = pgm => {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM chunks GROUP BY upload_id,chunk_index HAVING count(*)>1) THEN
        RAISE EXCEPTION 'Duplicate upload chunks. Review before migration, no rows changed.';
      END IF;
      IF EXISTS (SELECT 1 FROM outputs GROUP BY job_id HAVING count(*)>1) THEN
        RAISE EXCEPTION 'Multiple outputs per job. Review before migration, no rows changed.';
      END IF;
      IF EXISTS (SELECT 1 FROM jobs j JOIN uploads u ON u.id=j.upload_id WHERE j.user_id<>u.user_id) THEN
        RAISE EXCEPTION 'Inconsistent job ownership. Review before migration.';
      END IF;
    END $$;
    ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'retrying';
    ALTER TABLE chunks ADD CONSTRAINT unique_upload_chunk UNIQUE(upload_id,chunk_index);
    ALTER TABLE outputs ADD CONSTRAINT unique_job_output UNIQUE(job_id),
      ADD COLUMN pending_audio bytea, ADD COLUMN script_ready boolean NOT NULL DEFAULT false;
    ALTER TABLE jobs ADD COLUMN request_key text,
      ADD COLUMN attempt_count integer NOT NULL DEFAULT 0,
      ADD COLUMN stage text NOT NULL DEFAULT 'queued',
      ADD COLUMN progress integer NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
      ADD COLUMN dispatch_at timestamptz NOT NULL DEFAULT now(),
      ADD CONSTRAINT unique_job_request UNIQUE(user_id,request_key);
    UPDATE jobs SET stage=status::text, progress=CASE WHEN status='complete' THEN 100 ELSE 0 END
      WHERE status<>'queued';
    CREATE INDEX jobs_dispatch_due ON jobs(dispatch_at) WHERE status NOT IN ('complete','failed');
    CREATE INDEX jobs_daily_usage ON jobs(user_id,created_at) WHERE status<>'failed';
  `);
};

// Removing checkpoints or uniqueness would make in-flight retries unsafe.
exports.down = () => { throw new Error("Forward-only migration. Drain jobs and review recovery state before rollback."); };
