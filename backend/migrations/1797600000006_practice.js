exports.up = (pgm) =>
  pgm.sql(`
 CREATE TABLE practice_questions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,course_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0),
 concept_id text NOT NULL, body jsonb NOT NULL,
 grading_lease uuid, grading_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,course_id,version),
 FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE
 );
 CREATE TABLE practice_attempts (
 question_id uuid PRIMARY KEY REFERENCES practice_questions ON DELETE CASCADE,
 response text NOT NULL, correct boolean NOT NULL, result jsonb NOT NULL,
 attempted_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE practice_mastery (
 user_id uuid NOT NULL,course_id uuid NOT NULL,concept_id text NOT NULL,
 mastery double precision NOT NULL CHECK(mastery BETWEEN 0 AND 1),
 attempts integer NOT NULL CHECK(attempts>0),
 correct integer NOT NULL CHECK(correct BETWEEN 0 AND attempts),
 streak integer NOT NULL CHECK(streak>=0),
 due timestamptz NOT NULL, last_attempt timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,course_id,concept_id),
 FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE
 );
`);
exports.down = () => {
  throw Error("Forward-only: retain learner history");
};
