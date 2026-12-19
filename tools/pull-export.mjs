// 从核对后台导出「已核准」的期，覆盖进 extension/fallback.json（人工核准 > 自动生成）
//   node tools/pull-export.mjs          # 直接写入
//   node tools/pull-export.mjs --dry    # 只打印会覆盖哪些期
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./lib.mjs";

const URL_BASE = (process.env.LFNY_REVIEW_URL || "https://lfny.agtamts.uk").replace(/\/$/, "");
const OUT = path.join(ROOT, "extension/fallback.json");
const DRY = process.argv.includes("--dry");

const res = await fetch(`${URL_BASE}/api/export`);
if (!res.ok) { console.error("导出失败 HTTP", res.status); process.exit(1); }
const eps = await res.json();

const out = JSON.parse(readFileSync(OUT, "utf8"));
let n = 0;
for (const e of eps) {
  if (!e.pid) continue;
  // 扁平的 rows → blocks：连续相同 (wiki, cat, grp, extra) 的行合并成一段
  const blocks = [];
  let cur = null;
  for (const r of e.rows) {
    const key = `${r.segment_id ?? ""}:${r.wiki}\u0000${r.cat}\u0000${r.grp}\u0000${r.extra ? 1 : 0}`;
    if (!cur || cur.key !== key) {
      cur = { key, wiki: r.wiki, cat: r.cat, group: r.extra ? 3 : (r.grp || 0), videos: [] };
      if (r.extra) cur.extra = true;
      blocks.push(cur);
    }
    if (r.vid) cur.videos.push({ vid: r.vid, title: r.title || r.vid });
  }
  const clean = blocks.map(({ key, ...b }) => b);
  out[e.pid] = {
    label: `S${e.season}E${e.ep}`,
    season: e.season,
    ep: e.ep,
    approved: true,
    blocks: clean,
  };
  const vids = clean.reduce((m, b) => m + b.videos.length, 0);
  console.log(`S${e.season}E${e.ep} → ${clean.length} 块 / ${vids} 视频`);
  n++;
}
if (!DRY) writeFileSync(OUT, JSON.stringify(out, null, 0));
console.log(`\n${DRY ? "[dry] 未写入" : "已写入"} fallback.json：覆盖 ${n} 期核准数据，总计 ${Object.keys(out).length} 期`);
