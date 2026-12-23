import {motion} from "framer-motion"
import type {Spec} from "../../backend/src/visual/schema"
import type {Frame} from "../../backend/src/visual/engine"
export type Props={spec:Spec;frame:Frame;final:Frame;index:number}
export function Bars({frame,spec}:Props){
 const low=Math.min(...frame.values,0),high=Math.max(...frame.values,1)
 return <div className="bars">{frame.values.map((value,i)=><motion.div layout="position" key={value+"-"+frame.values.slice(0,i).filter(n=>n===value).length} className={frame.active.includes(i)?"hot":""} style={{height:16+72*(value-low)/(high-low)+"%"}}><strong>{value}</strong><span>{i}</span></motion.div>)}{spec.kind==="binary"&&<small>Target {spec.target}</small>}</div>
}
export function Network({spec,frame}:Props){
 if(!("edges" in spec)&&spec.kind!=="bst")return null
 const tree=spec.kind==="bst"
 const nodes=tree?[...frame.values].sort((x,y)=>x-y):Array.from({length:spec.size},(_,i)=>i)
 const depths=new Map<number,number>()
 for(const [u,v] of frame.links)depths.set(v,(depths.get(u)??0)+1)
 const height=Math.max(312,88+60*Math.max(0,...depths.values()))
 const points=new Map(nodes.map((n,i)=>{
 const angle=2*Math.PI*i/nodes.length-Math.PI/2
 const point=tree?{x:250+(i-(nodes.length-1)/2)*Math.min(82,444/Math.max(1,nodes.length-1)),y:42+(depths.get(n)??0)*60}:{x:250+190*Math.cos(angle),y:150+111*Math.sin(angle)}
 return [n,point]
 }))
 return <div className="network"><svg viewBox={"0 0 500 "+height} role="img" aria-label={frame.note}>
 {frame.links.map(([u,v,w])=>{
 const a=points.get(u)!,b=points.get(v)!,hot=frame.active.includes(u)&&frame.active.includes(v)
 return <motion.line key={u+":"+v} x1={a.x} y1={a.y} x2={b.x} y2={b.y} animate={{strokeWidth:hot?5:2}} stroke={hot?"var(--violet)":"#a29ab8"}/>
 })}
 {spec.kind==="dijkstra"&&frame.links.map(([u,v,w])=>{
 const a=points.get(u)!,b=points.get(v)!
 return <text key={u+":"+v} x={a.x*.4+b.x*.6+(Math.abs(a.x-b.x)<24?15:0)} y={a.y*.4+b.y*.6} stroke="var(--wash)" paintOrder="stroke" strokeWidth="7" fill="var(--ink)">{w}</text>
 })}
 {nodes.map(n=>{
 const {x,y}=points.get(n)!,active=frame.active.includes(n),done=frame.sequence.includes(n)
 return <g key={n} transform={"translate("+x+" "+y+")"}>
 <motion.circle initial={false} animate={{r:active?22:18}} fill={active?"var(--solid)":done?"var(--tint)":"var(--paper)"} stroke={active||done?"var(--violet)":"#aca5bb"} strokeWidth={2}/>
 <text fill={active?"white":"var(--ink)"}>{n}</text>
 {spec.kind==="dijkstra"&&<text y={34} stroke="var(--wash)" strokeWidth="6" paintOrder="stroke" fill="var(--violet)">d={frame.distances[n]??"∞"}</text>}</g>
 })}
 </svg>
 <small>{tree?"Keys":spec.kind==="dijkstra"?"Settled":"Visited"} · {frame.sequence.join(" → ")||"—"}</small></div>
}
export function Process({spec,frame}:Props){
 if(spec.kind!=="process")return null
 return <ol className="process">{spec.labels.map((label,i)=><motion.li key={i} animate={{opacity:frame.sequence.includes(i)?1:.62}} aria-current={frame.active.includes(i)?"step":undefined}><b>{i+1}</b>{label}</motion.li>)}</ol>
}
export function Plot({spec,frame,final}:Props){
 if(spec.kind!=="plot")return null
 const min=Math.min(...final.values,0),max=Math.max(...final.values,0)
 const y=(n:number)=>250-210*(n-min)/(max-min||1)
 const x=(i:number)=>56+i*5
 const n=frame.values.length-1
 const {a,b,c,fn,range}=spec
 const formula=fn==="linear"?a+"x + "+b:fn==="quadratic"?a+"x² + "+b+"x + "+c:a+" sin("+b+"x) + "+c
 return <div className="network"><strong>y = {formula.replace(/\+ -/g,"− ").replace(/(^| )1x/g,"$1x")}</strong>
 <svg viewBox="0 0 500 292" role="img" aria-label={frame.note}>
 {[0,1,2,3,4].map(i=><path key={i} d={"M56 "+(40+i*52.5)+"h400 M"+(56+i*100)+" 40v210"} stroke="var(--line)"/>)}
 <path d={"M56 "+y(0)+"h400 M256 25v235"} stroke="var(--sub)" strokeWidth={1.5}/>
 <g fill="var(--sub)"><text x="56" y="274">{-range}</text><text x="456" y="274">{range}</text><text x="256" y="274">0</text><text x="29" y="40">{+max.toPrecision(3)}</text><text x="29" y="250">{+min.toPrecision(3)}</text></g>
 <polyline fill="none" stroke="var(--violet)" strokeWidth="4" points={frame.values.map((v,i)=>x(i)+","+y(v)).join(" ")}/>
 {n>=0&&<motion.circle initial={false} animate={{cx:x(n),cy:y(frame.values[n])}} r="6" fill="var(--violet)"/>}
 </svg></div>
}
