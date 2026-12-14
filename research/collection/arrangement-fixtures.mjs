import {rect,commands} from "./fixtures.mjs";
const colors=[[220,30,50],[25,100,230],[40,180,70],[190,120,25]];
const operand=(paths,i,extra={})=>({paths:Array.isArray(paths)?paths:[paths],fill:colors[i],...extra});
const reverse=p=>({...p,points:p.points.slice().reverse().map(s=>({...s,in:s.out,out:s.in}))});
const circle=(x,y,r)=>{
  const k=.5522847498307936*r;
  return {closed:true,points:[
    {p:[x+r,y],in:[x+r,y-k],out:[x+r,y+k],corner:false},
    {p:[x,y+r],in:[x+k,y+r],out:[x-k,y+r],corner:false},
    {p:[x-r,y],in:[x-r,y+k],out:[x-r,y-k],corner:false},
    {p:[x,y-r],in:[x-k,y-r],out:[x+k,y-r],corner:false}]};
};
export function arrangementCases(){
  const cases=[],add=(family,label,op,operands)=>cases.push({family,id:family+"/"+label+"/"+op,op,command:"Live Pathfinder "+commands[op],operands,meta:{label}});
  // Prospective finite-cell oracle fixtures; all coordinates integral.
  const scenarios={
    triple:[operand(rect(0,0,100,100),0),operand(rect(35,15,100,80),1),operand(rect(20,55,65,95),2)],
    four:[operand(rect(0,0,100,100),0),operand(rect(40,-20,50,160),1),operand(rect(-20,40,160,40),2),operand(rect(60,60,80,80),3)],
    nested:[operand(rect(0,0,120,120),0),operand(rect(20,20,80,80),1),operand(rect(40,40,40,40),2)],
    donut:[operand([rect(0,0,120,120),reverse(rect(20,20,80,80))],0),operand(rect(10,35,120,40),1),operand(rect(45,5,40,120),2)],
    samePaint:[operand(rect(0,0,100,100),0),operand(rect(35,15,100,80),1),operand(rect(20,55,65,95),0)],
    unpainted:[operand(rect(0,0,100,100),0),operand(rect(35,15,100,80),1,{fill:null}),operand(rect(20,55,65,95),2)],
    disjoint:[operand(rect(0,0,40,40),0),operand(rect(60,0,40,40),1),operand(rect(120,0,40,40),2)],
    shared:[operand(rect(0,0,50,100),0),operand(rect(50,20,50,60),1),operand(rect(100,40,30,20),2)],
  };
  for(const [label,operands] of Object.entries(scenarios))for(const op of Object.keys(commands))add("arrangement-study",label,op,operands);
  for(const [i,[r,s,dx,dy]] of [[50,50,60,0],[50,35,45,15],[20,75,60,20],[50,50,99.9,0],[50,50,100,0],[50,50,100.1,0]].entries())
    for(const op of ["intersection","union","difference","xor"])add("curve-pair-study",String(i),op,[operand(circle(0,0,r),0),operand(circle(dx,dy,s),1)]);
  return cases;
}