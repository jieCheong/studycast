exports.up = pgm => pgm.sql(`
  CREATE TABLE courses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
    created_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz,
    UNIQUE(user_id,id)
  );
  CREATE TABLE sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz,
    UNIQUE(user_id,id)
  );
  CREATE TABLE course_sources (
    user_id uuid NOT NULL, course_id uuid NOT NULL, source_id uuid NOT NULL,
    PRIMARY KEY(course_id,source_id),
    FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE,
    FOREIGN KEY(user_id,source_id) REFERENCES sources(user_id,id) ON DELETE CASCADE
  );
  CREATE INDEX course_sources_source ON course_sources(source_id);
  ALTER TABLE uploads
    ADD COLUMN source_id uuid,
    ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0),
    ADD COLUMN source_kind text NOT NULL DEFAULT 'legacy',
    ADD COLUMN input_hash text, ADD COLUMN content_hash text,
    ADD COLUMN source_meta jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN index_status text NOT NULL DEFAULT 'legacy'
      CHECK(index_status IN ('legacy','queued','indexing','retrying','ready','failed')),
    ADD COLUMN index_error text, ADD COLUMN index_version text, ADD COLUMN chunk_count integer;
  INSERT INTO sources(id,user_id,created_at) SELECT id,user_id,created_at FROM uploads;
  UPDATE uploads SET source_id=id,
    content_hash=encode(digest(extracted_text,'sha256'),'hex');
  ALTER TABLE uploads ALTER COLUMN source_id SET NOT NULL,
    ADD FOREIGN KEY(user_id,source_id) REFERENCES sources(user_id,id),
    ADD UNIQUE(source_id,version);
  CREATE INDEX uploads_hash ON uploads(user_id,input_hash);
  CREATE INDEX uploads_content ON uploads(user_id,content_hash,index_version);
  CREATE FUNCTION attach_legacy_source() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.source_id IS NULL THEN
      INSERT INTO sources(id,user_id) VALUES (NEW.id,NEW.user_id);
      NEW.source_id := NEW.id;
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER ensure_upload_source BEFORE INSERT ON uploads
    FOR EACH ROW EXECUTE FUNCTION attach_legacy_source();
  ALTER TABLE chunks ADD COLUMN location jsonb, ADD COLUMN index_version text;
  ALTER TABLE jobs ADD COLUMN kind text NOT NULL DEFAULT 'audio' CHECK(kind IN ('audio','ingest'));
  CREATE UNIQUE INDEX one_live_ingestion ON jobs(upload_id)
    WHERE kind='ingest' AND status NOT IN ('complete','failed');
`);
exports.down = () => { throw new Error("Forward-only: source versions and historical associations must be retained"); };
