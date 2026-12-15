import {execFileSync} from "node:child_process";
import {mkdtempSync,cpSync,writeFileSync,readdirSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
const studio=resolve(fileURLToPath(new URL("../",import.meta.url)));
const root=resolve(studio,"../..");
const git=(cwd,...args)=>execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","inherit"]}).trim();
const run=(cwd,cmd,args)=>execFileSync(cmd,args,{cwd,stdio:"inherit",shell:process.platform==="win32"});
const origin=git(root,"remote","get-url","origin");
const sha=git(root,"rev-parse","HEAD");
const sourcePaths=["apps/studio","src","Cargo.toml","Cargo.lock","typescript/src"];
if(git(root,"status","--porcelain","--untracked-files=all","--",...sourcePaths))throw Error("Commit all studio and engine source changes before publishing.");
const upstream=git(root,"ls-remote","--heads","origin","main").split(/\s/)[0];
if(upstream!==sha)throw Error("Push the source commit to origin/main before publishing.");
run(studio,"npm",["ci","--no-audit","--no-fund"]);
run(studio,"npm",["run","wasm"]);
run(studio,"npm",["run","build"]);
const temp=mkdtempSync(join(tmpdir(),"pathfinder-pages-"));
try{
 git(temp,"init","-q","-b","gh-pages");
 git(temp,"config","user.name",git(root,"config","user.name"));
 git(temp,"config","user.email",git(root,"config","user.email"));
 git(temp,"remote","add","origin",origin);
 if(git(temp,"ls-remote","--heads","origin","gh-pages")){
  git(temp,"fetch","--depth=1","origin","gh-pages");git(temp,"checkout","-B","gh-pages","FETCH_HEAD");
  for(const entry of readdirSync(temp))if(entry!==".git")rmSync(join(temp,entry),{recursive:true,force:true});
 }
 for(const entry of readdirSync(join(studio,"dist")))cpSync(join(studio,"dist",entry),join(temp,entry),{recursive:true});
 writeFileSync(join(temp,".nojekyll"),"");
 writeFileSync(join(temp,"studio-build.json"),JSON.stringify({source_commit:sha,source:"apps/studio",built_at:new Date().toISOString()},null,2)+"\n");
 git(temp,"add","--all");
 git(temp,"commit","-m","Publish Pathfinder Studio from "+sha.slice(0,12));
 console.log(git(temp,"push","origin","HEAD:refs/heads/gh-pages"));
 console.log("Published static branch:",git(temp,"rev-parse","HEAD"));
}finally{rmSync(temp,{recursive:true,force:true});}
