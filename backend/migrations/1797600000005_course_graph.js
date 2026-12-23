exports.up = (pgm) =>
  pgm.sql(`
 CREATE TABLE graph_evidence (
 user_id uuid NOT NULL, course_id uuid NOT NULL,
 chunk_id uuid NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
 fingerprint text NOT NULL, fragment jsonb NOT NULL,
 PRIMARY KEY(course_id,chunk_id),
 FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE
 );
 CREATE INDEX graph_chunk ON graph_evidence(chunk_id);
 CREATE TABLE graph_limits (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 day date NOT NULL DEFAULT current_date, attempts integer NOT NULL DEFAULT 0,
 lease uuid, expires_at timestamptz
 );
`);
exports.down = () => {
  throw Error("Forward-only: preserve course graph evidence");
};
