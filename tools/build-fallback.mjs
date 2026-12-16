// 重新生成 extension/fallback.json（维基取不到时的兜底顺序）
//   node tools/build-fallback.mjs            # 频道页能拿到的所有季
//   node tools/build-fallback.mjs --season 51
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { ROOT, loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";

const SNL = loadSNL();
const OUT = path.join(ROOT, "extension/fallback.json");
const si = process.argv.indexOf("--season");
const onlySeasons = si > 0 ? process.argv[si + 1].split(",").map(Number) : null;   // --season 51,52

const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const map = Object.fromEntries(Object.entries(
  (onlySeasons || [null]).reduce((acc, s) => { Object.assign(acc, playlistMap(s)); return acc; }, {})
));
const keys = Object.keys(map).sort((a, b) => {
  const [as, ae] = a.split("/").map(Number), [bs, be] = b.split("/").map(Number);
  return as - bs || ae - be;
});
console.log(`准备生成 ${keys.length} 期` + (onlySeasons ? `（第 ${onlySeasons.join("/")} 季）` : ""));

const out = onlySeasons ? { ...existing } : {};
let ok = 0, skip = 0;

for (const k of keys) {
  const { pid, season, ep } = map[k];
  try {
    const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), season);
    const date = guide && guide[ep];
    if (!date) { console.log(`跳过 S${season}E${ep}：无日期`); skip++; continue; }
    const rows = SNL.wiki.episodeRows(await wiki(date));
    if (rows.length < 5) { console.log(`跳过 S${season}E${ep}：维基行太少`); skip++; continue; }
    const blocks = SNL.match(rows, playlistItems(pid));
    out[pid] = {
      label: `S${season}E${ep}`,
      season, ep,
      blocks: blocks.map(b => ({
        wiki: b.wiki, cat: b.cat, group: b.group, ...(b.extra ? { extra: true } : {}),
        videos: b.videos.map(v => ({ vid: v.vid, title: v.title })),
      })),
    };
    ok++;
    console.log(`S${season}E${ep} → ${blocks.length} 块`);
  } catch (e) {
    console.log(`✗ S${season}E${ep}: ${e.message}`);
    skip++;
  }
}

writeFileSync(OUT, JSON.stringify(out, null, 0));
const videos = Object.values(out).reduce((n, x) => n + x.blocks.reduce((m, b) => m + b.videos.length, 0), 0);
console.log(`\n写入 ${path.relative(ROOT, OUT)}：${Object.keys(out).length} 期 / ${videos} 条视频（成功 ${ok}，跳过 ${skip}）`);
