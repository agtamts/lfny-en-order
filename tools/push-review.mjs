// 把自动生成的顺序推送到核对后台（丙），并附 saturdaynightfind.com 的参考对照。
//   LFNY_REVIEW_URL=https://lfny.agtamts.uk node tools/push-review.mjs [51] [50] [52]
// 不传季数则默认 50 51 52
import { readFileSync, existsSync } from "node:fs";
import { ROOT, loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";

const SNL = loadSNL();
const URL_BASE = (process.env.LFNY_REVIEW_URL || "https://lfny.agtamts.uk").replace(/\/$/, "");

// 参考源：saturdaynightfind.com 的「片段 → 视频」对照（tools/crawl-find.mjs 生成）
const FIND_REF = (() => {
  const p = ROOT + "/tools/find-reference.json";
  if (!existsSync(p)) { console.log("(无 find-reference.json，跳过 find 对照；先跑 node tools/crawl-find.mjs)"); return {}; }
  return JSON.parse(readFileSync(p, "utf8"));
})();

const seasons = process.argv.slice(2).map(Number).filter(Boolean).length
  ? process.argv.slice(2).map(Number)
  : [50, 51, 52];

// 标题归一化：小写、去非字母数字、合并空白
const norm = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// 用我们的 wiki 标题去 find 的分段里找对应项；返回 { matched, vid }（vid 可为 null = find 标"无视频"）
function matchFind(wiki, findSegs) {
  const nw = norm(wiki);
  if (!nw) return { matched: false, vid: null };
  let best = null, bestLen = 0;
  for (const s of findSegs) {
    const ns = norm(s.t);
    if (!ns) continue;
    if (ns === nw) return { matched: true, vid: s.vid || null };          // 精确命中，直接返回
    if (nw.includes(ns) || ns.includes(nw)) {                             // 子串命中，取更长者
      if (ns.length > bestLen) { bestLen = ns.length; best = s; }
    }
  }
  return best ? { matched: true, vid: best.vid || null } : { matched: false, vid: null };
}

let ok = 0;
for (const season of seasons) {
  const map = playlistMap(season);
  const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), season);
  if (!guide) continue;
  const findSeason = FIND_REF[String(season)] || {};
  for (const hit of Object.values(map).sort((a, b) => a.ep - b.ep)) {
    const date = guide[hit.ep];
    if (!date) continue;
    const rows = SNL.wiki.episodeRows(await wiki(date));
    if (rows.length < 5) continue;
    const videos = playlistItems(hit.pid);
    const blocks = SNL.match(rows, videos);
    const findEp = findSeason[String(hit.ep)] || [];

    const flat = [];
    for (const b of blocks) {
      if (b.videos.length) {
        for (const v of b.videos) {
          const f = matchFind(b.wiki, findEp);
          flat.push({ wiki: b.wiki, cat: b.cat, grp: b.group, vid: v.vid, title: v.title,
            flags: b.flags || [], extra: !!b.extra, missing: false, wu: b.videos.length > 1,
            find_vid: f.matched ? (f.vid || null) : null,
            find_diff: f.matched && (v.vid || null) !== (f.vid || null) ? 1 : 0 });
        }
      } else if (b.missing) {
        const f = matchFind(b.wiki, findEp);
        flat.push({ wiki: b.wiki, cat: b.cat, grp: b.group, vid: null, title: null,
          flags: [], extra: false, missing: true, wu: false,
          find_vid: f.matched ? (f.vid || null) : null,
          find_diff: f.matched && (f.vid || null) ? 1 : 0 });
      }
    }

    // find_vid → 标题（用我们的片单视频列表查）
    for (const row of flat) {
      if (row.find_vid) {
        row.find_title = (videos.find(v => v.vid === row.find_vid) || {}).title || null;
      } else {
        row.find_title = null;
      }
    }

    const payload = { season, ep: hit.ep, date, host: hit.host, pid: hit.pid,
      rows: flat, videos: videos.map(v => ({ vid: v.vid, title: v.title })) };
    let j = null;
    for (let t = 0; t < 3 && !j; t++) {
      const r = await fetch(`${URL_BASE}/api/import`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const txt = await r.text();
      try { j = JSON.parse(txt); }
      catch { if (t === 2) { console.log(`S${season}E${hit.ep} → ${r.status} 非 JSON 响应：${txt.slice(0, 120)}`); break; } }
    }
    const ndiff = flat.filter(x => x.find_diff).length;
    if (j && j.ok) { ok++; console.log(`S${season}E${hit.ep} → rows=${j.rows} videos=${j.videos} (find 不一致 ${ndiff})`); }
    else if (j) console.log(`S${season}E${hit.ep} → 失败：${j.error}`);
  }
}
console.log(`\n导入完成：${ok} 期成功`);
