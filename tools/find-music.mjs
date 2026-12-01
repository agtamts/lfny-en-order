// 音乐表演自动化：给没有视频的音乐片段，去歌手官方 YouTube 频道找「Live at SNL」。
//   node tools/find-music.mjs [--dry] [50] [51] [52]
// 不带 --dry 会直接把找到的视频链接到后台；--dry 只打印不落库。
// 匹配条件：结果频道名 ≈ 歌手名（官方账号）且标题含 "live" + "snl" + 歌名；找不到就跳过。
import { loadSNL, ROOT } from "./lib.mjs";
import { ytDlp } from "./data.mjs";

const URL_BASE = (process.env.LFNY_REVIEW_URL || "https://lfny.agtamts.uk").replace(/\/$/, "");
const DRY = process.argv.includes("--dry");
const SEASONS = process.argv.slice(2).map(Number).filter(Boolean);

const MG_RE = /(.+?)\s+perform(?:ed|s)?\s+(?:a medley(?:\s+of)?\s+)?["\u201c](.+?)["\u201d]/;
const norm = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const get = async u => (await fetch(u)).json();
const post = async (u, o) => (await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) })).json();

function findChannel(artist) {
  let entries = [];
  try {
    entries = (JSON.parse(ytDlp(["--flat-playlist", "-J", `ytsearch4:${artist}`])).entries || []).filter(e => e && e.channel);
  } catch { entries = []; }
  const a = norm(artist), aCompact = a.replace(/\s+/g, "");
  for (const e of entries) {
    const ch = norm(e.channel || "");
    if (ch === a || ch.replace(/\s+/g, "") === aCompact) return { id: e.channel_id, channel: e.channel };
  }
  for (const e of entries) {
    const ch = norm(e.channel || "");
    if (ch.includes(a) || (aCompact.length >= 4 && ch.replace(/\s+/g, "").includes(aCompact))) return { id: e.channel_id, channel: e.channel };
  }
  return null;
}

function searchChannel(chId, query) {
  try {
    return (JSON.parse(ytDlp(["--flat-playlist", "-J", `https://www.youtube.com/channel/${chId}/search?query=${encodeURIComponent(query)}`])).entries || []).filter(e => e && e.title);
  } catch { return []; }
}

function findOfficial(artist, song) {
  const s = norm(song), sCompact = s.replace(/\s+/g, "");
  const isLiveSnl = t => /live/.test(t) && /(snl|saturday night live)/.test(t);
  const isSong = t => s ? (t.includes(s) || t.replace(/\s+/g, "").includes(sCompact)) : true;
  // 1) 先找歌手官方频道，再进频道搜
  const ch = findChannel(artist);
  if (ch && ch.id) {
    for (const e of searchChannel(ch.id, song ? `${song} live at snl` : "live at snl")) {
      const t = norm(e.title);
      if (isLiveSnl(t) && isSong(t)) return e;
    }
  }
  // 2) 兜底：全局搜索 + 频道名打分
  let entries = [];
  try {
    entries = (JSON.parse(ytDlp(["--flat-playlist", "-J", `ytsearch12:${artist} ${song} live at snl`])).entries || []).filter(e => e && e.title);
  } catch { entries = []; }
  const a = norm(artist), aCompact = a.replace(/\s+/g, "");
  let best = null, bestScore = 0;
  for (const e of entries) {
    const chn = norm(e.channel || e.uploader || "");
    const chnCompact = chn.replace(/\s+/g, "");
    const t = norm(e.title);
    let score = 0;
    if (chn === a || chnCompact === aCompact) score = 4;
    else if (chn.includes(a) || (aCompact.length >= 4 && chnCompact.includes(aCompact))) score = 2;
    if (!score) continue;
    if (!isLiveSnl(t) || !isSong(t)) continue;
    if (score > bestScore) { best = e; bestScore = score; }
  }
  return best;
}

const eps = await get(`${URL_BASE}/api/episodes`);
let linked = 0, skipped = 0;
const usedVids = new Set();
for (const e of eps) {
  if (SEASONS.length && !SEASONS.includes(e.season)) continue;
  const d = await get(`${URL_BASE}/api/episode?season=${e.season}&ep=${e.ep}`);
  const missingMusic = (d.rows || []).filter(r => (r.cat || "") === "Music Performance" && !r.vid);
  for (const r of missingMusic) {
    const m = MG_RE.exec(r.wiki || "");
    if (!m) { console.log(`S${e.season}E${e.ep} 「${r.wiki}」→ 解析不出歌手/歌名`); continue; }
    const artist = m[1].trim();
    const song = m[2].trim();
    const hit = findOfficial(artist, song);
    if (!hit) { console.log(`S${e.season}E${e.ep} ${artist} - ${song} → 无官方结果，跳过`); skipped++; continue; }
    if (usedVids.has(hit.id)) { console.log(`S${e.season}E${e.ep} ${artist} - ${song} → ${hit.id} 已用过，跳过`); skipped++; continue; }
    usedVids.add(hit.id);
    if (DRY) {
      console.log(`S${e.season}E${e.ep} ${artist} - ${song} → ${hit.id} (${hit.channel}: ${hit.title})`);
    } else {
      const res = await post(`${URL_BASE}/api/link`, { season: e.season, ep: e.ep, wiki: r.wiki, vid: hit.id, title: hit.title, cat: "Music Performance", action: "link" });
      console.log(`S${e.season}E${e.ep} ${artist} - ${song} → ${hit.id} (${hit.channel}: ${hit.title}) ${res && res.ok ? "✓" : "✗"}`);
    }
    linked++;
  }
}
console.log(`\n完成：找到并处理 ${linked} 个，跳过 ${skipped} 个${DRY ? "（dry-run，未落库）" : ""}`);
