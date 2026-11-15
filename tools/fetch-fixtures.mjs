// 抓「维基行 + 片单条目」存成 fixtures，供回归测试用
//   node tools/fetch-fixtures.mjs 51:17 51:20 52:5
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";

const SNL = loadSNL();
const FIX = path.join(ROOT, "tools/fixtures");
mkdirSync(FIX, { recursive: true });

const args = process.argv.slice(2);
if (!args.length) {
  console.log("用法: node tools/fetch-fixtures.mjs 51:17 51:20 52:5");
  process.exit(1);
}

const map = await playlistMap();
console.log("频道页解析到", Object.keys(map).length, "期");

for (const a of args) {
  const [season, ep] = a.split(":").map(Number);
  const hit = map[`${season}/${ep}`];
  if (!hit) { console.log(`跳过 S${season}E${ep}：频道页没找到`); continue; }
  const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), season);
  const date = guide && guide[ep];
  if (!date) { console.log(`跳过 S${season}E${ep}：剧集表里没日期`); continue; }
  const rows = SNL.wiki.episodeRows(await wiki(date));
  const videos = playlistItems(hit.pid);
  const blocks = SNL.match(rows, videos);
  const fixture = {
    season, ep, date, playlist: hit.pid, host: hit.host,
    rows, videos,
    expected: blocks.flatMap(b => b.videos.map(v => v.vid)),
  };
  const f = path.join(FIX, `s${season}e${ep}.json`);
  writeFileSync(f, JSON.stringify(fixture, null, 1));
  console.log(`S${season}E${ep} → ${blocks.length} 块 / ${fixture.expected.length} 条视频，写入 ${path.relative(ROOT, f)}`);
}
