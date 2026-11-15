// 抓取工具：维基 wikitext、片单条目、频道页映射（node 侧共用）
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./lib.mjs";

// 找一个装了 yt_dlp 的 python（Hermes / Homebrew / 系统自带的可能都没有）
let PY = null;
export function python() {
  if (PY) return PY;
  const pinned = path.join(ROOT, ".ytdlp-python");
  const cands = (existsSync(pinned) ? [readFileSync(pinned, "utf8").trim()] : [])
    .concat([process.env.PYTHON, "python3", "/usr/local/bin/python3", "/opt/homebrew/bin/python3",
             "/usr/bin/python3", "python3.13", "python3.12", "python3.11"]).filter(Boolean);
  for (const c of cands) {
    try {
      execFileSync(c, ["-c", "import yt_dlp"], { stdio: "ignore" });
      PY = c; return PY;
    } catch (e) { /* next */ }
  }
  throw new Error("找不到装了 yt-dlp 的 python；装一下：python3 -m pip install yt-dlp，或把路径写进 .ytdlp-python");
}

export function ytDlp(args) {
  return execFileSync(python(), ["-m", "yt_dlp", ...args],
    { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).toString();
}

const CACHE = path.join(ROOT, "tools/cache");
mkdirSync(CACHE, { recursive: true });

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export async function wiki(page) {
  const f = path.join(CACHE, page.replace(/[^A-Za-z0-9]+/g, "_") + ".wikitext");
  if (existsSync(f)) return readFileSync(f, "utf8");
  const url = `https://snl.fandom.com/api.php?action=parse&page=${encodeURIComponent(page.replace(/ /g, "_"))}`
    + `&prop=wikitext&format=json&formatversion=2&origin=*`;
  const r = await fetch(url, { headers: { "User-Agent": UA } });
  const j = await r.json();
  if (!j.parse) throw new Error("wiki 取不到 " + page);
  writeFileSync(f, j.parse.wikitext);
  return j.parse.wikitext;
}

export function playlistItems(pid) {
  const d = JSON.parse(ytDlp(["--flat-playlist", "-J", `https://www.youtube.com/playlist?list=${pid}`]));
  return (d.entries || []).filter(e => e && e.title)
    .map(e => ({ vid: e.id, title: String(e.title).replace(/\s*-\s*SNL\s*$/i, "").trim(), dur: e.duration }));
}

// 频道片单页 → { "51/20": {pid, host, season, ep} }
// 用 indexOf 切分而不是正则：页面 JSON 里转义太多，正则容易写错
const MARK = '"lockupMetadataViewModel":{"title":{"content":"';
const TITLE_PREFIX = "SNL | Season ";

export function parseChannelPlaylists(html, season) {
  const map = {};
  let i = html.indexOf(MARK);
  while (i >= 0) {
    const rest = html.slice(i + MARK.length);
    const q = rest.indexOf('"');
    const title = rest.slice(0, q);
    if (title.startsWith(TITLE_PREFIX)) {
      const parts = title.slice(TITLE_PREFIX.length).split(" Episode ");
      const seasonN = parseInt(parts[0], 10);
      const tail = (parts[1] || "").split(" | ");
      const epN = parseInt(tail[0], 10);
      const win = rest.slice(q, q + 2600);
      const c = win.indexOf('"contentId":"PL');
      if (c >= 0) {
        const idStart = c + '"contentId":"'.length;
        const pid = win.slice(idStart, win.indexOf('"', idStart));
        if (pid && (!season || seasonN === season)) {
          map[seasonN + "/" + epN] = { pid, host: tail[1] || "", season: seasonN, ep: epN };
        }
      }
    }
    i = html.indexOf(MARK, i + MARK.length);
  }
  return map;
}

// 频道片单列表：优先用 yt-dlp（它会处理 consent / 续页），HTML 解析只作兜底
export function playlistMap(season) {
  let entries = null;
  try {
    entries = JSON.parse(ytDlp(["--flat-playlist", "-J", "--playlist-end", "400",
      "https://www.youtube.com/@SaturdayNightLive/playlists"])).entries || [];
  } catch (e) {
    entries = null;
  }
  const map = {};
  const take = (title, pid) => {
    if (!title || !pid || !title.startsWith(TITLE_PREFIX)) return;
    const parts = title.slice(TITLE_PREFIX.length).split(" Episode ");
    const seasonN = parseInt(parts[0], 10);
    const tail = (parts[1] || "").split(" | ");
    const epN = parseInt(tail[0], 10);
    if (!seasonN || !epN) return;
    if (season && seasonN !== season) return;
    map[seasonN + "/" + epN] = { pid, host: tail[1] || "", season: seasonN, ep: epN };
  };
  for (const e of entries || []) take(String(e.title || ""), e.id);
  if (!Object.keys(map).length) {          // 兜底：抓页面
    const html = execFileSync("bash", ["-lc",
      `curl -sL -A "${UA}" "https://www.youtube.com/@SaturdayNightLive/playlists?view=1&sort=dd"`],
      { maxBuffer: 64 * 1024 * 1024 }).toString();
    for (const [k, v] of Object.entries(parseChannelPlaylists(html, season))) map[k] = v;
  }
  return map;
}
