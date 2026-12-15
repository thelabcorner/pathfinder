import {useEffect,useMemo,useState} from "react";
import {Box,ChevronDown,ChevronRight,Code2,Copy,Eye,EyeOff,FileCode2,Folder,ArrowUp,ArrowDown,Trash2,MousePointer2,Plus} from "lucide-react";
import {EDITABLE_ATTRS,findXmlNode,svgTree,changeXml,type XmlNode} from "./svgEditing";
type Props={xml:string;selected:string;onSelect:(key:string)=>void;onChange:(xml:string)=>void;onError:(message:string)=>void;onConvert:()=>void;onSource:()=>void};
export function SvgLayers({xml,selected,onSelect,onConvert,onSource}:Props){
 const tree=useMemo(()=>{try{return svgTree(xml);}catch{return null;}},[xml]);
 const [collapsed,setCollapsed]=useState<Set<string>>(new Set());
 const [query,setQuery]=useState("");
 const q=query.trim().toLowerCase();
 const match=(n:XmlNode):boolean=>!q||n.label.toLowerCase().includes(q)||n.tag.toLowerCase().includes(q)||n.children.some(match);
 function row(n:XmlNode,depth:number){
  if(!match(n))return null;
  const open=!!q||!collapsed.has(n.key),has=n.children.length>0,Icon=n.tag==="svg"?FileCode2:has?Folder:Box;
  return <div key={n.key} role="treeitem" aria-expanded={has?open:undefined} aria-selected={selected===n.key}>
   <div className={"svg-node layer-row"+(selected===n.key?" selected":"")} style={{paddingLeft:4+Math.min(depth,12)*11}}>
   <button className="svg-twisty" aria-label={(open?"Collapse ":"Expand ")+n.label} disabled={!has} onClick={()=>setCollapsed(s=>{const next=new Set(s);if(next.has(n.key))next.delete(n.key);else next.add(n.key);return next;})}>{has&&(open?<ChevronDown size={12}/>:<ChevronRight size={12}/>)}</button>
   <button className="svg-node-label" title={n.tag+" · "+n.label} onClick={()=>onSelect(n.key)}><Icon size={13}/><span>{n.label}</span>{n.label!==n.tag&&<small>{n.tag}</small>}</button>
   </div>{has&&open&&<div role="group">{n.children.map(c=>row(c,depth+1))}</div>}
  </div>;
 }
 return <><div className="svg-tree-actions"><button className="button" onClick={onSource}><Code2 size={13}/>Source</button><button className="button" title="Convert supported solid vectors into directly editable paths" onClick={onConvert}><MousePointer2 size={13}/>Convert</button></div><input className="svg-tree-search" aria-label="Find SVG element" placeholder="Find element…" value={query} onChange={e=>setQuery(e.target.value)}/><div className="svg-tree" role="tree" aria-label="SVG object tree">{tree?row(tree,0):<div className="empty">Invalid SVG</div>}</div></>;
}
function AttributeField({name,value,onCommit}:{name:string;value:string;onCommit:(v:string)=>void}){
 const [draft,setDraft]=useState(value),[dirty,setDirty]=useState(false);
 useEffect(()=>{setDraft(value);setDirty(false);},[value,name]);
 const submit=()=>{if(dirty&&draft!==value)onCommit(draft);setDirty(false);};
 const multiline=name==="d"||name==="points"||name==="style";
 return <div className={"svg-attribute"+(multiline?" multiline":"")}><label htmlFor={"svg-attr-"+name}>{name}</label>{multiline?<textarea id={"svg-attr-"+name} aria-label={"SVG "+name} value={draft} spellCheck={false} onChange={e=>{setDraft(e.target.value);setDirty(true);}} onBlur={submit} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();setDraft(value);setDirty(false);}if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();submit();}}}/>:<input id={"svg-attr-"+name} aria-label={"SVG "+name} value={draft} spellCheck={false} onChange={e=>{setDraft(e.target.value);setDirty(true);}} onBlur={submit} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();submit();}if(e.key==="Escape"){e.stopPropagation();setDraft(value);setDirty(false);}}}/>}</div>;
}
export function SvgProperties({xml,selected,onChange,onError,onSelect,onSource,onConvert}:Props){
 const tree=useMemo(()=>{try{return svgTree(xml);}catch{return null;}},[xml]),node=tree?findXmlNode(tree,selected):undefined;
 const [newAttr,setNewAttr]=useState(""),[newValue,setNewValue]=useState("");
 useEffect(()=>{setNewAttr("");setNewValue("");},[selected]);
 const apply=(action:Parameters<typeof changeXml>[2])=>{try{const next=changeXml(xml,selected,action);onChange(next);if(action.kind!=="attribute")onSelect(selected.split(".").slice(0,-1).join(".")||"0");}catch(e){onError(e instanceof Error?e.message:String(e));}};
 if(!node)return <div className="empty">Select an SVG element.</div>;
 const attrs=node.attrs.filter(a=>EDITABLE_ATTRS.includes(a.name));
 const missing=EDITABLE_ATTRS.filter(a=>!attrs.some(v=>v.name===a));
 const hidden=node.attrs.some(a=>a.name==="display"&&a.value==="none");
 return <div className="svg-properties"><div className="svg-node-head"><FileCode2 size={16}/><div><strong>{node.label}</strong><small>{"<"+node.tag+">"}</small></div></div>
 <div className="svg-tree-actions"><button className="button" aria-label="Toggle SVG visibility" disabled={selected==="0"} onClick={()=>apply({kind:"attribute",name:"display",value:hidden?"":"none"})}>{hidden?<EyeOff size={14}/>:<Eye size={14}/>}</button><button className="button" aria-label="Duplicate SVG element" disabled={selected==="0"} onClick={()=>apply({kind:"duplicate"})}><Copy size={14}/></button><button className="button" aria-label="Bring SVG element forward" disabled={selected==="0"} onClick={()=>apply({kind:"forward"})}><ArrowUp size={14}/></button><button className="button" aria-label="Send SVG element backward" disabled={selected==="0"} onClick={()=>apply({kind:"backward"})}><ArrowDown size={14}/></button><button className="button" aria-label="Delete SVG element" disabled={selected==="0"} onClick={()=>apply({kind:"delete"})}><Trash2 size={14}/></button></div>
 {attrs.map(a=><AttributeField key={selected+":"+a.name} name={a.name} value={a.value} onCommit={value=>apply({kind:"attribute",name:a.name,value})}/>)}
 <div className="svg-add-attribute"><select aria-label="Add SVG attribute" value={newAttr} onChange={e=>setNewAttr(e.target.value)}><option value="">Add attribute…</option>{missing.map(a=><option key={a}>{a}</option>)}</select>{newAttr&&<div className="row"><input aria-label="New SVG attribute value" value={newValue} onChange={e=>setNewValue(e.target.value)}/><button className="icon-button" aria-label="Set SVG attribute" disabled={!newValue.trim()} onClick={()=>{apply({kind:"attribute",name:newAttr,value:newValue});setNewAttr("");setNewValue("");}}><Plus size={14}/></button></div>}</div>
 <div className="svg-tree-actions"><button className="button" aria-label="Edit SVG source" onClick={onSource}><Code2 size={13}/>Source</button><button className="button" onClick={onConvert}><MousePointer2 size={13}/>Convert</button></div>
 <div className="hint">Edits preserve XML structure and render in an isolated SVG image.</div></div>;
}
