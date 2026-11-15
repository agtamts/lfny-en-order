
import { loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";
const SNL = loadSNL();
const map = playlistMap(51);
for (const ep of [1, 3, 16]) {
  const hit = map["51/"+ep]; if (!hit) { console.log("no playlist for", ep); continue; }
  const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), 51);
  const rows = SNL.wiki.episodeRows(await wiki(guide[ep]));
  const videos = playlistItems(hit.pid);
  const blocks = SNL.match(rows, videos);
  const placed = new Set(blocks.flatMap(b => b.videos.map(v => v.vid)));
  const dropped = videos.filter(v => !placed.has(v.vid));
  console.log(`S51E${ep}: 片单 ${videos.length} 条 → 输出 ${placed.size} 条，丢失 ${dropped.length}`);
  dropped.forEach(v => console.log("    丢:", v.title));
}
