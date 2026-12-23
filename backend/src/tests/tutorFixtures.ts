import { randomUUID } from "node:crypto";
import { pool } from "../db";
import { indexVersion } from "../lib/sources";
export function vector(text: string) {
  const v = Array<number>(1536).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let hash = 0;
    for (const c of word) hash = (hash * 31 + c.charCodeAt(0)) % 1536;
    v[hash]++;
  }
  return v;
}
export async function seed() {
  const user = randomUUID(),
    course = randomUUID();
  await pool.query(
    "INSERT INTO users(id,email,password_hash) VALUES($1,$2,'fixture')",
    [user, user + "@example.invalid"],
  );
  await pool.query(
    "INSERT INTO courses(id,user_id,title) VALUES($1,$2,'Fixture')",
    [course, user],
  );
  return { user, course };
}
export async function add(
  user: string,
  course: string,
  texts: string[],
  fixed?: number[],
) {
  const id = randomUUID();
  await pool.query(
    "INSERT INTO uploads(id,user_id,filename,index_status,index_version,chunk_count) VALUES($1,$2,'fixture','ready',$3,$4)",
    [id, user, indexVersion, texts.length],
  );
  await pool.query(
    "INSERT INTO course_sources(user_id,course_id,source_id) VALUES($1,$2,$3)",
    [user, course, id],
  );
  for (const [i, t] of texts.entries())
    await pool.query(
      "INSERT INTO chunks(user_id,upload_id,chunk_index,chunk_text,embedding,index_version) VALUES($1,$2,$3,$4,$5,$6)",
      [user, id, i, t, JSON.stringify(fixed ?? vector(t)), indexVersion],
    );
  return id;
}
