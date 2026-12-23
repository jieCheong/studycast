import {useEffect,useMemo,useState} from "react"
import {Pause,Play,RotateCcw,StepBack,StepForward,BookOpen} from "lucide-react"
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog"
import {code,run} from "../../backend/src/visual/engine"
import {specSchema,type Action,type Spec} from "../../backend/src/visual/schema"
import type {Citation} from "@/tutor/client"
import {clock} from "@/audio/signal"
import {renderers,titles} from "./registry"
import "./canvas.css"

type Props={initial:Spec;citation:Citation;close:()=>void;busy:boolean;follow:(a:Omit<Action,"turnId">)=>void;demo?:boolean}
export default function Canvas(props:Props){
 const checked=specSchema.safeParse(props.initial)
 return <Dialog open onOpenChange={open=>!open&&props.close()}><DialogContent className="learning max-w-5xl overflow-y-auto max-h-[94dvh] w-[96vw]">
 {checked.success?<Lesson {...props} initial={checked.data}/>:<DialogTitle>Unsupported visualization</DialogTitle>}
 </DialogContent></Dialog>
}
function Lesson({initial,citation,busy,follow,demo}:Props){
 const [spec,set]=useState(initial),[index,jump]=useState(0),[playing,play]=useState(false),[speed,rate]=useState(1)
 const frames=useMemo(()=>run(spec),[spec]),end=frames.length-1,frame=frames[index]
 const [error,fail]=useState("")
 const View=renderers[spec.kind]
 function go(i:number){play(false);jump(Math.max(0,Math.min(end,i)))}
 useEffect(()=>{
 if(!playing)return
 if(index===end){play(false);return}
 const timer=setTimeout(()=>jump(i=>Math.min(end,i+1)),1050/speed)
 return ()=>clearTimeout(timer)
 },[playing,index,speed,end])
 const location=citation.location
 return <>
 <div><DialogDescription>{demo?"Offline demo · local fixture":"Interactive lesson · illustrative inputs"}</DialogDescription>
 <DialogTitle>{titles[spec.kind]}</DialogTitle></div>
 <div className="learnGrid">
 <section>
 <div className="scene"><View spec={spec} frame={frame} final={frames[end]} index={index}/></div>
 <div className="transport">
 <button aria-label="Reset" onClick={()=>go(0)}><RotateCcw/></button>
 <button aria-label="Previous step" disabled={!index} onClick={()=>go(index-1)}><StepBack/></button>
 <button className="play" aria-label={playing?"Pause simulation":"Play simulation"} onClick={()=>{if(index===end)jump(0);play(!playing)}}>{playing?<Pause/>:<Play/>}</button>
 <button aria-label="Next step" disabled={index===end} onClick={()=>go(index+1)}><StepForward/></button>
 <select aria-label="Simulation speed" value={speed} onChange={e=>rate(Number(e.target.value))}>{[.5,1,1.5,2,4].map(n=><option key={n} value={n}>{n}×</option>)}</select>
 </div>
 <div className="row"><input aria-label="Timeline" type="range" value={index} max={end} onChange={e=>go(+e.target.value)}/><small>{index+1} / {end+1}</small></div>
 <p aria-live={playing?"off":"polite"} className="stepNote">{frame.note}</p>
 </section>
 <section className="explain">
 <h3>{spec.kind==="process"?"Stages":spec.kind==="plot"?"Method":"Algorithm"}</h3>
 <ol>{code[spec.kind].map((line,i)=><li aria-current={frame.line===i?"step":undefined} key={line}><span>{i+1}</span>{line}</li>)}</ol>
 <div className="row counts">{spec.kind==="process"||spec.kind==="plot"?<span>Steps · {index+1}</span>:<><span>Comparisons · {frame.comparisons}</span><span>Writes · {frame.writes}</span></>}</div>
 {spec.kind!=="process"&&<details><summary onClick={()=>play(false)}>Edit inputs</summary>
 <form onSubmit={e=>{
 e.preventDefault()
 const form=new FormData(e.currentTarget)
 try{
 const next:Record<string,unknown>={...spec}
 for(const key of Object.keys(spec))if(form.has(key)){
 const value=String(form.get(key))
 next[key]=key==="values"?JSON.parse("["+value+"]"):key==="order"?value:JSON.parse(value)
 }
 const parsed=specSchema.parse(next)
 run(parsed);set(parsed);go(0);fail("")
 }catch{fail("Invalid input. Check the values, order and size limits.")}
 }}>
 {Object.entries(spec).filter(([key])=>!["kind","version","fn"].includes(key)&&!(spec.kind==="plot"&&spec.fn==="linear"&&key==="c")).map(([key,val])=><label key={key}>{key}<input name={key} required maxLength={500} defaultValue={key==="edges"?JSON.stringify(val):String(val)}/></label>)}
 <small>{"edges" in spec?"Nodes 0 to size − 1. Edges [from,to,weight], weights 1–99.":spec.kind==="plot"?"Coefficients −99 to 99. Range 1–20. For sine, |b| × range ≤ 30.":spec.kind==="bst"?"Up to 10 unique integers. Order: insert, inorder, preorder or postorder.":"Up to 16 comma-separated integers, −99 to 99."}</small>
 {error&&<p role="alert">{error}</p>}<button className="btn">Apply inputs</button>
 </form></details>}
 <details className="support"><summary><BookOpen/> {citation.filename} · v{citation.version}</summary>
 <small>{location?.page!=null&&"Page "+location.page} {location?.slide!=null&&"Slide "+location.slide} {location?.section} {location?.startMs!=null&&clock(location.startMs/1000)}</small>
 <blockquote>{citation.quote}</blockquote></details>
 </section></div>
 {!demo&&<div className="row flex-wrap followActions"><button className="btn" disabled={busy} onClick={()=>follow({intent:"explain",input:spec,step:index})}>Explain this step</button>
 {spec.kind!=="process"&&<button className="btn secondary" disabled={busy} onClick={()=>follow({intent:"example",input:spec,step:index})}>Show a different example</button>}</div>}
 </>
}
