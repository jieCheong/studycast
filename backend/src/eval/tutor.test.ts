import heldOut from "./held-out.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import queries from "./queries.json";
import labels from "./tutor-labels.json";
import { percentile, recallAtK } from "./metrics";
import { add, seed, vector } from "../tests/tutorFixtures";
import { retrieve, supported } from "../tutor/retrieve";
import { validateLine } from "../tutor/answer";

// Old chunk offsets differ from current ingestion. Labels here reference nonempty paragraphs.
it("compares offline vector and hybrid rankings over the same labeled course", async () => {
  const { user, course } = await seed();
  const docs = new Map<string, string>();
  for (const file of ["biology.txt", "algorithms.txt"]) {
    const paragraphs = readFileSync(join(__dirname, "corpus", file), "utf8")
      .split(/\r?\n/)
      .filter((t) => t.trim());
    docs.set(file, await add(user, course, paragraphs));
  }
  for (const mode of ["vector", "hybrid"] as const) {
    let recall = 0,
      mrr = 0,
      ndcg = 0,
      n = 0,
      valid = 0,
      cited = 0,
      abstained = 0,
      negative = 0;
    const times: number[] = [];
    for (const [key, index] of labels) {
      const item = queries.find((q) => q.query.includes(String(key)));
      const query = item?.query ?? String(key);
      const start = performance.now();
      const rows = await retrieve(user, course, [], query, vector(query), {
        mode,
        rerank: "none",
        k: 5,
        maxDistance: 0.65,
      });
      times.push(performance.now() - start);
      const evidence = supported(rows, query);
      if (index === null) {
        negative++;
        if (!evidence.length) abstained++;
        continue;
      }
      expect(item).toBeDefined();
      const ranks = rows.map((row) =>
        row.sourceId === docs.get(item!.docFile) ? row.chunkIndex : -1,
      );
      const rank = ranks.indexOf(Number(index)) + 1;
      n++;
      recall += recallAtK(ranks, [Number(index)], 5);
      if (rank) {
        mrr += 1 / rank;
        ndcg += 1 / Math.log2(rank + 1);
      }
      if (evidence.length) {
        cited++;
        const block = validateLine(
          JSON.stringify({
            id: 1,
            text: "Fixture claim",
            quote: evidence[0].content.slice(0, 45),
          }),
          evidence,
        );
        if (block?.citation.chunkId === evidence[0].chunkId) valid++;
      }
    }
    expect(cited).toBeGreaterThan(0);
    expect(valid).toBe(cited);
    expect(abstained).toBe(negative);
    console.log(
      "OFFLINE",
      JSON.stringify({
        mode,
        n,
        recall: recall / n,
        mrr: mrr / n,
        ndcg: ndcg / n,
        valid,
        cited,
        abstained,
        negative,
        p50: percentile(times, 50),
        p95: percentile(times, 95),
      }),
    );
  }
});

it("measures held-out top-one selection and abstention against paired passages",async()=>{
 const {user,course}=await seed()
 const times:number[]=[]
 let hits=0,abstentions=0
 for(const [question,passages,id] of heldOut.retrieval){
 if(!Array.isArray(passages)||typeof question!=="string"||typeof id!=="number")throw Error("Bad case")
 const source=await add(user,course,passages)
 const start=performance.now()
 const found=supported(await retrieve(user,course,[source],question,vector(question),{mode:"hybrid",rerank:"none",k:5,maxDistance:0.65}),question)
 times.push(performance.now()-start)
 expect(found.every(r=>r.sourceId===source)).toBe(true)
 if(!id&&!found.length)abstentions++
 if(id&&found[0]?.chunkIndex===id-1)hits++
 }
 console.log("OFFLINE held-out retrieval",JSON.stringify({hits,positive:6,abstentions,negative:2,p50:percentile(times,50),p95:percentile(times,95)}))
})