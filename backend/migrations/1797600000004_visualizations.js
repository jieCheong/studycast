exports.up=pgm=>pgm.sql(`
 ALTER TABLE tutor_turns ADD COLUMN visual_upload_id uuid REFERENCES uploads(id),
 ADD CONSTRAINT tutor_visual_pair CHECK (
 (visual_upload_id IS NULL AND NOT (answer ? 'visual')) OR
 (visual_upload_id IS NOT NULL AND answer->'visual' IS NOT NULL
 AND (answer->'visual'->>'version') IS NOT DISTINCT FROM '1'
 AND (answer->'blocks'->0->'citation'->>'uploadId') IS NOT DISTINCT FROM visual_upload_id::text)
 );
 CREATE INDEX tutor_visual_version ON tutor_turns(visual_upload_id) WHERE visual_upload_id IS NOT NULL;
`)
exports.down=()=>{throw Error("Forward-only: preserve visualizations")}
