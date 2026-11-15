// SNL en order · 内容脚本
// 在 SNL 分集 playlist 里按播出顺序连播：自动识别 → 重排 → 连续播放
(() => {
  if (window.__snlOrderLoaded) return;
  window.__snlOrderLoaded = true;

  const API = "https://snl.fandom.com/api.php";
  const CACHE_TTL = 7 * 24 * 3600 * 1000;
  const ORDER_SCHEMA = 3;      // 匹配/分类逻辑改了就把这个 +1，旧缓存自动作废
  const CUTOFF = 0.45;         // 结束前多少秒切下一段（早于 YouTube 自己的自动下一个）

  const S = {
    pid: null, label: "", season: 0, ep: 0,
    blocks: [], queue: [], custom: null, sub: null, pos: null, lastVid: null,
    hud: null, panel: null, pill: null,
  };

  const log = (...a) => console.debug("[SNL en order]", ...a);

  // 界面文案跟 Chrome 的界面语言走；万一取不到就退回英文
  const FALLBACK = {
    resetOrder: "Reset order", resumeFrom: "Resume #$1", clipsCount: "$1 clips",
    other: "Other", cutForTime: "Cut for Time", postBroadcast: "Post-Broadcast",
  };
  const t = (key, subs) => {
    try {
      const v = chrome.i18n && chrome.i18n.getMessage(key, subs);
      if (v) return v;
    } catch (e) { /* ignore */ }
    let s = FALLBACK[key] || key;
    if (subs != null) [].concat(subs).forEach((v, i) => { s = s.replace("$" + (i + 1), v); });
    return s;
  };
  const qs = () => new URLSearchParams(location.search);
  const vidNow = () => new URLSearchParams(location.search).get("v");
  const get = k => new Promise(r => chrome.storage.local.get(k, r));
  const set = o => new Promise(r => chrome.storage.local.set(o, r));

  /* ============ 维基数据 ============ */
  async function fetchJSON(url) {
    const r = await fetch(url, { credentials: "omit" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function wikiText(page) {
    const key = "wt:" + page;
    const c = (await get(key))[key];
    if (c && Date.now() - c.ts < CACHE_TTL) return c.v;
    const url = `${API}?action=parse&page=${encodeURIComponent(page.replace(/ /g, "_"))}` +
                `&prop=wikitext&format=json&formatversion=2&origin=*`;
    const j = await fetchJSON(url);
    const v = j.parse && j.parse.wikitext;
    if (v) await set({ [key]: { v, ts: Date.now() } });
    return v;
  }

  function splitSections(wt) {
    const heads = [...wt.matchAll(/\n(==+)\s*([^=\n]+?)\s*\1\s*\n/g)]
      .map(m => ({ start: m.index, end: m.index + m[0].length, name: m[2].trim().toLowerCase() }));
    const out = {};
    heads.forEach((h, i) => {
      const next = i + 1 < heads.length ? heads[i + 1].start : wt.length;
      if (!(h.name in out)) out[h.name] = wt.slice(h.end, next);
    });
    return out;
  }

  function splitTop(s) {
    const parts = []; let buf = "", depth = 0, k = 0;
    while (k < s.length) {
      if (s.startsWith("{{", k) || s.startsWith("[[", k)) { depth++; buf += s.slice(k, k + 2); k += 2; continue; }
      if (s.startsWith("}}", k) || s.startsWith("]]", k)) { depth--; buf += s.slice(k, k + 2); k += 2; continue; }
      if (s[k] === "|" && depth === 0) { parts.push(buf); buf = ""; k++; continue; }
      buf += s[k]; k++;
    }
    parts.push(buf);
    return parts;
  }

  const cleanWiki = s => (s || "").replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/'''/g, "").replace(/''/g, "").replace(/<[^>]+>/g, "").trim();

  const COLOR_CAT = {
    grey: "Cold Open", gray: "Cold Open", darkred: "Sketch", navy: "Pre-recorded",
    "#bf7b00": "Weekend Update", green: "Music Performance", black: "Other", "#191919": "Other",
  };
  const MONO = /monologue/i;

  function lineupRows(body) {
    const rows = []; let i = 0;
    const COLORS = /^(grey|gray|black|darkred|navy|white|red|blue|green|purple|orange|yellow|darkblue|pink|brown|teal|gold|silver|maroon|olive|cyan|magenta|#?[0-9a-fA-F]{3,8})$/;
    while (true) {
      const at = body.indexOf("{{lineup", i);
      if (at < 0) break;
      let j = at + 2, depth = 1;
      while (j < body.length && depth) {
        if (body.startsWith("{{", j)) { depth++; j += 2; }
        else if (body.startsWith("}}", j)) { depth--; j += 2; }
        else j++;
      }
      const args = splitTop(body.slice(at + 2, j - 2)).slice(1).map(a => a.trim());
      let title = null, color = null;
      for (const a of args.slice(0, 3)) {
        if (a && !COLORS.test(a)) { title = cleanWiki(a); break; }
        if (a && color === null) color = a.toLowerCase();
      }
      if (title) rows.push({ title, cat: COLOR_CAT[color || ""] || "Other" });
      i = j;
    }
    return rows;
  }

  function episodeRows(wt) {
    const secs = splitSections(wt);
    const pick = (...keys) => {
      for (const [k, v] of Object.entries(secs)) {
        const kk = k.replace(/[^a-z]+/g, " ");
        if (keys.some(x => kk.includes(x))) return lineupRows(v);
      }
      return [];
    };
    const rows = [];
    const add = (list, group) => list.forEach(r => rows.push({ ...r, group }));
    add(pick("sketches and musical"), 0);
    add(pick("cut for time"), 1);
    add(pick("post broadcast"), 2);
    return rows;
  }

  async function guideFor(season) {
    const key = "guide:" + season;
    const c = (await get(key))[key];
    if (c && Date.now() - c.ts < CACHE_TTL) return c.v;
    const wt = await wikiText("Episode Guide");
    if (!wt) return null;
    const start = wt.search(new RegExp(`===\\s*\\[\\[Season ${season}\\]\\]\\s*===`));
    if (start < 0) return null;
    const rest = wt.slice(start + 10);
    const end = rest.search(/\n===[^=]/);
    const sect = end > 0 ? rest.slice(0, end) : rest;
    const map = {};
    for (const line of sect.split("\n")) {
      const d = /\[\[([A-Z][a-z]+ \d{1,2}, \d{4})\]\]/.exec(line);
      const nums = line.match(/^\|([\d,]+)\|\|(\d+)\|\|/);
      if (d && nums) map[parseInt(nums[2], 10)] = d[1];
    }
    if (Object.keys(map).length) await set({ [key]: { v: map, ts: Date.now() } });
    return map;
  }

  /* ============ 读页面片单 ============ */
  function parseLabel(title) {
    const m = /Season\s+(\d+)\s+Episode\s+(\d+)/i.exec(title || "");
    if (!m) return null;
    return { season: +m[1], ep: +m[2], label: `S${m[1]}E${m[2]}` };
  }

  function readWatchPage() {
    const items = [];
    document.querySelectorAll("ytd-playlist-panel-video-renderer").forEach(el => {
      const a = el.querySelector('a[href*="watch?v="]');
      if (!a) return;
      const vid = new URL(a.href, location.origin).searchParams.get("v");
      const t = el.querySelector("#video-title");
      const title = (t ? t.innerText : el.innerText).split("\n")[0].trim();
      if (vid && title) items.push({ vid, title });
    });
    let title = "";
    const panel = document.querySelector("ytd-playlist-panel-renderer");
    if (panel) {
      const t = panel.querySelector("#title a, #title, .title");
      if (t) title = t.innerText.trim().split("\n")[0];
    }
    return { title, items };
  }

  function readPlaylistPage() {
    const items = [];
    document.querySelectorAll("yt-lockup-view-model").forEach(el => {
      const a = el.querySelector('a[href*="watch?v="]');
      if (!a) return;
      const vid = new URL(a.href, location.origin).searchParams.get("v");
      let title = "";
      const t = el.querySelector(".yt-lockup-metadata-view-model__title, #video-title, h3");
      if (t) title = t.innerText.trim();
      if (!title) {
        const lines = el.innerText.split("\n").map(s => s.trim()).filter(Boolean);
        title = lines.length > 1 ? lines[1] : lines[0] || "";
      }
      if (vid && title) items.push({ vid, title });
    });
    let title = document.title.replace(/\s*-\s*YouTube\s*$/, "");
    const h = document.querySelector("yt-page-header-view-model h1, ytd-playlist-header-renderer h1");
    if (h && h.innerText.trim()) title = h.innerText.trim();
    return { title, items };
  }

  function readPlaylist() {
    const a = readWatchPage();
    if (a.items.length >= 3) return a;
    const b = readPlaylistPage();
    if (b.items.length >= 3) return b;
    return a.items.length ? a : b;
  }

  /* ============ 顺序 ============ */
  async function resolveOrder(pid, plTitle, items) {
    const key = "order:" + pid;
    const c = (await get(key))[key];
    if (c && c.v && c.v.schema === ORDER_SCHEMA && Date.now() - c.ts < CACHE_TTL && c.v.n === items.length) {
      return c.v;
    }

    const meta = parseLabel(plTitle);
    let rows = null;
    if (meta) {
      try {
        const guide = await guideFor(meta.season);
        const date = guide && guide[meta.ep];
        if (date) {
          const wt = await wikiText(date);
          if (wt) rows = episodeRows(wt);
        }
      } catch (e) { log("wiki 失败", e); }
    }
    let blocks = null;
    if (rows && rows.length >= 5) blocks = window.SNLMatch.match(rows, items);
    if (!blocks) {
      const fb = await loadFallback();
      if (fb[pid]) blocks = fb[pid].blocks;
    }
    if (!blocks) return null;
    const v = { label: meta ? meta.label : plTitle, season: meta ? meta.season : 0,
                ep: meta ? meta.ep : 0, blocks, n: items.length, schema: ORDER_SCHEMA };
    await set({ [key]: { v, ts: Date.now() } });
    return v;
  }

  let fallbackCache = null;
  async function loadFallback() {
    if (fallbackCache) return fallbackCache;
    try { fallbackCache = await (await fetch(chrome.runtime.getURL("fallback.json"))).json(); }
    catch (e) { fallbackCache = {}; }
    return fallbackCache;
  }

  /* ============ 队列 ============ */
  const blockKey = b => b.wiki + "|" + (b.videos[0] ? b.videos[0].vid : "");

  function orderedBlocks() {
    const usable = S.blocks.filter(b => b.videos.length);
    if (!S.custom || !S.custom.length) return usable;
    const byKey = new Map(usable.map(b => [blockKey(b), b]));
    const out = S.custom.map(k => byKey.get(k)).filter(Boolean);
    usable.forEach(b => { if (!out.includes(b)) out.push(b); });
    return out;
  }

  // 面板显示顺序：手动顺序优先，没视频的段落留在原始位置
  function displayBlocks() {
    const withVids = S.blocks.filter(b => b.videos.length);
    const noVids = S.blocks.filter(b => !b.videos.length);
    if (!S.custom || !S.custom.length) return S.blocks.slice();
    const byKey = new Map(withVids.map(b => [blockKey(b), b]));
    const out = S.custom.map(k => byKey.get(k)).filter(Boolean);
    withVids.forEach(b => { if (!out.includes(b)) out.push(b); });
    return out.concat(noVids);
  }

  // WU 内部各条的顺序（用户手动调过的）
  function applySubOrder() {
    if (!S.sub) return;
    S.blocks.forEach(b => {
      const ord = S.sub[blockKey(b)];
      if (!ord || ord.length !== b.videos.length) return;
      const byVid = new Map(b.videos.map(v => [v.vid, v]));
      const next = ord.map(v => byVid.get(v)).filter(Boolean);
      b.videos.forEach(v => { if (!next.includes(v)) next.push(v); });
      b.videos = next;
    });
  }

  async function moveSub(b, vid, dir) {
    const vids = b.videos.map(v => v.vid);
    const i = vids.indexOf(vid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= vids.length) return;
    [vids[i], vids[j]] = [vids[j], vids[i]];
    S.sub = { ...(S.sub || {}), [blockKey(b)]: vids };
    await set({ ["sub:" + S.pid]: S.sub });
    applySubOrder();
    buildQueue();
    render();
  }

  function buildQueue() {
    const q = [];
    orderedBlocks().forEach(b => b.videos.forEach(v => q.push(v.vid)));
    S.queue = q;
  }

  async function moveBlock(key, dir) {
    const list = orderedBlocks().map(blockKey);
    const i = list.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    S.custom = list;
    await set({ ["custom:" + S.pid]: list });
    buildQueue();
    render();
  }

  /* ============ 播放控制 ============ */
  let navLock = 0, fired = false, hooked = null;

  function navigateTo(vid, pid) {
    if (!vid) return;
    if (Date.now() - navLock < 1500) return;
    navLock = Date.now();
    fired = false;
    const a = [...document.querySelectorAll('a[href*="watch?v="]')]
      .find(el => el.href.includes("v=" + vid) &&
        el.closest("ytd-playlist-panel-renderer, ytd-playlist-video-list-renderer, yt-lockup-view-model"));
    if (a) {
      a.click();
      setTimeout(() => { if (!location.search.includes("v=" + vid)) location.assign(`/watch?v=${vid}&list=${pid}`); }, 900);
    } else {
      location.assign(`/watch?v=${vid}&list=${pid}`);
    }
  }

  function nextVid() {
    const i = S.queue.indexOf(vidNow());
    if (i < 0 || i + 1 >= S.queue.length) return null;
    return S.queue[i + 1];
  }
  const isLast = () => S.queue.length > 0 && S.queue.indexOf(vidNow()) === S.queue.length - 1;

  /* 一期播完 → 自动接下一期（季终滚到下一季第 1 期） */
  async function playlistMap(season) {
    const key = "plmap:" + season;
    const c = (await get(key))[key];
    if (c && Date.now() - c.ts < 6 * 3600 * 1000) return c.v;
    const html = await (await fetch("https://www.youtube.com/@SaturdayNightLive/playlists?view=1&sort=dd",
                                    { credentials: "include" })).text();
    const re = /"lockupMetadataViewModel":\{"title":\{"content":"SNL \| Season (\d+) Episode (\d+) \| ([^"]*)"[\s\S]{0,2500}?"contentId":"(PL[\w-]+)"/g;
    const map = {};
    let m;
    while ((m = re.exec(html))) {
      if (+m[1] !== +season) continue;
      map[m[2]] = { pid: m[4], host: m[3] };
    }
    if (Object.keys(map).length) await set({ [key]: { v: map, ts: Date.now() } });
    return map;
  }

  async function advanceSeason() {
    if (!S.season || !S.ep) return false;
    const cands = [];
    for (let n = S.ep + 1; n <= S.ep + 3; n++) cands.push([S.season, n]);
    for (let n = 1; n <= 3; n++) cands.push([S.season + 1, n]);
    try {
      for (const [season, n] of cands) {
        const map = await playlistMap(season);
        const hit = map[n];
        if (hit) {
          await set({ snlAutostart: hit.pid });
          location.assign(`/playlist?list=${hit.pid}`);
          return true;
        }
      }
    } catch (e) { log("接下一期失败", e); }
    return false;
  }

  function hookVideo() {
    const v = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!v || v === hooked) return;
    hooked = v;
    fired = false;
    const go = async () => {
      if (fired) return;
      const n = nextVid();
      if (n) { fired = true; navigateTo(n, S.pid); return; }
      if (isLast()) { fired = true; await advanceSeason(); }
    };
    v.addEventListener("timeupdate", () => {
      if (!S.queue.length || S.queue.indexOf(vidNow()) < 0) return;
      const d = v.duration;
      if (d > 0 && d - v.currentTime <= CUTOFF) go();
    });
    v.addEventListener("ended", go);
  }

  setInterval(() => {
    hookVideo();
    if (vidNow() !== S.lastVid) { S.lastVid = vidNow(); fired = false; savePos(); render(); }
  }, 1000);

  async function savePos() {
    if (!S.pid || !S.queue.length) return;
    const i = S.queue.indexOf(vidNow());
    if (i < 0) return;
    S.pos = { vid: S.queue[i], i, ts: Date.now() };
    await set({ ["pos:" + S.pid]: S.pos });
  }

  /* ============ 界面 ============ */
  const CATCLS = { "Cold Open": "cold", "Monologue": "mono", "Sketch": "sketch", "Pre-recorded": "prerec",
                   "Weekend Update": "wu", "Music Performance": "music", "Other": "other" };
  const catCls = c => CATCLS[c] || "other";
  const CAT_LABEL = { "Music Performance": "Music", "Pre-recorded": "Pretape", "Weekend Update": "WU" };   // 界面上简写
  const catLabel = c => CAT_LABEL[c] || c;

  const CSS = `
    *{box-sizing:border-box}
    .pill{display:flex;align-items:center;gap:8px;background:rgba(20,24,29,.94);color:#e9eef4;
      border:1px solid #2c343d;border-radius:999px;padding:7px 12px;cursor:pointer;
      box-shadow:0 6px 20px rgba(0,0,0,.45);font-size:12px;user-select:none}
    .pill:hover{border-color:#3d4752}
    .dot{width:7px;height:7px;border-radius:50%;background:#ffd21f;flex:none}
    b{color:#ffd21f;font-weight:600}
    .card{background:#11151a;border:1px solid #2c343d;border-radius:12px;margin-bottom:8px;
      width:356px;max-height:62vh;display:flex;flex-direction:column;box-shadow:0 10px 30px rgba(0,0,0,.5);overflow:hidden}
    .hd{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;
      border-bottom:1px solid #232a32;background:#11151a}
    .hd .t{font-size:12px;color:#9aa6b2}
    .x{cursor:pointer;color:#8b98a5;padding:0 4px}
    .list{overflow:auto;flex:1}
    ol{list-style:none;margin:0;padding:6px 0}
    li{display:flex;gap:8px;padding:6px 10px 6px 12px;cursor:pointer;align-items:baseline}
    li:hover{background:#1b2229}
    li.cur{background:#1d2530}
    li.miss{opacity:.4;cursor:default}
    .n{width:20px;text-align:right;color:#77838f;font-size:11px;flex:none}
    .tt{font-size:12px;color:#dfe6ee;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .k{font-size:10px;color:#77838f;flex:none}
    .k.cold{color:#ffd21f}.k.mono{color:#e39bff}.k.sketch{color:#ff8a7a}.k.prerec{color:#7fb3ff}
    .k.wu{color:#e6a23c}.k.music{color:#8fd6a0}.k.other{color:#8b98a5}
    .mv{display:flex;justify-content:flex-end;gap:2px;flex:none;width:32px;opacity:0}
    li:hover .mv{opacity:1}
    .mv span{font-size:10px;color:#9aa6b2;padding:0 3px;border-radius:4px;cursor:pointer}
    .mv span:hover{background:#2c343d;color:#fff}
    .mv span.off{opacity:.22;cursor:default}
    .mv span.off:hover{background:transparent;color:#9aa6b2}
    .grp{background:#161c23}
    .grp .k.dim{color:#6f7b87}
    .sub{padding-left:36px;padding-top:3px;padding-bottom:3px}
    .sub .tt{color:#a9b4c0;font-size:11.5px}
    .sub.cur{background:#1d2530}
    .divider{align-items:center;gap:8px;padding:12px 12px 3px;color:#7f8b98;font-size:10px;
      letter-spacing:.09em;text-transform:uppercase;cursor:default}
    .divider:hover{background:transparent}
    .divider::after{content:"";flex:1;height:1px;background:#242c35}
    .ft{display:flex;gap:6px;padding:8px 12px;border-top:1px solid #232a32}
    button{flex:1;background:#222a33;color:#e9eef4;border:1px solid #2f3944;border-radius:8px;
      padding:6px 4px;font-size:11px;cursor:pointer;font-family:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    button:hover{border-color:#3d4752}
    button.hot{background:#ffd21f;color:#101010;border-color:#ffd21f;font-weight:600}
  `;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function buildHUD() {
    const root = el("div");
    root.id = "snl-order-root";
    root.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483000;font:13px/1.45 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
    const sh = root.attachShadow({ mode: "open" });
    const st = document.createElement("style");
    st.textContent = CSS;
    sh.appendChild(st);
    S.panel = el("div", "card");
    S.panel.style.display = "none";
    S.pill = el("div", "pill");
    const dot = el("span", "dot"); dot.id = "dot";
    const txt = el("span"); txt.id = "txt";
    S.pill.append(dot, txt);
    sh.append(S.panel, S.pill);
    S.pill.onclick = () => togglePanel();
    S.hud = root;
    document.documentElement.appendChild(root);
  }

  function togglePanel(force) {
    if (!S.panel) return;
    const show = force != null ? force : S.panel.style.display === "none";
    S.panel.style.display = show ? "flex" : "none";
    if (show) renderPanel();
  }

  function render() { renderPill(); renderPanel(); }


  function renderPanel() {
    if (!S.panel || S.panel.style.display === "none") return;
    S.panel.replaceChildren();
    const cur = S.queue.indexOf(vidNow());

    const hd = el("div", "hd");
    hd.append(el("span", "t", `SNL en order · ${S.label}`));
    const x = el("span", "x", "\u2715");
    x.onclick = () => togglePanel(false);
    hd.append(x);

    const list = el("div", "list");
    const ol = el("ol");
    const GROUP_LABEL = { 1: t("cutForTime"), 2: t("postBroadcast") };
    const prefix = g => (g === 1 ? "C" : g === 2 ? "P" : "");
    const cnt = { 0: 0, 1: 0, 2: 0 };
    let lastGroup = 0;
    const tagOf = b => el("span", "k " + catCls(b.cat), catLabel(b.cat));
    const spacer = () => el("span", "mv");          // 没有箭头的行也占位，保证标签右对齐
    const stripWU = t => (t || "")
      .replace(/^Weekend Update(?: with [^:]*)?:\s*/i, "")
      .replace(/^Weekend Update with .*$/i, "")
      .trim();
    const rowTitle = (b, v, multi) => {
      const raw = multi ? v.title : b.wiki;
      return b.cat === "Weekend Update" ? (stripWU(raw) || raw) : raw;
    };
    const arrowsFor = (b, v, multi, si) => {
      const mv = el("span", "mv");
      const up = el("span", null, "\u25b2");
      const dn = el("span", null, "\u25bc");
      if (multi) {                       // WU 的行：在 WU 内部前后挪
        if (si > 0) up.onclick = e => { e.stopPropagation(); moveSub(b, v.vid, -1); };
        else up.className = "off";
        if (si < b.videos.length - 1) dn.onclick = e => { e.stopPropagation(); moveSub(b, v.vid, 1); };
        else dn.className = "off";
      } else {                           // 整段挪
        up.onclick = e => { e.stopPropagation(); moveBlock(blockKey(b), -1); };
        dn.onclick = e => { e.stopPropagation(); moveBlock(blockKey(b), 1); };
      }
      mv.append(up, dn);
      return mv;
    };

    for (const b of displayBlocks()) {
      const g = b.group || 0;
      if (g !== lastGroup && g > 0) ol.append(el("li", "divider", GROUP_LABEL[g] || t("other")));
      lastGroup = g;

      if (!b.videos.length) {
        const li = el("li", "miss");
        li.append(el("span", "n", "\u2013"), el("span", "tt", b.wiki), tagOf(b), spacer());
        ol.append(li);
        continue;
      }

      const multi = b.videos.length > 1;
      b.videos.forEach((v, si) => {
        cnt[g] += 1;
        const li = el("li", S.queue.indexOf(v.vid) === cur ? "cur" : "");
        li.append(el("span", "n", `${prefix(g)}${cnt[g]}`),
                  el("span", "tt", rowTitle(b, v, multi)),
                  tagOf(b), arrowsFor(b, v, multi, si));
        li.onclick = () => navigateTo(v.vid, S.pid);
        ol.append(li);
      });
    }
    list.append(ol);

    const ft = el("div", "ft");
    const resume = S.pos && S.queue.includes(S.pos.vid) && S.pos.vid !== vidNow();
    if (resume) {
      const b1 = el("button", "hot", t("resumeFrom", String(S.queue.indexOf(S.pos.vid) + 1)));
      b1.onclick = () => navigateTo(S.pos.vid, S.pid);
      ft.append(b1);
    }
    const b2 = el("button", null, t("resetOrder"));
    b2.onclick = async () => {
      S.custom = null;
      await set({ ["custom:" + S.pid]: [] });
      buildQueue(); render();
    };
    ft.append(b2);

    S.panel.append(hd, list, ft);
  }

  function playableBlocks() { return displayBlocks().filter(b => b.videos.length); }

  function renderPill() {
    if (!S.pill) return;
    const sh = S.hud.shadowRoot;
    const txt = sh.getElementById("txt");
    if (!S.blocks.length) { txt.textContent = "SNL en order"; return; }
    const total = S.queue.length;
    const cur = S.queue.indexOf(vidNow());
    const no = cur >= 0 ? cur + 1 : 0;
    txt.replaceChildren();
    txt.append(`${S.label} \u00b7 `);
    if (no) txt.append(el("b", null, String(no)), `/${total}`);
    else txt.append(t("clipsCount", String(total)));
  }

  /* ============ 主流程 ============ */
  async function boot() {
    const pid = qs().get("list");
    if (!pid) { if (S.hud) S.hud.style.display = "none"; return; }
    if (!S.hud) buildHUD();
    if (pid !== S.pid) {
      S.pid = pid; S.blocks = []; S.queue = []; S.custom = null; S.pos = null;
    }
    S.hud.style.display = "none";

    for (let attempt = 0; attempt < 6; attempt++) {
      const { title, items } = readPlaylist();
      if (items.length >= 3) {
        const r = await resolveOrder(pid, title, items);
        if (r) {
          S.blocks = r.blocks; S.label = r.label; S.season = r.season; S.ep = r.ep;
          const co = (await get("custom:" + pid))["custom:" + pid];
          S.custom = co && co.length ? co : null;
          S.pos = (await get("pos:" + pid))["pos:" + pid] || null;
          S.sub = (await get("sub:" + pid))["sub:" + pid] || null;
          applySubOrder();
          buildQueue();
          S.hud.style.display = "";
          S.lastVid = vidNow();
          render();

          const { snlAutostart } = await get("snlAutostart");
          if (snlAutostart === pid) {
            await set({ snlAutostart: null });
            setTimeout(() => navigateTo(S.queue[0], pid), 600);
          }
          return;
        }
      }
      await new Promise(r => setTimeout(r, 800));
    }
    S.hud.style.display = "none";
  }

  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) { lastUrl = location.href; setTimeout(boot, 700); }
  }, 700);
  window.addEventListener("yt-navigate-finish", () => setTimeout(boot, 700));

  if (chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(msg => {
      if (!msg || msg.type !== "snl-toggle") return;
      if (!S.hud) { buildHUD(); boot(); return; }
      if (S.hud.style.display === "none") { S.hud.style.display = ""; render(); }
      togglePanel();
    });
  }

  window.__snlDebug = { S, boot, playlistMap, advanceSeason, moveBlock };
  setTimeout(boot, 800);
  setTimeout(boot, 2500);
})();
