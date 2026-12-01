// 导入 SNL50 周年特辑（特殊条目：season=50, ep=0）
import { loadSNL } from "./lib.mjs";
import { wiki, playlistItems } from "./data.mjs";

const SNL = loadSNL();
const URL_BASE = (process.env.LFNY_REVIEW_URL || "https://lfny.agtamts.uk").replace(/\/$/, "");

const SEASON = 50, EP = 0;
const PID = "PLS_gQd8UB-hIa5h1xViTe_gslNuVOAJVQ";
const DATE = "February 16, 2025";
const HOST = "SNL 50th Anniversary Special";

const wt = await wiki("Saturday Night Live 50th Anniversary Special");
const rows = SNL.wiki.episodeRows(wt);
const videos = playlistItems(PID);
const blocks = SNL.match(rows, videos);

const flat = [];
for (const b of blocks) {
  if (b.videos.length) {
    for (const v of b.videos) {
      flat.push({ wiki: b.wiki, cat: b.cat, grp: b.group, vid: v.vid, title: v.title,
        flags: b.flags || [], extra: !!b.extra, missing: false, wu: b.videos.length > 1 });
    }
  } else if (b.missing) {
    flat.push({ wiki: b.wiki, cat: b.cat, grp: b.group, vid: null, title: null,
      flags: [], extra: false, missing: true, wu: false });
  }
}

const payload = { season: SEASON, ep: EP, date: DATE, host: HOST, pid: PID,
  rows: flat, videos: videos.map(v => ({ vid: v.vid, title: v.title })) };

const r = await fetch(`${URL_BASE}/api/import`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
});
const j = await r.json();
console.log(`片段 ${rows.length} · 视频 ${videos.length} · 导入行 ${flat.length}`);
console.log(j.ok ? `✓ 导入成功 (rows=${j.rows} videos=${j.videos})` : `✗ ${JSON.stringify(j)}`);

// 打印匹配结果供核对
for (const b of blocks) {
  const vids = b.videos.map(v => v.vid).join(",");
  console.log(`  ${b.cat.padEnd(16)} ${(b.wiki||"").slice(0,45).padEnd(47)} ${vids ? "→ "+vids : (b.missing ? "→ 缺" : "")}`);
}
