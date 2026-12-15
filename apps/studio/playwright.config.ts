import {defineConfig} from "@playwright/test";
export default defineConfig({
 testDir:"./tests",timeout:45000,fullyParallel:false,workers:1,
 use:{baseURL:"http://127.0.0.1:4178/pathfinder/",viewport:{width:1440,height:900},headless:true,channel:process.env.PF_BROWSER_CHANNEL||undefined,screenshot:"only-on-failure",trace:"retain-on-failure"},
 webServer:{command:"node tests/serve.mjs",url:"http://127.0.0.1:4178/pathfinder/",reuseExistingServer:false,timeout:15000},
});
