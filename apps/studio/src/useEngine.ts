import {useEffect,useRef,useState} from "react";
export type EngineResponse={id:number;result?:any;error?:string;ms?:number};
export type Job={kind:"svg"|"geometry"|"analyze";request:unknown};
type State={result:any;error:string;ms:number;completed:Job|null;revision:number};
export function useEngine(job:Job|null){
 const worker=useRef<Worker|null>(null),seq=useRef(0),active=useRef<{id:number;job:Job}|null>(null),queued=useRef<{id:number;job:Job}|null>(null),timer=useRef<number|undefined>(undefined);
 const [state,setState]=useState<State>({result:null,error:"",ms:0,completed:null,revision:0});
 const reset=()=>{window.clearTimeout(timer.current);worker.current?.terminate();worker.current=null;active.current=null;};
 const start=()=>{
  if(worker.current)return worker.current;
  const w=new Worker(new URL("./engine.worker.ts",import.meta.url),{type:"module"});worker.current=w;
  w.onmessage=(e:MessageEvent<EngineResponse>)=>{if(worker.current!==w)return;window.clearTimeout(timer.current);const done=active.current;active.current=null;const v=e.data;
   if(done&&v.id===seq.current&&v.id===done.id)setState({result:v.error?null:v.result,error:v.error??"",ms:v.ms??0,revision:v.id,completed:done.job});
   drain();
  };
  w.onerror=()=>{if(worker.current!==w)return;const done=active.current;reset();if(done&&done.id===seq.current)setState({result:null,error:"Engine worker failed to initialize.",ms:0,revision:done.id,completed:done.job});drain();};
  return w;
 };
 const drain=()=>{if(active.current||!queued.current)return;const q=queued.current;queued.current=null;if(q.id!==seq.current)return;active.current=q;start().postMessage({id:q.id,...q.job});timer.current=window.setTimeout(()=>{reset();if(q.id===seq.current)setState({result:null,error:"Computation exceeded the 8 s worker budget.",ms:0,revision:q.id,completed:q.job});drain();},8000);};
 useEffect(()=>()=>{reset();queued.current=null;},[]);
 useEffect(()=>{const id=++seq.current;queued.current=null;if(!job){setState({result:null,error:"",ms:0,revision:id,completed:null});return;}
  const debounce=window.setTimeout(()=>{queued.current={id,job};drain();},55);
  return ()=>window.clearTimeout(debounce);
 },[job]);
 const busy=!!job&&state.completed!==job;
 const compatible=!!job&&state.completed?.kind===job.kind;
 return {...state,busy,result:compatible?state.result:null,error:busy?"":state.error};
}
