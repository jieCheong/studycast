exports.up = (pgm) =>
  pgm.sql(`
 CREATE TABLE tutor_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,course_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
 updated_at timestamptz NOT NULL DEFAULT now(),
 lease uuid, expires_at timestamptz,
 FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE
 );
 CREATE INDEX tutor_recent ON tutor_conversations(user_id,course_id,updated_at DESC);
 CREATE TABLE tutor_turns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES tutor_conversations ON DELETE CASCADE,
 question text NOT NULL, source_ids uuid[] NOT NULL, answer jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX tutor_history ON tutor_turns(conversation_id,created_at DESC);
 CREATE TABLE tutor_spend (
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 minute timestamptz NOT NULL, requests integer NOT NULL, micros bigint NOT NULL,
 PRIMARY KEY(user_id,minute)
 );
 CREATE INDEX tutor_terms ON chunks USING gin(to_tsvector('simple',chunk_text));
`);
exports.down = () => {
  throw Error("Forward-only: preserve tutor history");
};
