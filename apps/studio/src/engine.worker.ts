import init,{svg_wasm,geometry_wasm,analyze_wasm} from "./wasm/pathfinder_research";
const ready=init();
self.onmessage=async (e:MessageEvent<{id:number;kind:"svg"|"geometry"|"analyze";request:unknown}>)=>{
 const {id,kind,request}=e.data;
 try{await ready;const start=performance.now();const input=JSON.stringify(request);
 const result=JSON.parse((kind==="svg"?svg_wasm:kind==="geometry"?geometry_wasm:analyze_wasm)(input));
 self.postMessage({id,result,ms:performance.now()-start});
 }catch(err){self.postMessage({id,error:String(err)});}
};
