// 把自动生成的顺序推送到核对后台（丙）
//   LFNY_REVIEW_URL=https://lfny-review.xxx.workers.dev node tools/push-review.mjs [51] [50] [52]
// 不传季数则默认 50 51 52
import { ROOT, loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";

const SNL = loadSNL();
const URL_BASE = (process.env.LFNY_REVIEW_URL || "").replace(/\/$/, "");
if (!URL_BASE) { console.error("先设 LFNY_REVIEW_URL"); process.exit(1); }

const seasons = process.argv.slice(2).map(Number).filter(Boolean).length
  ? process.argv.slice(2).map(Number)
  : [50, 51, 52];

let ok = 0;
for (const season of seasons) {
  const map = playlistMap(season);
  const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), season);
  if (!guide) continue;
  for (const hit of Object.values(map).sort((a, b) => a.ep - b.ep)) {
    const date = guide[hit.ep];
    if (!date) continue;
    const rows = SNL.wiki.episodeRows(await wiki(date));
    if (rows.length < 5) continue;
    const videos = playlistItems(hit.pid);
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
    if (j && j.ok) { ok++; console.log(`S${season}E${hit.ep} → rows=${j.rows} videos=${j.videos}`); }
    else if (j) console.log(`S${season}E${hit.ep} → 失败：${j.error}`);
  }
}
console.log(`\n导入完成：${ok} 期成功`);
