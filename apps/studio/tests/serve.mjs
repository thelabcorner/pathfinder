import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root=path.resolve("dist");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".wasm":"application/wasm",".woff2":"font/woff2",".svg":"image/svg+xml"};
http.createServer((req,res)=>{const u=new URL(req.url,"http://localhost");if(!u.pathname.startsWith("/pathfinder/")){res.writeHead(404).end();return;}const target=path.resolve(root,decodeURIComponent(u.pathname.slice("/pathfinder/".length))||"index.html");if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.writeHead(404).end();return;}res.writeHead(200,{"Content-Type":mime[path.extname(target)]||"application/octet-stream"});fs.createReadStream(target).pipe(res);}).listen(4178,"127.0.0.1");
