import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
const vendor = (path:string) => fileURLToPath(new URL("./vendor/zoomport/"+path,import.meta.url));
export default defineConfig({
 base:"./",
 resolve:{alias:{"@zoomport/core":vendor("core/index.ts"),"@zoomport/dom/input":vendor("dom/input.ts"),"@zoomport/dom/adapters":vendor("dom/adapters.ts")}},
 build:{target:"es2022"},
 worker:{format:"es"}
});
