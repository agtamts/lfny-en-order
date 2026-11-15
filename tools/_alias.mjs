
import { loadSNL } from "./lib.mjs";
import { wiki, playlistItems, playlistMap } from "./data.mjs";
const SNL = loadSNL();
const map = playlistMap(51);
const guide = SNL.wiki.parseGuide(await wiki("Episode Guide"), 51);
for (const ep of [1, 3]) {
  const rows = SNL.wiki.episodeRows(await wiki(guide[ep]));
  const videos = playlistItems(map["51/"+ep].pid);
  const out = SNL.match(rows, videos);
  console.log(`\n=== S51E${ep}  片单 ${videos.length} 条 / 输出 ${out.length} 块`);
  for (const b of out) {
    const t = b.title || (b.missing && b.missing.title) || "(no title)";
    const clip = b.videos && b.videos[0];
    console.log(`  ${(b.cat||"?").padEnd(12)} ${t.slice(0,44).padEnd(46)} <- ${clip ? clip.title.slice(0,40) : "—"}${b.extra ? "  [EXTRA]" : ""}${b.missing ? "  (未上传)" : ""}`);
  }
}
