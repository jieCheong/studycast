import {useState} from "react"
import {MotionConfig} from "framer-motion"
import type {Spec} from "../../backend/src/visual/schema"
import Canvas from "./Canvas"
import {titles} from "./registry"
const values=[38,12,54,21,72,46,29,63]
const graph={size:6,start:0,edges:[[0,1,4],[0,5,2],[1,2,3],[1,5,1],[2,3,2],[3,4,2],[4,5,6],[2,4,1]] as [number,number,number][]}
const examples:Spec[]=[
 {version:1,kind:"merge",values},{version:1,kind:"bubble",values},{version:1,kind:"insertion",values},{version:1,kind:"quick",values},
 {version:1,kind:"binary",values:[2,5,8,13,21,34,55],target:21},
 {version:1,kind:"bfs",...graph},{version:1,kind:"dfs",...graph},{version:1,kind:"dijkstra",...graph},
 {version:1,kind:"bst",values:[8,4,10,2,6,9,13],order:"inorder"},
 {version:1,kind:"process",labels:["Evaporation","Condensation","Precipitation","Collection"]},
 {version:1,kind:"plot",fn:"quadratic",a:1,b:-2,c:-3,range:5}
]
export default function Demo(){
 const [example,set]=useState<Spec>()
 return <MotionConfig reducedMotion="user"><main className="max-w-4xl mx-auto p-8">
 <p className="link font-semibold">StudyCast · Offline demo</p>
 <h1 className="text-4xl font-bold tracking-tight my-4">Interactive visualizations</h1>
 <p>Local examples only. No tutor requests, course data or saved changes.</p>
 <div className="grid sm:grid-cols-3 gap-3 mt-8">{examples.map(s=><button className="btn secondary w-full" key={s.kind} onClick={()=>set(s)}>{titles[s.kind]}</button>)}</div>
 {example&&<Canvas demo initial={example} citation={{filename:"Local fixture",version:1,chunkId:"demo",uploadId:"demo",sourceId:"demo",quote:"This example uses illustrative inputs supplied by the offline demo."}} close={()=>set(undefined)} busy={false} follow={()=>{}}/>}
 </main></MotionConfig>
}
