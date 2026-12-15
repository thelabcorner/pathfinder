import {useRef,useState} from "react";

export function parseNumeric(text:string):number|null{
 // Bounded arithmetic only; never evaluate code or identifiers.
 const input=text.trim().replace(/(?:px|%|°)$/i,"");
 if(!input||input.length>96)return null;
 let i=0,depth=0;
 const ws=()=>{while(/\s/.test(input[i]??"")&&i<input.length)i++;};
 function atom():number{ws();if(++depth>16)throw Error("Depth");try{const sign=input[i];if(sign==="+"||sign==="-"){i++;return(sign==="-"?-1:1)*atom();}if(input[i]==="("){i++;const v=expr();ws();if(input[i++]!==")")throw Error("Parenthesis");return v;}const m=input.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);if(!m)throw Error("Number");i+=m[0].length;return Number(m[0]);}finally{depth--;}}
 function term(){let v=atom();for(;;){ws();const op=input[i];if(op!=="*"&&op!=="/")return v;i++;const rhs=atom();v=op==="*"?v*rhs:v/rhs;}}
 function expr(){let v=term();for(;;){ws();const op=input[i];if(op!=="+"&&op!=="-")return v;i++;const rhs=term();v=op==="+"?v+rhs:v-rhs;}}
 try{const n=expr();ws();return i===input.length&&Number.isFinite(n)?n:null;}catch{return null;}
}
type Props={label:string;value:number|null;step?:number;min?:number;max?:number;onChange:(v:number)=>void;mixedBase?:number;onScrubStart?:()=>void;onScrubEnd?:(cancelled:boolean)=>void;title?:string};
const display=(v:number|null)=>v===null?"":String(Number(v.toPrecision(10)));
export function Field({label,value,onChange,step=1,min,max,mixedBase=0,onScrubStart,onScrubEnd,title}:Props){
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(""),[invalid,setInvalid]=useState(false);
 const skipBlur=useRef(false),scrub=useRef<{x:number;v:number;last:number;id:number}|null>(null);
 const norm=(v:number)=>Math.max(min??-1e6,Math.min(max??1e6,v));
 const finish=()=>{const n=parseNumeric(draft);if(n!==null&&n!==value)onChange(norm(n));setEditing(false);setInvalid(false);};
 const adjust=(e:{clientX:number;shiftKey:boolean;altKey:boolean})=>{const s=scrub.current;if(!s)return;const n=norm(Number((s.v+(e.clientX-s.x)*step*(e.shiftKey?10:e.altKey?.1:1)).toPrecision(12)));if(n!==s.last){s.last=n;onChange(n);}};
 const end=(cancelled:boolean)=>{if(!scrub.current)return;scrub.current=null;onScrubEnd?.(cancelled);};
 return <div className={"field numeric"+(invalid?" invalid":"")} title={title}>
 <span title={"Scrub "+label+" · Shift ×10 · Alt ×0.1"} onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();const v=value??mixedBase;scrub.current={x:e.clientX,v,last:v,id:e.pointerId};onScrubStart?.();e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(scrub.current?.id===e.pointerId)adjust(e);}} onPointerUp={e=>{if(scrub.current?.id===e.pointerId){adjust(e);end(false);}}} onPointerCancel={()=>end(true)} onLostPointerCapture={()=>end(true)}>{label}</span>
 <input aria-label={label} aria-invalid={invalid||undefined} type="text" inputMode="decimal" placeholder={value===null?"Mixed":undefined} value={editing?draft:display(value)}
 onFocus={e=>{setDraft(display(value));setEditing(true);setInvalid(false);e.currentTarget.select();}} onChange={e=>{setDraft(e.target.value);setInvalid(false);}}
 onBlur={()=>{if(skipBlur.current){skipBlur.current=false;return;}if(editing)finish();}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();const n=parseNumeric(draft);if(n===null){setInvalid(true);return;}skipBlur.current=true;finish();e.currentTarget.blur();}else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();skipBlur.current=true;setEditing(false);setInvalid(false);e.currentTarget.blur();}else if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();const n=norm((parseNumeric(draft)??value??mixedBase)+(e.key==="ArrowUp"?1:-1)*step*(e.shiftKey?10:e.altKey?.1:1));setDraft(display(n));}}}/>
 </div>;
}
