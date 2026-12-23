exports.up = (pgm) =>
  pgm.sql(`
ALTER TABLE tutor_turns ADD COLUMN execution jsonb;
CREATE TABLE tutor_narration(
 turn_id uuid REFERENCES tutor_turns ON DELETE CASCADE,
 segment smallint CHECK(segment BETWEEN 0 AND 5),
 fingerprint text NOT NULL,
 audio bytea CHECK(octet_length(audio) BETWEEN 1 AND 4194304),
 lease uuid, expires_at timestamptz,
 PRIMARY KEY(turn_id,segment)
);
CREATE INDEX narration_lookup ON tutor_narration(fingerprint) WHERE audio IS NOT NULL;
`);
exports.down = () => {
  throw Error("Forward only");
};
