// 生成"存疑行清单"：把所有 ? 标记、extra、未上传的行导出，供人工核对（甲）
//   node tools/review.mjs
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";

const SNL = loadSNL();
const FLAG_NOTE = {
  alias: "简介别名匹配",
  "low-match": "相似度偏低",
  renamed: "靠改名兜上",
  "wu-order": "WU 内部顺序按上传序推断",
};

const out = [];
let flaggedRows = 0, wuGroups = 0, extras = 0, missing = 0, missingMusic = 0;

for (const season of [50, 51, 52]) {
  const map = playlistMap(season);
  const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), season);
  if (!guide) continue;
  const eps = Object.values(map).sort((a, b) => a.ep - b.ep);
  for (const hit of eps) {
    const date = guide[hit.ep];
    if (!date) continue;
    const rows = SNL.wiki.episodeRows(await wiki(date));
    if (rows.length < 5) continue;
    const videos = playlistItems(hit.pid);
    const blocks = SNL.match(rows, videos);
    const epId = `S${season}E${hit.ep}`;
    const items = [];

    let n = 0;
    for (const b of blocks) {
      n++;
      const id = `${epId}-${String(n).padStart(2, "0")}`;
      if (b.videos.length > 1 && (b.flags || []).includes("wu-order")) {
        wuGroups++;
        items.push({
          id, type: "wu-group", wiki: b.wiki, cat: b.cat,
          clips: b.videos.map((v, i) => ({ pos: i + 1, title: v.title })),
        });
      } else if ((b.flags || []).some(f => f !== "wu-order")) {
        const fs = b.flags.filter(f => f !== "wu-order");
        flaggedRows++;
        items.push({
          id, type: "flagged", flags: fs, wiki: b.wiki, cat: b.cat,
          got: b.videos.map(v => v.title),
        });
      } else if (b.extra) {
        extras++;
        items.push({ id, type: "extra", got: b.videos.map(v => v.title) });
      } else if (b.missing) {
        missing++;
        if (b.cat === "Music Performance") { missingMusic++; continue; }   // 音乐表演 SNL 基本不传，属正常
        items.push({ id, type: "missing", wiki: b.wiki, cat: b.cat });
      }
    }
    if (items.length) out.push({ ep: epId, host: hit.host, date, items });
  }
}

writeFileSync(path.join(ROOT, "tools/review/flagged.json"), JSON.stringify(out, null, 1));

let md = "# LFNY en order · 存疑行核对清单\n\n";
md += `共 ${out.length} 期有存疑项：**${flaggedRows} 条存疑行 / ${wuGroups} 组 WU / ${extras} 条 extra / ${missing - missingMusic} 条未上传（非音乐）**（另有 ${missingMusic} 条音乐表演未上传，属正常，已略去）\n\n`;
md += "只看下面这些，标题一模一样的行基本不会错，不用核。\n\n";
for (const e of out) {
  md += `## ${e.ep} · ${e.host}（${e.date}）\n\n`;
  for (const it of e.items) {
    if (it.type === "wu-group") {
      md += `- **\`${it.id}\` [WU 组内顺序]** \`${it.wiki}\`（${it.clips.length} 条，按上传序推断）：\n`;
      it.clips.forEach(c => { md += `    ${c.pos}. ${c.title}\n`; });
    } else if (it.type === "flagged") {
      const note = it.flags.map(f => FLAG_NOTE[f] || f).join("+");
      md += `- **\`${it.id}\` [${note}]** \`${it.wiki}\` → 现在配的是 "${it.got.join(" / ")}"\n`;
    } else if (it.type === "extra") {
      md += `- \`${it.id}\` [片单有、维基没有] "${it.got.join(" / ")}"\n`;
    } else if (it.type === "missing") {
      md += `- \`${it.id}\` [维基有、片单没有] \`${it.wiki}\`\n`;
    }
  }
  md += "\n";
}
writeFileSync(path.join(ROOT, "tools/review/清单.md"), md);
console.log(md);
