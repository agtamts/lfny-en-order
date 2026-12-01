// 爬 saturdaynightfind.com 的「片段 → YouTube 视频」对照表，作为核对后台的参考源。
//   node tools/crawl-find.mjs [50] [51] [52]   → 写 tools/find-reference.json
// 输出结构：{ "50": { "1": [{t, vid}], ... }, ... }  （vid 为 null = 该站标"官方频道无此视频"）
import { writeFileSync, existsSync } from "node:fs";
import { ROOT, sleep } from "./lib.mjs";

const BASE = "https://saturdaynightfind.com";
const UA = "Mozilla/5.0";
const seasons = process.argv.slice(2).map(Number).filter(Boolean).length
  ? process.argv.slice(2).map(Number)
  : [50, 51, 52];

async function get(path, tries = 3) {
  for (let t = 0; t < tries; t++) {
    try {
      const r = await fetch(BASE + path, { headers: { "User-Agent": UA } });
      if (r.ok) return await r.text();
      if (r.status === 404) return null;
    } catch {}
    await sleep(400 * (t + 1));
  }
  return null;
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

const sketchVid = html => (html && html.match(/youtube\.com\/watch\?v=([A-Za-z0-9_-]{6,})/) || [, null])[1];
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">");

const ref = {};
for (const season of seasons) {
  const seasonPage = await get(`/browse/season/${season}`);
  if (!seasonPage) { console.log(`S${season} 无数据，跳过`); continue; }
  const eps = [...seasonPage.matchAll(/href="\/episode\/(\d+)\/(\d+)"/g)].map(m => [+m[1], +m[2]]);
  const seen = new Set(), epList = [];
  for (const [s, e] of eps) { const k = s + "-" + e; if (!seen.has(k)) { seen.add(k); epList.push([s, e]); } }
  console.log(`S${season}: ${epList.length} 期`);
  ref[season] = {};
  for (const [s, e] of epList) {
    const epPage = await get(`/episode/${s}/${e}`);
    if (!epPage) { console.log(`  S${s}E${e} 页面抓取失败`); continue; }
    const segs = [...epPage.matchAll(/href="(\/sketch\/[^"]+)"[^>]*>([^<]+)<\/a>/g)]
      .map(m => ({ slug: m[1], t: decode(m[2].trim()) }));
    const withVid = await pool(segs, 12, async seg => ({ t: seg.t, vid: sketchVid(await get(seg.slug)) }));
    ref[season][e] = withVid;
    console.log(`  S${s}E${e}: ${withVid.length} 段，${withVid.filter(x => x.vid).length} 有视频`);
  }
}

const outPath = ROOT + "/tools/find-reference.json";
writeFileSync(outPath, JSON.stringify(ref));
console.log(`\n写入 ${outPath}（${(JSON.stringify(ref).length / 1024).toFixed(0)} KB）`);
