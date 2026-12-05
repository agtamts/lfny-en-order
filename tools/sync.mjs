// 一键同步：导入顺序 + 音乐表演自动化
//   node tools/sync.mjs [--dry] [50] [51] [52]
// --dry 只对音乐环节生效（导入始终执行）；不传季数默认 50 51 52
import { spawnSync } from "node:child_process";
import { ROOT } from "./lib.mjs";

const argv = process.argv.slice(2);
const dry = argv.includes("--dry");
const seasons = argv.filter(a => a !== "--dry");

const run = (script, args) => {
  const r = spawnSync("node", [ROOT + "/tools/" + script, ...args], { stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`\n${script} 失败（exit ${r.status}），终止。`);
    process.exit(r.status || 1);
  }
};

console.log("=== 1/2 导入顺序（push-review）===");
run("push-review.mjs", seasons);

console.log("\n=== 2/2 音乐表演自动化（find-music）===");
run("find-music.mjs", dry ? ["--dry", ...seasons] : seasons);
