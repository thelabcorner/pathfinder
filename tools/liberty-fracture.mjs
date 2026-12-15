// Offline mesh-space Boolean fracture renderer. The SVG contains sampled
// projections, never a screen-space cut or an animated flat silhouette.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const I=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const mul=(a,b)=>Array.from({length:16},(_,i)=>{let s=0;for(let k=0;k<4;k++)s+=a[k*4+i%4]*b[(i>>2)*4+k];return s;});
function matrix(n){
  if(n.matrix)return n.matrix;
  const [x,y,z,w]=n.rotation??[0,0,0,1],[a,b,c]=n.scale??[1,1,1],[tx,ty,tz]=n.translation??[0,0,0];
  return [(1-2*y*y-2*z*z)*a,(2*x*y+2*z*w)*a,(2*x*z-2*y*w)*a,0,(2*x*y-2*z*w)*b,(1-2*x*x-2*z*z)*b,(2*y*z+2*x*w)*b,0,(2*x*z+2*y*w)*c,(2*y*z-2*x*w)*c,(1-2*x*x-2*y*y)*c,0,tx,ty,tz,1];
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mulv=(a,s)=>a.map(v=>v*s);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mulv(a,1/(Math.hypot(...a)||1));
const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const smooth=(a,b,t)=>{const x=Math.max(0,Math.min(1,(t-a)/(b-a)));return x*x*(3-2*x);};
function hash(n){n=Math.imul(n^(n>>>16),0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return ((n^(n>>>16))>>>0)/4294967296;}
export const CUT_N=unit([1,-1,0]),CUT_D=-10, CROP=-52;
export function loadMesh(filename){
  const bytes=readFileSync(filename);
  if(bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2)throw Error("Expected GLB 2");
  const jl=bytes.readUInt32LE(12),g=JSON.parse(bytes.subarray(20,20+jl)),bin=bytes.subarray(28+jl);
  function accessor(i){
    const a=g.accessors[i],v=g.bufferViews[a.bufferView],dim={SCALAR:1,VEC3:3}[a.type],size={5121:1,5123:2,5125:4,5126:4}[a.componentType];
    if(!dim||!size||a.sparse||v.buffer!==0)throw Error("Unsupported GLB accessor");
    const stride=v.byteStride??dim*size,off=(v.byteOffset??0)+(a.byteOffset??0),f={5121:"readUInt8",5123:"readUInt16LE",5125:"readUInt32LE",5126:"readFloatLE"}[a.componentType];
    const out=a.componentType===5126?new Float32Array(a.count*dim):new Uint32Array(a.count*dim);
    for(let j=0;j<a.count;j++)for(let k=0;k<dim;k++)out[j*dim+k]=bin[f](off+j*stride+k*size);return out;
  }
  const parts=[],min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  let inputTriangles=0;
  function walk(i,parent){
    const n=g.nodes[i],m=mul(parent,matrix(n));
    if(n.mesh!==undefined)for(const p of g.meshes[n.mesh].primitives){
      if((p.mode??4)!==4||p.extensions?.KHR_draco_mesh_compression)throw Error("Expected triangles");
      const raw=accessor(p.attributes.POSITION),idx=p.indices===undefined?Uint32Array.from({length:raw.length/3},(_,i)=>i):accessor(p.indices);
      for(let j=0;j<raw.length;j+=3){const x=raw[j],y=raw[j+1],z=raw[j+2];
        raw[j]=m[0]*x+m[4]*y+m[8]*z+m[12];raw[j+1]=m[1]*x+m[5]*y+m[9]*z+m[13];raw[j+2]=m[2]*x+m[6]*y+m[10]*z+m[14];
        for(let k=0;k<3;k++){min[k]=Math.min(min[k],raw[j+k]);max[k]=Math.max(max[k],raw[j+k]);}}
      parts.push({raw,idx});inputTriangles+=idx.length/3;
    }for(const c of n.children??[])walk(c,m);
  }
  for(const i of g.scenes[g.scene??0].nodes)walk(i,I);
  const ext=max.map((v,i)=>v-min[i]),center=max.map((v,i)=>(v+min[i])/2),up=ext.indexOf(Math.max(...ext)),scale=220/ext[up];
  // Weld into subpixel clusters in world units; shared edges have shared
  // vertices. This is a display LOD, not an exact reconstruction of the scan.
  const lod=.52,clusters=new Map(),verts=[],faces=[],seen=new Set();
  for(const {raw,idx} of parts){
    const map=new Uint32Array(raw.length/3);
    for(let j=0;j<raw.length;j+=3){
      let x=(raw[j]-center[0])*scale,y=(raw[j+1]-center[1])*scale,z=(raw[j+2]-center[2])*scale;
      if(up===2)[y,z]=[z,-y];else if(up===0)[x,y]=[-y,x];
      const key=[x,y,z].map(v=>Math.floor(v/lod)).join(",");
      let id=clusters.get(key);if(id===undefined){id=verts.length;clusters.set(key,id);verts.push([0,0,0,0]);}
      const q=verts[id];q[0]+=x;q[1]+=y;q[2]+=z;q[3]++;map[j/3]=id;
    }
    for(let j=0;j<idx.length;j+=3){const a=map[idx[j]],b=map[idx[j+1]],c=map[idx[j+2]];if(a===b||b===c||a===c)continue;
      const key=[a,b,c].sort((a,b)=>a-b).join(",");if(seen.has(key))continue;seen.add(key);faces.push([a,b,c]);}
  }
  const pos=verts.map(p=>p.slice(0,3).map(x=>x/p[3])),normal=pos.map(()=>[0,0,0]);
  for(const [a,b,c] of faces){const n=cross(sub(pos[b],pos[a]),sub(pos[c],pos[a]));for(const i of [a,b,c])for(let k=0;k<3;k++)normal[i][k]+=n[k];}
  const vv=pos.map((p,i)=>({p,n:unit(normal[i])}));
  const clip=(poly,n,d,side)=>{const out=[];for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=side*(dot(n,a.p)-d),db=side*(dot(n,b.p)-d);
    if(da>=0)out.push(a);
    if((da<0&&db>0)||(da>0&&db<0)){const t=da/(da-db);out.push({p:lerp(a.p,b.p,t),n:unit(lerp(a.n,b.n,t))});}
  }return out;};
  const meshes=[[],[]],sections=[];
  const cropSections=[[],[]];
  function segment(poly,n,d,out){const hit=[];for(let i=0;i<poly.length;i++){const a=poly[i].p,b=poly[(i+1)%poly.length].p,da=dot(n,a)-d,db=dot(n,b)-d;if(Math.abs(da)<1e-10)hit.push(a);if(da*db<0)hit.push(lerp(a,b,da/(da-db)));}if(hit.length===2&&Math.hypot(...sub(hit[0],hit[1]))>1e-8)out.push(hit);}
  for(const f of faces){
    const tri=f.map(i=>vv[i]);const poly=clip(tri,[0,1,0],CROP,1);if(poly.length<3)continue;
    segment(poly,CUT_N,CUT_D,sections);
    for(let k=0;k<2;k++){
      const side=k===0?-1:1,p=clip(poly,CUT_N,CUT_D,side);
      // Separate world-space bottom closure, not a screen crop.
      const bottom=[];for(const a of p)if(Math.abs(a.p[1]-CROP)<1e-8)bottom.push(a.p);
      if(bottom.length===2&&Math.hypot(...sub(bottom[0],bottom[1]))>1e-8)cropSections[k].push(bottom);
      for(let i=1;i+1<p.length;i++)meshes[k].push([p[0],p[i],p[i+1]]);
    }
  }
  function flatten(tris){const out=new Float32Array(tris.length*18);let i=0;for(const tri of tris)for(const v of tri){out.set(v.p,i);out.set(v.n,i+3);i+=6;}return out;}
  // Deterministic surface samples for three-dimensional disintegration.
  const grains=[];let area=0;const weighted=[];
  for(const tri of meshes[1]){area+=Math.hypot(...cross(sub(tri[1].p,tri[0].p),sub(tri[2].p,tri[0].p)))/2;weighted.push(area);}
  for(let i=0,j=0;i<4200;i++){
    const target=area*(i+.5)/4200;while(weighted[j]<target&&j+1<weighted.length)j++;
    const tri=meshes[1][j],r=Math.sqrt(hash(i*7+13)),s=hash(i*7+17),w=[1-r,r*(1-s),r*s];
    const p=[0,1,2].map(k=>tri.reduce((v,q,l)=>v+q.p[k]*w[l],0)),n=unit([0,1,2].map(k=>tri.reduce((v,q,l)=>v+q.n[k]*w[l],0)));
    grains.push({p,n,rank:hash(i*7+19),jitter:[hash(i*7+23)-.5,hash(i*7+29)-.5,hash(i*7+31)-.5]});
  }
  return {meshes:meshes.map(flatten),sections,cropSections,grains,stats:{sourceSha256:createHash("sha256").update(bytes).digest("hex"),inputTriangles,lodTriangles:faces.length,clippedTriangles:meshes.map(t=>t.length),cutSegments:sections.length,bottomSegments:cropSections.map(x=>x.length),voxelSize:lod,particles:grains.length}};
}

export function createRenderer(mesh,W,H){
  const depth=new Float32Array(W*H),value=new Float32Array(W*H),light=unit([-.48,.65,.68]);
  let last=-1,lastReport;
  const pscale=.96;
  function render(phase){
    if(phase===1)phase=0;if(phase===last)return value;last=phase;depth.fill(-Infinity);value.fill(0);
    const t=phase*16,spin=-2*Math.PI*(phase-.10*Math.sin(2*Math.PI*phase)),tilt=.10+.08*Math.sin(spin),ca=Math.cos(spin),sa=Math.sin(spin),ct=Math.cos(tilt),st=Math.sin(tilt);
    const split=smooth(1.45,3.1,t)*(1-smooth(12.1,14.2,t)),dissolve=smooth(4.1,7.7,t)*(1-smooth(8.7,11.45,t));
    const turn=.52*split,co=Math.cos(turn),si=Math.sin(turn),pivot=[0,0,0];
    const project=(x,y,z,k,nx=0,ny=0,nz=0)=>{
      if(k===1){const u=x-pivot[0],v=z-pivot[2];x=pivot[0]+co*u+si*v;z=pivot[2]-si*u+co*v;const q=co*nx+si*nz;nz=-si*nx+co*nz;nx=q;}
      const travel=(k===0?-7:25)*split;x+=CUT_N[0]*travel;y+=CUT_N[1]*travel;
      z+=(k===1?13:-4)*split;
      const u=ca*x+sa*z,v=-sa*x+ca*z;
      const xx=ca*nx+sa*nz,zz=-sa*nx+ca*nz,yy=ct*ny-st*zz,zv=st*ny+ct*zz;
      const shade=.16+.74*Math.max(0,xx*light[0]+yy*light[1]+zv*light[2])+.10*(1-Math.abs(zv));
      return [W*.48+pscale*u,H*.5-pscale*(ct*(y-23)-st*v),st*(y-23)+ct*v,shade];
    };
    const plot=(x,y,z,v)=>{if(x<0||y<0||x>=W||y>=H)return;const id=y*W+x;if(z>depth[id]){depth[id]=z;value[id]=Math.max(.05,Math.min(.98,v));}};
    function triangle(a,b,c,rank,k){
      if(k===1&&rank<dissolve)return;
      const [ax,ay,az,al]=a,[bx,by,bz,bl]=b,[cx,cy,cz,cl]=c;
      const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);if(Math.abs(det)<1e-9)return;
      const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),x1=Math.min(W-1,Math.floor(Math.max(ax,bx,cx)-.5)),y0=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),y1=Math.min(H-1,Math.floor(Math.max(ay,by,cy)-.5));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const u=((by-cy)*(x+.5-cx)+(cx-bx)*(y+.5-cy))/det,v=((cy-ay)*(x+.5-cx)+(ax-cx)*(y+.5-cy))/det,w=1-u-v;
        if(u<-.00001||v<-.00001||w<-.00001)continue;
        const z=u*az+v*bz+w*cz,shade=u*al+v*bl+w*cl;
        // Ink density follows 3-D light, not a flat pattern over the statue.
        plot(x,y,z,.92-.77*shade);
      }
    }
    for(let k=0;k<2;k++){const m=mesh.meshes[k];for(let i=0;i<m.length;i+=18){
      const rank=.6*hash(i/18+719)+.4*Math.max(0,Math.min(1,(m[i+1]-CROP)/125));
      if(k===1&&rank<dissolve)continue;
      const p=j=>project(m[j],m[j+1],m[j+2],k,m[j+3],m[j+4],m[j+5]);
      triangle(p(i),p(i+6),p(i+12),rank,k);
    }}
    // Cross-section fill: project the actual triangle/plane intersection
    // segments, pair scanline crossings with even/odd parity and depth-test
    // the planar cap. No screen-space plane is used to divide the statue.
    let oddRows=0,capPixels=0;
    function cap(segments,k,n,fracture){
      if(fracture&&split<.001)return;
      if(k===1&&dissolve>.995)return;
      const rows=Array.from({length:H},()=>[]);
      for(const [a,b] of segments){let p=project(...a,k,...n),q=project(...b,k,...n);p.push(a[2]+a[1]*.7);q.push(b[2]+b[1]*.7);if(p[1]>q[1])[p,q]=[q,p];if(q[1]-p[1]<1e-9)continue;
        for(let y=Math.max(0,Math.ceil(p[1]-.5));y<Math.min(H,Math.ceil(q[1]-.5));y++){const r=(y+.5-p[1])/(q[1]-p[1]);rows[y].push([p[0]+r*(q[0]-p[0]),p[2]+r*(q[2]-p[2]),p[3],p[4]+r*(q[4]-p[4])]);}}
      for(let y=0;y<H;y++){const row=rows[y].sort((a,b)=>a[0]-b[0]);if(row.length%2){oddRows++;continue;}
        for(let j=0;j<row.length;j+=2){const a=row[j],b=row[j+1];if(b[0]-a[0]<1e-8)continue;
          for(let x=Math.max(0,Math.ceil(a[0]-.5));x<Math.min(W,Math.ceil(b[0]-.5));x++){
            if(k===1&&hash(x+y*W+987)<dissolve)continue;
            const r=(x+.5-a[0])/(b[0]-a[0]),z=a[1]+r*(b[1]-a[1]);
            if(z>depth[y*W+x])capPixels++;
            const planeCoord=a[3]+r*(b[3]-a[3]),hatch=((planeCoord%5)+5)%5<1.1;
            plot(x,y,z,fracture?(hatch?.88:.32)-.12*a[2]:.92-.77*a[2]);
          }}}
    }
    for(let k=0;k<2;k++){cap(mesh.sections,k,mulv(CUT_N,k===0?1:-1),true);cap(mesh.cropSections[k],k,[0,-1,0],false);}
    let particles=0;
    if(dissolve>0.001)for(const g of mesh.grains){
      const birth=g.rank*.78;if(dissolve<=birth)continue;
      const a=(dissolve-birth)/(1-birth),fade=1-.85*smooth(.5,1,a);
      if(fade<=.01)continue;
      // Grain trajectories are object-space normal/tangential drift, then
      // the same rigid body and camera transform as the fractured mesh.
      const p=add(g.p,mulv(add(mulv(g.n,9),add(mulv(CUT_N,22),mulv(g.jitter,38))),a));
      const q=project(...p,1,...g.n);plot(Math.floor(q[0]),Math.floor(q[1]),q[2],(.83-.38*q[3])*fade);particles++;
    }
    lastReport={phase,t,spin,split,dissolve,capPixels,oddRows,particles,visible:value.reduce((n,v)=>n+Number(v>0),0)};
    return value;
  }
  return {render,report:()=>lastReport};
}
