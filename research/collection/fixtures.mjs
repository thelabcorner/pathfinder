// All inputs authored independently, in Illustrator points. No Adobe source.
const rgbA=[220,30,50],rgbB=[25,100,230],rgbC=[40,180,70];
const pt=(x,y)=>({p:[x,y],in:[x,y],out:[x,y],corner:true});
export const rect=(x,y,w,h)=>({closed:true,points:[pt(x,y),pt(x+w,y),pt(x+w,y+h),pt(x,y+h)]});
const polygon=points=>({closed:true,points:points.map(([x,y])=>pt(x,y))});
const arch=()=>({closed:true,points:[{...pt(0,0),out:[0,100]},{...pt(100,0),in:[100,100]}]});
const circle=(x,y,r)=>{
  const k=0.5522847498307936*r;
  return {closed:true,points:[
    {p:[x+r,y],in:[x+r,y-k],out:[x+r,y+k],corner:false},
    {p:[x,y+r],in:[x+k,y+r],out:[x-k,y+r],corner:false},
    {p:[x-r,y],in:[x-r,y+k],out:[x-r,y-k],corner:false},
    {p:[x,y-r],in:[x-k,y-r],out:[x+k,y-r],corner:false}]};
};
const reverse=p=>({...p,points:p.points.slice().reverse().map(s=>({...s,in:s.out,out:s.in}))});
const map=(p,s,tx,ty)=>({...p,points:p.points.map(a=>({...a,p:a.p.map((v,i)=>s*v+(i?ty:tx)),
  in:a.in.map((v,i)=>s*v+(i?ty:tx)),out:a.out.map((v,i)=>s*v+(i?ty:tx))}))});
const operand=(path,fill,extra={})=>({paths:Array.isArray(path)?path:[path],fill,...extra});
const pair=(a,b,extra={})=>[operand(a,rgbA),operand(b,extra.sameFill?rgbA:rgbB,extra.b??{})];
export const commands={union:"Add",difference:"Subtract",intersection:"Intersect",xor:"Exclude",minusBack:"Minus Back",
  divide:"Divide",trim:"Trim",merge:"Merge",crop:"Crop",outline:"Outline"};
export function makeCases(){
  const out=[],add=(family,id,op,operands,meta={})=>out.push({id,family,op,command:"Live Pathfinder "+commands[op],operands,meta});
  const A=()=>rect(0,0,100,100),B=()=>rect(50,25,100,100);
  for(const op of Object.keys(commands))add("baseline","rect-"+op,op,pair(A(),B()),{analytic:true});
  for(const op of ["union","intersection","difference","xor","divide"]){
    add("curve","arch-box-"+op,op,pair(arch(),rect(25,-5,50,85)));
    add("curve","circle-pair-"+op,op,pair(circle(50,50,50),circle(100,50,50)));
  }
  for(const [label,b] of [["disjoint",rect(120,0,100,100)],["touch-edge",rect(100,0,100,100)],
    ["touch-vertex",rect(100,100,100,100)],["coincident",A()],["contained",rect(25,25,50,50)],
    ["shared-partial-edge",rect(100,25,50,50)]])
    for(const op of ["union","intersection","difference","xor"])add("topology",label+"-"+op,op,pair(A(),b));
  // Signed gaps are sampled across seven decades. Scale variations
  // distinguish fixed document-unit tolerances from relative tolerance.
  for(const scale of [.1,1,10])for(const gap of [-1,-.1,-.01,-.001,-.0001,-.00001,-.000001,0,.000001,.00001,.0001,.001,.01,.1,1]){
    for(const op of ["union","intersection"]){
      const a=rect(0,0,100*scale,100*scale),b=rect(100*scale+gap,0,100*scale,100*scale);
      add("gap","gap-"+scale+"-"+gap+"-"+op,op,pair(a,b),{scale,gap});
    }
  }
  for(const delta of [-.1,-.01,-.001,0,.001,.01,.1]){
    for(const op of ["union","intersection"])add("tangent","circle-tangent-"+delta+"-"+op,op,
      pair(circle(50,50,50),circle(150+delta,50,50)),{delta});
  }
  for(const op of ["union","intersection","difference","xor"]){
    add("winding","reverse-a-"+op,op,pair(reverse(A()),B()));
    add("winding","reverse-b-"+op,op,pair(A(),reverse(B())));
    add("z-order","swap-"+op,op,[operand(B(),rgbB),operand(A(),rgbA)]);
    add("compound","donut-nonzero-"+op,op,[operand([A(),reverse(rect(25,25,50,50))],rgbA,{evenodd:false}),operand(rect(35,35,30,30),rgbB)]);
    add("compound","donut-evenodd-"+op,op,[operand([A(),rect(25,25,50,50)],rgbA,{evenodd:true}),operand(rect(35,35,30,30),rgbB)]);
    add("compound","nested-same-winding-"+op,op,[operand([A(),rect(25,25,50,50)],rgbA,{evenodd:false}),operand(rect(35,35,30,30),rgbB)]);
    add("three-operand","three-"+op,op,[operand(A(),rgbA),operand(B(),rgbB),operand(rect(25,50,100,100),rgbC)]);
    add("redundant","collinear-"+op,op,pair(polygon([[0,0],[25,0],[50,0],[75,0],[100,0],[100,100],[0,100]]),B()));
  }
  for(const op of ["union","intersection","difference","xor"])for(const [scale,tx,ty] of [[.1,0,0],[10,0,0],[1,10000,-10000]]){
    add("affine","affine-"+scale+"-"+tx+"-"+op,op,pair(map(arch(),scale,tx,ty),map(rect(25,-5,50,85),scale,tx,ty)),{scale,tx,ty});
  }
  for(const op of ["divide","trim","merge","crop","outline"]){
    add("appearance","same-fill-"+op,op,pair(A(),B(),{sameFill:true}));
    add("appearance","stroke-"+op,op,[operand(A(),rgbA,{stroke:[0,0,0],strokeWidth:8}),operand(B(),rgbB,{stroke:[0,0,0],strokeWidth:4})]);
    add("appearance","unpainted-"+op,op,[operand(A(),rgbA),operand(B(),null)]);
    add("open","open-"+op,op,[operand({...polygon([[-20,50],[50,80],[120,50]]),closed:false},null,{stroke:[0,0,0],strokeWidth:2}),operand(A(),rgbB)]);
  }
  // Holdout set: distinguish the 1/8192 and 1/16384 hypotheses,
  // which the decade-spaced training data alone cannot separate.
  for(const magnitude of [.000025,.00004,.000055,.000075,.00009,.00015])
    for(const gap of [-magnitude,magnitude])for(const op of ["union","intersection"])
      add("grid-discriminator","grid-holdout-"+gap+"-"+op,op,
        pair(rect(0,0,100,100),rect(100+gap,0,100,100)),{scale:1,gap,holdout:true});
  return out;
}