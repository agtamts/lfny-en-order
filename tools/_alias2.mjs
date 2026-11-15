
import { loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";
const SNL = loadSNL();
const map = playlistMap(51);
const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), 51);
for (const ep of [1,3]) {
  const rows = SNL.wiki.episodeRows(await wiki(guide[ep]));
  const videos = playlistItems(map["51/"+ep].pid);
  const out = SNL.match(rows, videos);
  const placed = out.flatMap(b => (b.videos||[]).map(v=>v.vid));
  const uniq = new Set(placed);
  console.log(`\nE${ep}: 片单 ${videos.length} / 块 ${out.length} / 落位视频 ${uniq.size}`);
  console.log("键:", Object.keys(out[0]).join(","));
  console.log("未落位:", videos.filter(v=>!uniq.has(v.vid)).map(v=>v.title));
  out.filter(b=>b.extra).forEach(b=>console.log("EXTRA:", b.title, "|", JSON.stringify(b).slice(0,120)));
  out.filter(b=>/Kid From Number/.test(b.title||"")).forEach(b=>console.log("别名行:", b.title, "->", (b.videos||[]).map(v=>v.title)));
}
