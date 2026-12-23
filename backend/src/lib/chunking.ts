import { getEncoding } from "js-tiktoken";

export type Span = {
  start:number; end:number; page?:number; slide?:number; section?:string;
  startMs?:number; endMs?:number;
};
export type Location = { start:number; end:number; spans:Span[] };
let encoding: ReturnType<typeof getEncoding> | undefined;
export function count(text:string) {
  encoding ??= getEncoding("cl100k_base");
  return encoding.encode(text,[],[]).length;
}

// Contiguous UTF-16 offsets refer to the stored extraction. Never infer page numbers.
export function splitSource(text:string, spans:Span[]=[]) {
  const parts=[];
  let start=0, cursor=0;
  while(start<text.length) {
    let end=Math.min(start+1600,text.length);
    while (true) {
      if (end<text.length && /[\uDC00-\uDFFF]/.test(text[end])) end--;
      if (count(text.slice(start,end))<=384) break;
      end=start+Math.floor((end-start)*0.75);
    }
    if (end<text.length) {
      const window=text.slice(start,end);
      for (const delimiter of ["\n\n","\n",". "," "]) {
        const boundary=window.lastIndexOf(delimiter);
        if (boundary>window.length/2 && count(window.slice(0,boundary+delimiter.length))<=384) { end=start+boundary+delimiter.length; break; }
      }
    }
    const value=text.slice(start,end);
    while(cursor<spans.length && spans[cursor].end<=start) cursor++;
    const matches:Span[]=[];
    for(let i=cursor;i<spans.length && spans[i].start<end;i++){
      if(spans[i].end>start) matches.push(spans[i]);
    }
    parts.push({text:value,start,end,tokens:count(value),spans:matches});
    start=end;
  }
  return parts;
}

export function chunkTextForEmbedding(text:string) {
  return splitSource(text).map(part=>part.text);
}
