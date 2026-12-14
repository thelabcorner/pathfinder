// ES3 function body for COMTool script.eval. cases and evidencePath supplied
// as literal variables by the Node runner. Only owns a new scratch document.
function json(v) {
  if (v === null || v === undefined) return "null";
  var t=typeof v,i,k,a=[],s,c,n;
  if(t==="number")return isFinite(v)?String(v):"null";
  if(t==="boolean")return v?"true":"false";
  if(t==="string"){
    s='"';
    for(i=0;i<v.length;i++){c=v.charAt(i);n=v.charCodeAt(i);
      if(c==='"'||c==="\\")s+="\\"+c;
      else if(n<32)s+="\\u"+("0000"+n.toString(16)).slice(-4);else s+=c;}
    return s+'"';
  }
  if(v instanceof Array){for(i=0;i<v.length;i++)a.push(json(v[i]));return "["+a.join(",")+"]";}
  for(k in v)if(v.hasOwnProperty(k))a.push(json(k)+":"+json(v[k]));
  return "{"+a.join(",")+"}";
}
function get(o,k){try{return o[k];}catch(e){return null;}}
function arr(v){if(v===null||v===undefined)return null;var a=[];for(var i=0;i<v.length;i++)a.push(Number(v[i]));return a;}
function string(v){return v===null||v===undefined?null:String(v);}
function rgb(a){var c=new RGBColor();c.red=a[0];c.green=a[1];c.blue=a[2];return c;}
function color(c){if(!c)return null;var t=string(get(c,"typename"));return t==="RGBColor"?{kind:t,rgb:[c.red,c.green,c.blue]}:{kind:t};}
function createPath(parent,s,style){
  var p=parent.pathItems.add(),a=[],i,z;
  for(i=0;i<s.points.length;i++)a.push(s.points[i].p);
  p.setEntirePath(a);p.closed=s.closed;p.filled=!!style.fill;p.stroked=!!style.stroke;
  if(style.fill)p.fillColor=rgb(style.fill);
  if(style.stroke){p.strokeColor=rgb(style.stroke);p.strokeWidth=style.strokeWidth||1;}
  if(style.evenodd!==undefined)p.evenodd=style.evenodd;
  for(i=0;i<s.points.length;i++){z=p.pathPoints[i];z.leftDirection=s.points[i]["in"];z.rightDirection=s.points[i].out;
    z.pointType=s.points[i].corner?PointType.CORNER:PointType.SMOOTH;}
  return p;
}
function makeOperand(g,s,i){
  var item,j;
  if(s.paths.length===1)item=createPath(g,s.paths[0],s);
  else {item=g.compoundPathItems.add();for(j=0;j<s.paths.length;j++)createPath(item,s.paths[j],s);}
  item.name="operand-"+i;return item;
}
function capture(item,depth){
  if(depth>16)throw Error("hierarchy depth");
  var type=string(item.typename),r={type:type,name:string(get(item,"name")),z:get(item,"zOrderPosition"),
    geometric:arr(get(item,"geometricBounds")),visible:arr(get(item,"visibleBounds")),control:arr(get(item,"controlBounds")),
    opacity:get(item,"opacity"),children:[]},i,p,child;
  if(type==="PathItem"){
    r.closed=item.closed;r.filled=item.filled;r.stroked=item.stroked;r.evenodd=get(item,"evenodd");
    r.area=get(item,"area");r.polarity=string(get(item,"polarity"));r.clipping=get(item,"clipping");
    r.fill=color(get(item,"fillColor"));r.stroke=color(get(item,"strokeColor"));r.strokeWidth=get(item,"strokeWidth");r.points=[];
    for(i=0;i<item.pathPoints.length;i++){p=item.pathPoints[i];r.points.push({p:arr(p.anchor),"in":arr(p.leftDirection),out:arr(p.rightDirection),type:string(p.pointType)});}
  }else if(type==="CompoundPathItem"){
    for(i=0;i<item.pathItems.length;i++)r.children.push(capture(item.pathItems[i],depth+1));
  }else if(type==="GroupItem"){
    r.clipped=get(item,"clipped");for(i=0;i<item.pageItems.length;i++){child=item.pageItems[i];if(child.parent==item)r.children.push(capture(child,depth+1));}
  }
  return r;
}
function snapshot(d){
  var roots=[],selection=[],i,items=d.activeLayer.pageItems,s=d.selection;
  for(i=0;i<items.length;i++)if(items[i].parent==d.activeLayer)roots.push(capture(items[i],0));
  for(i=0;s&&i<s.length;i++)selection.push(string(s[i].typename));
  return {roots:roots,selection:selection,pathCount:d.pathItems.length,compoundCount:d.compoundPathItems.length,groupCount:d.groupItems.length};
}
var baseline=app.documents.length,doc=null,file=new File(evidencePath),done=0,errors=0,cleanup=false;
if(file.exists)throw Error("Refusing to overwrite evidence");
file.encoding="UTF-8";if(!file.open("w"))throw Error("Cannot create evidence file");
function emit(v){if(!file.writeln(json(v)))throw Error("Evidence write failed");}
try {
  doc=app.documents.add(DocumentColorSpace.RGB,600,600);
  var layer=doc.activeLayer;
  layer.name="CR Pathfinder Research "+runId;
  function guard(){if(app.documents.length!==baseline+1||app.activeDocument!=doc||doc.activeLayer.name!=="CR Pathfinder Research "+runId)throw Error("Scratch document identity changed");}
  function clear(){guard();doc.selection=null;var remaining=layer.pageItems.length;while(layer.pageItems.length){layer.pageItems[0].remove();if(layer.pageItems.length>=remaining)throw Error("Scratch cleanup made no progress");remaining=layer.pageItems.length;}}
  emit({type:"header",schema:1,version:app.version,build:string(get(app,"buildNumber")),coordinateSystem:string(app.coordinateSystem),runId:runId,caseCount:cases.length,baselineDocuments:baseline,route:"group/live-pathfinder/expandStyle",preferencesModified:false});
  for(var i=0;i<cases.length;i++){
    var spec=cases[i],rec={type:"case",id:spec.id,spec:spec,stage:"build"},g,j,t=(new Date()).getTime();
    try{
      clear();g=layer.groupItems.add();g.name="case-"+spec.id;
      for(j=0;j<spec.operands.length;j++)makeOperand(g,spec.operands[j],j);
      rec.source=snapshot(doc);
      guard();doc.selection=null;g.selected=true;rec.stage="effect";
      app.executeMenuCommand(spec.command);app.redraw();guard();rec.live=snapshot(doc);
      rec.stage="expand";app.executeMenuCommand("expandStyle");app.redraw();guard();
      rec.expanded=snapshot(doc);rec.stage="complete";done++;
    }catch(e){rec.error=String(e);rec.line=get(e,"line");errors++;}
    rec.elapsedMs=(new Date()).getTime()-t;emit(rec);
    // Any document identity loss is fatal, even if a case handler caught it.
    guard();
  }
}finally{
  if(doc!==null&&app.documents.length===baseline+1&&app.activeDocument==doc&&doc.activeLayer.name==="CR Pathfinder Research "+runId){
    doc.close(SaveOptions.DONOTSAVECHANGES);cleanup=app.documents.length===baseline;
  }
  emit({type:"footer",completed:done,errors:errors,cleanup:cleanup,documentsAfter:app.documents.length});
  file.close();
}
return {completed:done,errors:errors,cleanup:cleanup,documentsAfter:app.documents.length};