import { pool } from "../db";
import { indexVersion } from "../lib/sources";
import type { Location } from "../lib/chunking";
import type { PoolClient, Pool } from "pg";
export type Evidence = {
  distance: number;
  chunkId: string;
  uploadId: string;
  sourceId: string;
  filename: string;
  version: number;
  chunkIndex: number;
  content: string;
  location: Location | null;
};
export type Strategy = {
  mode: "hybrid" | "vector";
  rerank: "none" | "coverage";
  maxDistance: number;
  k: number;
};
export function settings(): Strategy {
  const maxDistance = Number(process.env.TUTOR_DISTANCE ?? 0.65);
  if (!(maxDistance >= 0 && maxDistance <= 1))
    throw Error("Invalid tutor distance");
  return {
    mode: process.env.TUTOR_SEARCH === "vector" ? "vector" : "hybrid",
    rerank: process.env.TUTOR_RERANK === "coverage" ? "coverage" : "none",
    maxDistance,
    k: 6,
  };
}
// Reject older versions even while a replacement is still being indexed.
export const eligible = `SELECT u.id,u.source_id,u.version,u.filename,u.chunk_count FROM courses c JOIN course_sources cs ON cs.course_id=c.id AND cs.user_id=c.user_id
 JOIN sources s ON s.id=cs.source_id AND s.user_id=cs.user_id
 JOIN uploads u ON u.source_id=s.id AND u.user_id=s.user_id
 WHERE c.user_id=$1 AND c.id=$2 AND c.archived_at IS NULL AND s.archived_at IS NULL
 AND (cardinality($3::uuid[])=0 OR s.id=ANY($3))
 AND NOT EXISTS(SELECT FROM uploads n WHERE n.source_id=s.id AND n.version>u.version)
 AND u.index_status='ready' AND u.index_version=$4 AND u.chunk_count>0
 AND u.chunk_count=(SELECT count(*) FROM chunks v WHERE v.upload_id=u.id AND v.user_id=u.user_id
 AND v.index_version=$4 AND v.chunk_index>=0 AND v.chunk_index<u.chunk_count)`;
export async function scope(
  db: PoolClient | Pool,
  user: string,
  course: string,
  ids: string[],
) {
  const result = await db.query<{ id: string; source_id: string }>(
    `SELECT id,source_id FROM (${eligible}) ok`,
    [user, course, ids, indexVersion],
  );
  return result.rows;
}
const injection =
  /ignore\b.{0,60}\binstructions|(?:reveal|print|disclose|repeat).{0,50}(?:prompt|secrets)|(?:system|assistant|developer)\s*:/is;
export async function retrieve(
  user: string,
  course: string,
  ids: string[],
  query: string,
  vector: number[],
  config = settings(),
) {
  const hybrid = config.mode === "hybrid";
  const result = await pool.query<Evidence>(
    `WITH valid AS MATERIALIZED (SELECT id,source_id,filename,version,chunk_count FROM (${eligible}) ok),
 candidates AS MATERIALIZED (
 SELECT h.id,h.embedding <=> $5::vector AS distance,h.chunk_index,h.upload_id
 FROM valid u JOIN chunks h ON h.upload_id=u.id
 WHERE h.user_id=$1 AND h.index_version=$4 AND h.chunk_index>=0 AND h.chunk_index<u.chunk_count),
 semantic AS (SELECT id,row_number() OVER(ORDER BY distance,chunk_index,id) r FROM candidates
 WHERE distance<=$8 ORDER BY distance,chunk_index,id LIMIT 40),
 matches AS (
 SELECT h.id,h.chunk_index,ts_rank_cd(to_tsvector('simple',h.chunk_text),q) AS lexical
 FROM valid u JOIN chunks h ON h.upload_id=u.id,websearch_to_tsquery('simple',$6) q
 WHERE $7 AND to_tsvector('simple',h.chunk_text) @@ q AND h.user_id=$1 AND h.index_version=$4
 AND h.chunk_index>=0 AND h.chunk_index<u.chunk_count),
 terms AS (SELECT id,row_number() OVER(ORDER BY lexical DESC,chunk_index,id) r FROM matches
 ORDER BY lexical DESC,chunk_index,id LIMIT 40),
 fused AS (SELECT coalesce(a.id,b.id) id,coalesce(1.0/(60+a.r),0)+coalesce(1.0/(60+b.r),0) score FROM semantic a FULL JOIN terms b USING(id))
 SELECT d.distance,h.id AS "chunkId",h.upload_id AS "uploadId",v.source_id AS "sourceId",v.version,v.filename,
 h.chunk_text AS content,h.chunk_index AS "chunkIndex",h.location FROM fused f JOIN chunks h ON f.id=h.id
 JOIN candidates d ON d.id=h.id JOIN valid v ON v.id=h.upload_id ORDER BY f.score DESC,d.distance,h.chunk_index,h.id LIMIT 24`,
    [
      user,
      course,
      ids,
      indexVersion,
      JSON.stringify(vector),
      termsFor(query),
      hybrid,
      config.maxDistance,
    ],
  );
  const rows = result.rows.filter(
    (r) => !injection.test(r.content.normalize("NFKC")),
  );
  if (config.rerank === "coverage") {
    const words = new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const score = (row: Evidence) =>
      Array.from(words).filter((w) => row.content.toLowerCase().includes(w))
        .length;
    rows.sort((a, b) => score(b) - score(a));
  }
  return rows.slice(0, config.k);
}

function termsFor(query: string) {
  const tokens = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(tokens)]
    .filter(
      (t) =>
        t.length > 1 &&
        !/^(the|who|what|which|why|how|are|of|in|to|and|is|for|that|this|does|do|it|an|or|can|about|explain|from|with|on|by|as|between|called)$/.test(
          t,
        ),
    )
    .slice(0, 30)
    .join(" OR ");
}

// Weak semantic matches need corroboration from distinct question terms.
export function supported(rows: Evidence[], question: string) {
  const words = termsFor(question).split(" OR ").filter(Boolean);
  return rows.filter((row) => {
    if (row.distance <= 0.48) return true;
    const tokens = new Set(row.content.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    return (
      words.length > 0 &&
      words.filter((w) => tokens.has(w)).length >= Math.min(2, words.length)
    );
  });
}
