// LFNY en order · 内容脚本
// 在 SNL 分集 playlist 里按播出顺序连播：自动识别 → 重排 → 连续播放
(() => {
  if (window.__snlOrderLoaded) return;
  window.__snlOrderLoaded = true;

  const API = "https://snl.fandom.com/api.php";
  const CACHE_TTL = 7 * 24 * 3600 * 1000;
  const ORDER_SCHEMA = (typeof SNL_SCHEMA !== "undefined" ? SNL_SCHEMA : "dev");  // 打包时按 lib.js 内容算的 hash，改代码自动作废旧缓存
  const CUTOFF = 10;           // 结束前多少秒切下一段（片尾约 10 秒无内容，提前切掉）

  const S = {
    pid: null, label: "", season: 0, ep: 0,
    blocks: [], queue: [], custom: null, sub: null, pos: null, lastVid: null,
    hud: null, panel: null, pill: null, toast: null,
  };

  const log = (...a) => console.debug("[LFNY en order]", ...a);
  let idleTimer = null, toastTimer = null, hovering = false, inRightZone = false;

  // 界面文案跟 Chrome 的界面语言走；万一取不到就退回英文
  const FALLBACK = {
    resetOrder: "Reset order", resumeFrom: "Resume #$1", clipsCount: "$1 clips",
    prevClip: "Previous clip", nextClip: "Next clip",
    other: "Other", cutForTime: "Cut for Time", postBroadcast: "Post-Broadcast",
    qLowMatch: "Order may be off: this clip was matched loosely.",
    qWuOrder: "Weekend Update clip order is inferred from the upload order.",
    qFallback: "Order came from the bundled snapshot (the wiki was unreachable).",
    storeWarn: "Chrome refused to save settings, so manual order and resume won't stick.",
    naNotAvailable: "Not Available",
    naWhy: "Couldn't load the broadcast order. The wiki is unreachable and this episode isn't in the bundled snapshot.",
    extras: "Extras",
    wiki: "Wiki",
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
  // chrome.storage 失败是静默的（配额满、站点数据被禁用都会这样），
  // 所以每次读写都查 lastError，失败时在面板底部说一句，别让用户以为设置生效了
  let storeFailed = false;
  function noteStoreError(e) {
    if (!storeFailed) console.warn("[LFNY en order] storage 读写失败，改动不会被记住：", (e && e.message) || e);
    storeFailed = true;
    if (S.panel && S.panel.style.display !== "none") renderPanel();
  }
  // 配额清理：过期的顺序缓存、太久以前的断点，顺手删掉
  let pruned = false;
  async function pruneStorage() {
    if (pruned) return;
    pruned = true;
    const all = await get(null);
    const now = Date.now(), del = [];
    for (const [k, v] of Object.entries(all || {})) {
      const ts = v && v.ts;
      if (!ts) continue;
      if ((k.startsWith("order:") || k.startsWith("plmap:")) && now - ts > CACHE_TTL) del.push(k);
      else if (k.startsWith("pos:") && now - ts > 60 * 864e5) del.push(k);
    }
    if (del.length) { log("清理过期键", del.length); chrome.storage.local.remove(del); }
  }

  const lastErr = () => (chrome.runtime && chrome.runtime.lastError) || null;
  const get = k => new Promise(r => chrome.storage.local.get(k, o => {
    const e = lastErr();
    if (e) { noteStoreError(e); r({}); return; }
    r(o || {});
  }));
  const set = o => new Promise(r => chrome.storage.local.set(o, () => {
    const e = lastErr();
    if (e) { noteStoreError(e); r(false); return; }
    r(true);
  }));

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

  async function guideFor(season) {
    const key = "guide:" + season;
    const c = (await get(key))[key];
    if (c && Date.now() - c.ts < CACHE_TTL) return c.v;
    const wt = await wikiText("Episode Guide");
    if (!wt) return null;
    const map = window.SNL.wiki.parseGuide(wt, season);
    if (map) await set({ [key]: { v: map, ts: Date.now() } });
    return map;
  }

  /* ============ 读页面片单 ============ */
  function parseLabel(title) {
    const m = /Season\s+(\d+)\s+Episode\s+(\d+)/i.exec(title || "");
    if (!m) return null;
    let host = "";
    const after = (title || "").slice(m.index + m[0].length);
    const hm = /^\s*[|\-–—]\s*(.+?)\s*$/.exec(after);
    if (hm) host = hm[1].trim();
    return { season: +m[1], ep: +m[2], label: `S${m[1]}E${m[2]}`, host };
  }

  // 特辑（如 "SNL50 | The Anniversary Special"）→ 维基页
  function parseSpecial(title) {
    const t = (title || "").trim();
    if (/360|°/.test(t)) return null;   // 排除 360° 版
    const m = /^SNL\s*(\d+)\s*(?:st|nd|rd|th)?[\s|,.\-–—]*(?:The\s+)?Anniversary/i.exec(t);
    if (!m) return null;
    const n = +m[1];
    const ord = n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd"
      : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th";
    return { page: `Saturday Night Live ${n}${ord} Anniversary Special`, label: `SNL${n} · Anniversary Special` };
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
  async function resolveOrder(pid, plTitle, items, review) {
    const key = "order:" + pid;
    const c = (await get(key))[key];
    // 已核准（金标准）：人工核过的顺序优先于维基自动匹配，也优先于缓存
    if (review?.approved && Array.isArray(review.blocks)) {
      return { ...review, reviewVersion: review.version, fallback: false, wikiUrl: null };
    }
    const fb0 = await loadFallback();
    const g = fb0[pid];
    if (g && g.approved) {
      const m = parseLabel(plTitle);
      const label = m ? (m.label + (m.host ? " \u00b7 " + m.host : "")) : g.label;
      const v = { label, season: g.season, ep: g.ep, blocks: g.blocks,
                  n: items.length, schema: ORDER_SCHEMA, fallback: false, wikiUrl: null };
      await set({ [key]: { v, ts: Date.now() } });
      return v;
    }
    if (c && c.v && c.v.schema === ORDER_SCHEMA && Date.now() - c.ts < CACHE_TTL) {
      return c.v;
    }

    const meta = parseLabel(plTitle);
    const special = parseSpecial(plTitle);
    let rows = null, wikiPage = null;
    if (meta) {
      try {
        const guide = await guideFor(meta.season);
        const date = guide && guide[meta.ep];
        if (date) {
          wikiPage = date;
          const wt = await wikiText(date);
          if (wt) rows = window.SNL.wiki.episodeRows(wt);
        }
      } catch (e) { log("wiki 失败", e); }
    } else if (special) {
      try {
        wikiPage = special.page;
        const wt = await wikiText(special.page);
        if (wt) rows = window.SNL.wiki.episodeRows(wt);
      } catch (e) { log("wiki 失败", e); }
    }
    let blocks = null;
    let usedFallback = false;
    let fbEntry = null;
    if (rows && rows.length >= 5) blocks = window.SNL.match(rows, items);
    if (!blocks) {
      const fb = await loadFallback();
      if (fb[pid]) { fbEntry = fb[pid]; blocks = fbEntry.blocks; usedFallback = true; }
    }
    if (!blocks) return null;
    // 标题解析不到时（如 watch 页切换视频后），复用缓存里上一回的 episode 元数据，避免显示 S0E00；
    // 缓存也没有时，再退回内置快照里的 season/ep（第一次加载、标题还没读到的场景）
    const prev = c && c.v ? c.v : null;
    const label = meta ? (meta.label + (meta.host ? " \u00b7 " + meta.host : ""))
                : (special ? special.label : (prev ? prev.label : (fbEntry ? fbEntry.label : plTitle)));
    const v = { label,
                season: meta ? meta.season : (prev ? prev.season : (fbEntry ? fbEntry.season : 0)),
                ep: meta ? meta.ep : (prev ? prev.ep : (fbEntry ? fbEntry.ep : 0)),
                blocks, n: items.length, schema: ORDER_SCHEMA,
                fallback: usedFallback,
                wikiUrl: wikiPage ? "https://snl.fandom.com/wiki/" + wikiPage.replace(/ /g, "_") : null };
    await set({ [key]: { v, ts: Date.now() } });
    return v;
  }

  let fallbackCache = null;
  const REMOTE_URL = "https://agtamts.github.io/lfny-en-order-data/approved.json";
  const REMOTE_TTL = 3600 * 1000;   // 远程核准数据本地缓存 1 小时
  async function loadFallback() {
    if (fallbackCache) return fallbackCache;
    // 打包快照（本地，离线兜底）
    let bundled = {};
    try { bundled = await (await fetch(chrome.runtime.getURL("fallback.json"))).json(); }
    catch (e) { bundled = {}; }
    // 远程核准数据（GitHub Pages，比打包快照新；拉到就覆盖同一批期数）
    let remote = null;
    try {
      const ck = (await get("remote:approved"))["remote:approved"];
      if (ck && ck.v && Date.now() - ck.ts < REMOTE_TTL) {
        remote = ck.v;
      } else {
        const r = await fetch(REMOTE_URL, { credentials: "omit" });
        if (r.ok) {
          remote = await r.json();
          await set({ "remote:approved": { v: remote, ts: Date.now() } });
        } else if (ck && ck.v) {
          remote = ck.v;   // 拉取失败：退回过期缓存
        }
      }
    } catch (e) { log("远程核准数据不可达，用打包快照", e); }
    fallbackCache = remote ? { ...bundled, ...remote } : bundled;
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
    // Local only. Capture the order after both playlist and sub-segment overrides.
    if (S.pid && S.reviewVersion) {
      set({ ["seen:" + S.pid]: { ts: Date.now(), version: S.reviewVersion,
        blocks: displayBlocks(), queue: q } });
    }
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
  let expectNext = null, expectUntil = 0;   // 自动续播纠偏：YouTube 抢跳时拉回插件顺序

  // 点播放列表里对应视频的链接做 SPA 跳转：不整页刷新，全屏状态不会丢
  function clickPlaylistLink(vid) {
    const a = [...document.querySelectorAll('a[href*="watch?v="]')]
      .find(el => el.href.includes("v=" + vid) &&
        el.closest("ytd-playlist-panel-renderer, ytd-playlist-video-list-renderer, yt-lockup-view-model"));
    if (a) { a.click(); return true; }
    return false;
  }

  function navigateTo(vid, pid) {
    if (!vid) return;
    if (Date.now() - navLock < 1500) return;
    navLock = Date.now();
    if (clickPlaylistLink(vid)) {
      setTimeout(() => {
        if (!location.search.includes("v=" + vid) && !clickPlaylistLink(vid))
          location.assign(`/watch?v=${vid}&list=${pid}`);
      }, 900);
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

  // 手动前后切换当前段落（上下箭头）：走 SPA 跳转，全屏不丢
  function queueTitle(i) {
    let k = 0;
    for (const b of orderedBlocks()) {
      for (const v of b.videos) {
        if (k === i) return v.title || b.wiki;
        k++;
      }
    }
    return "";
  }
  function jumpTo(dir) {
    const i = S.queue.indexOf(vidNow());
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= S.queue.length) return;
    expectNext = null;   // 手动跳转，取消自动纠偏
    navigateTo(S.queue[j], S.pid);
    toast(queueTitle(j));
  }

  /* 一期播完 → 自动接下一期（季终滚到下一季第 1 期） */
  const CH_MARK = '"lockupMetadataViewModel":{"title":{"content":"';
  const CH_PREFIX = "SNL | Season ";

  // 频道页的锁卡片里是 contentId，搜索结果里是 playlistId，两种都认
  function grabPid(win) {
    for (const key of ['"contentId":"', '"playlistId":"']) {
      const i = win.indexOf(key);
      if (i >= 0) {
        const s = i + key.length, e = win.indexOf('"', s);
        const v = win.slice(s, e);
        if (/^PL[\w-]+$/.test(v)) return v;
      }
    }
    return null;
  }

  function parsePlaylistCards(html) {
    const map = {};
    let i = html.indexOf(CH_MARK);
    while (i >= 0) {
      const rest = html.slice(i + CH_MARK.length);
      const q = rest.indexOf('"');
      const title = rest.slice(0, q);
      if (title.startsWith(CH_PREFIX)) {
        const parts = title.slice(CH_PREFIX.length).split(" Episode ");
        const seasonN = parseInt(parts[0], 10);
        const tail = (parts[1] || "").split(" | ");
        const epN = parseInt(tail[0], 10);
        const pid = grabPid(rest.slice(q, q + 2600));
        if (pid && seasonN && epN) map[seasonN + "/" + epN] = { pid, host: tail[1] || "" };
      }
      i = html.indexOf(CH_MARK, i + CH_MARK.length);
    }
    return map;
  }

  async function playlistMap(season) {
    const key = "plmap:" + season;
    const c = (await get(key))[key];
    if (c && Date.now() - c.ts < 6 * 3600 * 1000) return c.v;
    const html = await (await fetch("https://www.youtube.com/@SaturdayNightLive/playlists?view=1&sort=dd",
                                    { credentials: "include" })).text();
    const all = parsePlaylistCards(html);
    const map = {};
    for (const [k, v] of Object.entries(all)) {
      const [s, e] = k.split("/");
      if (+s === +season) map[e] = v;
    }
    if (Object.keys(map).length) await set({ [key]: { v: map, ts: Date.now() } });
    return map;
  }

  // 频道页只有首屏 ~30 个片单，老季/刚播完的期数可能翻不到 → 再用搜索兜底
  async function findPlaylist(season, ep) {
    const map = await playlistMap(season);
    if (map[ep]) return map[ep];
    const q = encodeURIComponent(`SNL | Season ${season} Episode ${ep}`);
    const html = await (await fetch(
      `https://www.youtube.com/results?search_query=${q}&sp=EgIQAw%253D%253D`,
      { credentials: "include" })).text();
    const hit = parsePlaylistCards(html)[`${season}/${ep}`];
    if (hit) {
      map[ep] = hit;
      await set({ ["plmap:" + season]: { v: map, ts: Date.now() } });
    }
    return hit || null;
  }

  async function advanceSeason() {
    if (!S.season || !S.ep) return false;
    // 先按同季下一期找（跳过停机周），季终进下一季第 1 期
    const cands = [];
    for (let n = S.ep + 1; n <= S.ep + 3; n++) cands.push([S.season, n]);
    for (let n = 1; n <= 3; n++) cands.push([S.season + 1, n]);
    try {
      // 1) 只看缓存/频道页，不起搜索
      for (const [season, n] of cands) {
        const map = await playlistMap(season);
        if (map[n]) return openNext(map[n].pid);
      }
      // 2) 前两个候选再补一次搜索
      for (const [season, n] of cands.slice(0, 2)) {
        const hit = await findPlaylist(season, n);
        if (hit) return openNext(hit.pid);
      }
    } catch (e) { log("接下一期失败", e); }
    return false;
  }

  async function openNext(pid) {
    await set({ snlAutostart: pid });
    location.assign(`/playlist?list=${pid}`);
    return true;
  }

  // 广告播放中检测：广告也走 video 元素，不能触发切段
  function isAdPlaying() {
    return !!document.querySelector(".ad-showing, .ytp-ad-player-overlay, .ytp-ad-image-overlay");
  }

  function hookVideo() {
    const v = document.querySelector("video.html5-main-video")
      || [...document.querySelectorAll("video")].find(x => x.readyState > 0 && x.duration)
      || document.querySelector("video");
    if (!v || v === hooked) return;
    hooked = v;
    fired = false;
    const go = async () => {
      if (fired) return;
      if (Date.now() - navLock < 1500) return;   // 刚跳转过，忽略 ended/timeupdate 的重复触发，防止连跳
      const n = nextVid();
      if (n) {
        fired = true;
        expectNext = n; expectUntil = Date.now() + 4000;
        navigateTo(n, S.pid);
        return;
      }
      if (isLast()) { fired = true; await advanceSeason(); }
    };
    v.addEventListener("timeupdate", () => {
      if (!S.queue.length || S.queue.indexOf(vidNow()) < 0) return;
      if (isAdPlaying()) return;   // 广告播放中不切段
      const d = v.duration;
      if (d > 0 && d - v.currentTime <= CUTOFF) go();
    });
    v.addEventListener("ended", () => { if (!isAdPlaying()) go(); });
  }

  setInterval(() => {
    hookVideo();
    if (vidNow() !== S.lastVid) { S.lastVid = vidNow(); fired = false; savePos(); render(); }
    // YouTube 有时会在扩展刚跳完的瞬间用自己的"自动下一个"抢走 → 4 秒窗口内拉回插件排的下一段
    if (expectNext && Date.now() < expectUntil) {
      const cur = vidNow();
      if (cur === expectNext) expectNext = null;
      else if (cur && !clickPlaylistLink(expectNext)) location.assign(`/watch?v=${expectNext}&list=${S.pid}`);
    }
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
    .wrap{display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none}
    :host(.fs) .wrap{flex-direction:row;align-items:center;gap:10px;height:100%}
    .card,.hbar,.bubbles{pointer-events:auto}
    /* 横向（非全屏） */
    .hbar{display:flex;align-items:center;gap:8px;justify-content:flex-end}
    .pill{display:flex;align-items:center;gap:8px;background:rgba(20,24,29,.94);color:#e9eef4;
      border:1px solid #2c343d;border-radius:999px;padding:7px 12px;cursor:pointer;
      box-shadow:0 6px 20px rgba(0,0,0,.45);font-size:12px;user-select:none}
    .pill:hover{border-color:#3d4752}
    .dot{width:7px;height:7px;border-radius:50%;background:#ffd21f;flex:none}
    .dot.warn{background:#e0a028}
    .nav{flex:none;width:30px;height:30px;border-radius:50%;background:rgba(20,24,29,.94);color:#e9eef4;
      border:1px solid #2c343d;cursor:pointer;font-size:14px;line-height:1;padding:0;
      display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(0,0,0,.45)}
    .nav:hover{border-color:#3d4752}
    .nav.off{opacity:.3;cursor:default;pointer-events:none}
    /* 竖向（全屏） */
    .bubbles{display:none;flex-direction:column;align-items:flex-end;gap:8px}
    :host(.fs) .hbar{display:none}
    :host(.fs) .bubbles{display:flex}
    .bubble{display:flex;align-items:center;justify-content:center;background:rgba(18,22,27,.55);
      backdrop-filter:blur(14px) saturate(1.25);-webkit-backdrop-filter:blur(14px) saturate(1.25);
      border:1px solid rgba(255,255,255,.10);color:#e9eef4;
      box-shadow:0 6px 22px rgba(0,0,0,.45);cursor:pointer;font-family:inherit}
    .bubble:hover{border-color:rgba(255,255,255,.22)}
    .long{width:34px;min-height:96px;border-radius:999px;padding:13px 0;
      display:flex;flex-direction:column;align-items:center;gap:9px;
      overflow:hidden;white-space:nowrap}
    .l-ep{font-size:11px;font-weight:700;line-height:1.25;letter-spacing:.4px;text-align:center;white-space:pre-line}
    .l-div{width:20px;height:1px;background:rgba(255,255,255,.20)}
    .l-prog{font-size:10px;color:#ffd21f;font-weight:600}
    .short{flex:none;width:34px;height:34px;border-radius:50%;padding:0}
    .short svg{display:block}
    .short.off{opacity:.3;cursor:default;pointer-events:none}
    .sw{color:#e0a028;font-size:11px;line-height:1.3;padding:4px 2px 0}
    a.wiki{flex:0 0 auto;background:#222a33;color:#e9eef4;border:1px solid #2f3944;border-radius:8px;
      padding:6px 12px;font-size:11px;cursor:pointer;font-family:inherit;white-space:nowrap;text-decoration:none}
    a.wiki:hover{border-color:#3d4752}
    b{color:#ffd21f;font-weight:600}
    .card{background:#11151a;border:1px solid #2c343d;border-radius:12px;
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
    .q{flex:none;color:#e6a23c;font-size:10px;margin-left:6px;cursor:pointer;opacity:.85;text-decoration:none}
    .q:hover{text-decoration:underline;opacity:1}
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
    .ft button{flex:0 0 auto;padding:6px 12px}
    button.hot{background:#ffd21f;color:#101010;border-color:#ffd21f;font-weight:600}
  `;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // 圆润 chevron 图标（SVG，圆角线帽）
  function chevronIcon(dir) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", dir === "up" ? "M6 15 L12 9 L18 15" : "M6 9 L12 15 L18 9");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2.6");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    svg.appendChild(p);
    return svg;
  }

  function buildHUD() {
    const root = el("div");
    root.id = "snl-order-root";
    root.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483000;pointer-events:none;font:13px/1.45 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;transition:opacity .35s ease,transform .35s ease";
    const sh = root.attachShadow({ mode: "open" });
    const st = document.createElement("style");
    st.textContent = CSS;
    sh.appendChild(st);

    const wrap = el("div", "wrap");
    S.panel = el("div", "card");
    S.panel.style.display = "none";

    // 横向（非全屏）
    const hbar = el("div", "hbar");
    const hPill = el("div", "pill"); hPill.id = "hPill";
    const hDot = el("span", "dot"); hDot.id = "hDot";
    const hTxt = el("span"); hTxt.id = "hTxt";
    hPill.append(hDot, hTxt);
    const hPrev = el("button", "nav off", "\u25c0"); hPrev.id = "hPrev";
    const hNext = el("button", "nav off", "\u25b6"); hNext.id = "hNext";
    hPrev.title = t("prevClip"); hNext.title = t("nextClip");
    hPrev.onclick = () => jumpTo(-1);
    hNext.onclick = () => jumpTo(1);
    hbar.append(hPill, hPrev, hNext);
    hPill.onclick = () => togglePanel();

    // 竖向（全屏）
    const bubbles = el("div", "bubbles");
    const long = el("div", "bubble long");
    const epLine = el("div", "l-ep"); epLine.id = "epLine";
    const divLine = el("div", "l-div");
    const progLine = el("div", "l-prog"); progLine.id = "progLine";
    long.append(epLine, divLine, progLine);
    const prev = el("button", "bubble short off"); prev.id = "prev";
    const next = el("button", "bubble short off"); next.id = "next";
    prev.append(chevronIcon("up"));
    next.append(chevronIcon("down"));
    prev.title = t("prevClip"); next.title = t("nextClip");
    prev.onclick = () => jumpTo(-1);
    next.onclick = () => jumpTo(1);
    bubbles.append(long, prev, next);
    S.pill = long;
    long.onclick = () => togglePanel();
    wrap.append(S.panel, hbar, bubbles);
    sh.append(wrap);

    S.hud = root;
    document.documentElement.appendChild(root);

    // toast 单独挂在 body 上，避免 root 的 transform 影响 fixed 定位
    S.toast = el("div");
    S.toast.style.cssText = "position:fixed;left:50%;bottom:84px;transform:translateX(-50%) translateY(8px);background:rgba(18,22,27,.82);color:#fff;padding:8px 16px;border-radius:999px;font:13px/1.45 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;opacity:0;pointer-events:none;transition:opacity .25s ease,transform .25s ease;white-space:nowrap;max-width:70vw;overflow:hidden;text-overflow:ellipsis;z-index:2147483001;border:1px solid rgba(255,255,255,.12)";
    document.body.appendChild(S.toast);

    S.hud.addEventListener("mouseenter", () => { hovering = true; showHUD(); });
    S.hud.addEventListener("mouseleave", () => { hovering = false; resetIdle(); });
    document.addEventListener("fullscreenchange", syncFullscreen);
    document.addEventListener("pause", () => showHUD(), true);
    document.addEventListener("play", () => resetIdle(), true);
    document.addEventListener("mousemove", onMouseMove);
    layout();
    resetIdle();
  }

  // 位置布局 + 智能显隐
  function layout() {
    if (!S.hud) return;
    const fs = !!document.fullscreenElement;
    S.hud.classList.toggle("fs", fs);
    const faded = S.hud.dataset.faded === "1";
    const tuck = faded ? " translateX(60px)" : "";
    if (fs) {
      S.hud.style.top = "0"; S.hud.style.bottom = "0";
      S.hud.style.transform = tuck.trim() || "none";
    } else {
      S.hud.style.top = "auto"; S.hud.style.bottom = "16px";
      S.hud.style.transform = tuck.trim() || "none";
    }
    S.hud.style.opacity = faded ? "0" : "1";
  }
  function showHUD() { if (S.hud) { S.hud.dataset.faded = "0"; layout(); } }
  function fadeHUD() { if (S.hud) { S.hud.dataset.faded = "1"; layout(); } }
  function syncFullscreen() { showHUD(); resetIdle(); }
  function resetIdle() {
    if (!S.hud) return;
    showHUD();
    clearTimeout(idleTimer);
    if (!document.fullscreenElement) return;   // 非全屏不淡出
    idleTimer = setTimeout(() => {
      const v = document.querySelector("video.html5-main-video") || document.querySelector("video");
      const paused = v ? v.paused : false;
      const panelOpen = S.panel && S.panel.style.display !== "none";
      if (!paused && !panelOpen && !hovering && !inRightZone) fadeHUD();
    }, 3000);
  }
  function onMouseMove(e) {
    inRightZone = e.clientX > window.innerWidth - 130;
    resetIdle();
  }
  function toast(msg) {
    if (!S.toast) return;
    S.toast.textContent = msg;
    S.toast.style.opacity = "1";
    S.toast.style.transform = "translateX(-50%) translateY(0)";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      S.toast.style.opacity = "0";
      S.toast.style.transform = "translateX(-50%) translateY(8px)";
    }, 1600);
  }

  function togglePanel(force) {
    if (!S.panel) return;
    const show = force != null ? force : S.panel.style.display === "none";
    S.panel.style.display = show ? "flex" : "none";
    if (show) { renderPanel(); showHUD(); clearTimeout(idleTimer); }
    else resetIdle();
  }

  function render() { renderPill(); renderPanel(); }


  function renderPanel() {
    if (!S.panel || S.panel.style.display === "none") return;
    S.panel.replaceChildren();
    const cur = S.queue.indexOf(vidNow());

    const hd = el("div", "hd");
    hd.append(el("span", "t", `LFNY en order · ${S.label}`));
    const x = el("span", "x", "\u2715");
    x.onclick = () => togglePanel(false);
    hd.append(x);

    const list = el("div", "list");
    const ol = el("ol");
    const GROUP_LABEL = { 1: t("cutForTime"), 2: t("postBroadcast"), 3: t("extras") };
    const prefix = g => (g === 1 ? "C" : g === 2 ? "P" : g === 3 ? "X" : "");
    const cnt = { 0: 0, 1: 0, 2: 0, 3: 0 };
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
        const tt = el("span", "tt", rowTitle(b, v, multi));
        const q = doubtTip(b, si, multi);
        li.append(el("span", "n", `${prefix(g)}${cnt[g]}`), tt);
        if (q) li.append(q);          // 放在标题外面，否则长标题截断时标记会被一起裁掉
        li.append(tagOf(b), arrowsFor(b, v, multi, si));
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
    if (S.wikiUrl) {
      const w = el("a", "wiki", t("wiki"));
      w.href = S.wikiUrl; w.target = "_blank"; w.rel = "noopener";
      ft.append(w);
    }
    if (storeFailed) ft.append(el("span", "sw", t("storeWarn")));

    S.panel.append(hd, list, ft);
  }

  function playableBlocks() { return displayBlocks().filter(b => b.videos.length); }

  // 顺序存疑的小标记：只有真的不确定才出现
  function doubtTip(b, si, multi) {
    const flags = b.flags || [];
    let key = null;
    if (flags.includes("alias")) key = "qAlias";
    else if (flags.includes("low-match") || flags.includes("renamed")) key = "qLowMatch";
    else if (flags.includes("wu-order") && si === 0) key = "qWuOrder";   // 整组只在第一行标一次
    if (!key) return null;
    const s = el("span", "q", " ?");
    s.title = t(key);
    return s;
  }

  function renderFail() {
    if (!S.pill || !S.hud) return;
    const sh = S.hud.shadowRoot;
    const epLine = sh.getElementById("epLine");
    const progLine = sh.getElementById("progLine");
    if (epLine) epLine.textContent = "S??\nE??";
    if (progLine) progLine.textContent = "NA";
    S.pill.title = t("naWhy");
    S.pill.onclick = null;
    const hPill = sh.getElementById("hPill"), hDot = sh.getElementById("hDot"), hTxt = sh.getElementById("hTxt");
    if (hTxt) { hTxt.replaceChildren(); hTxt.append(`${S.label} \u00b7 `, el("b", null, t("naNotAvailable"))); }
    if (hDot) hDot.className = "dot warn";
    if (hPill) { hPill.title = t("naWhy"); hPill.onclick = null; }
    const pv = sh.getElementById("prev"), nx = sh.getElementById("next");
    const hpv = sh.getElementById("hPrev"), hnx = sh.getElementById("hNext");
    if (pv) pv.className = "bubble short off";
    if (nx) nx.className = "bubble short off";
    if (hpv) hpv.className = "nav off";
    if (hnx) hnx.className = "nav off";
  }

  function renderPill() {
    if (S.fail) { renderFail(); return; }
    if (!S.pill) return;
    const sh = S.hud.shadowRoot;
    const epLine = sh.getElementById("epLine");
    const progLine = sh.getElementById("progLine");
    const pv = sh.getElementById("prev"), nx = sh.getElementById("next");
    const hPill = sh.getElementById("hPill"), hDot = sh.getElementById("hDot"), hTxt = sh.getElementById("hTxt");
    const hpv = sh.getElementById("hPrev"), hnx = sh.getElementById("hNext");
    if (!S.blocks.length) {
      if (epLine) epLine.textContent = "LFNY\nEN";
      if (progLine) progLine.textContent = "\u2013";
      if (hTxt) hTxt.textContent = "LFNY en order";
      if (pv) pv.className = "bubble short off";
      if (nx) nx.className = "bubble short off";
      if (hpv) hpv.className = "nav off";
      if (hnx) hnx.className = "nav off";
      return;
    }
    const total = S.queue.length;
    const cur = S.queue.indexOf(vidNow());
    const no = cur >= 0 ? cur + 1 : 0;
    if (epLine) epLine.textContent = `S${S.season}\nE${String(S.ep).padStart(2, "0")}`;
    if (progLine) progLine.textContent = cur >= 0 ? `${cur + 1}/${total}` : `0/${total}`;
    if (pv) pv.className = "bubble short" + (cur <= 0 ? " off" : "");
    if (nx) nx.className = "bubble short" + (cur < 0 || cur >= total - 1 ? " off" : "");
    if (hpv) hpv.className = "nav" + (cur <= 0 ? " off" : "");
    if (hnx) hnx.className = "nav" + (cur < 0 || cur >= total - 1 ? " off" : "");
    if (hTxt) {
      hTxt.replaceChildren();
      hTxt.append(`${S.label} \u00b7 `);
      if (no) hTxt.append(el("b", null, String(no)), `/${total}`);
      else hTxt.append(t("clipsCount", String(total)));
      if (S.usedFallback) {
        const q = el("a", "q", " ?");
        q.title = t("qFallback");
        q.onclick = e => { e.stopPropagation(); e.preventDefault(); };
        hTxt.append(q);
      }
    }
    if (hDot) hDot.className = "dot";
    if (hPill) hPill.title = S.label;
    S.pill.title = S.label;
  }

  /* ============ 主流程 ============ */
  async function boot() {
    const pid = qs().get("list");
    if (!pid) { if (S.hud) S.hud.style.display = "none"; return; }
    if (!S.hud) buildHUD();
    pruneStorage();
    if (pid !== S.pid) {
      S.reviewVersion = null; S.pid = pid; S.blocks = []; S.queue = []; S.custom = null; S.pos = null; S.fail = null; S.wikiUrl = null;
    } else if (S.blocks.length) {
      // 同一片单内切视频：顺序已加载，不重新解析（避免 watch 页片单面板没加载出来时误判失败把插件藏掉）
      S.hud.style.display = "";
      render();
      return;
    }
    S.hud.style.display = "none";

    const localReview = (await get("review:" + pid))["review:" + pid];
    for (let attempt = 0; attempt < 6; attempt++) {
      const { title, items } = readPlaylist();
      if (localReview?.approved || items.length >= 3) {
        const r = await resolveOrder(pid, title, items, localReview);
        if (r) {
          S.fail = null;
          if (S.pid !== pid) return;
          S.reviewVersion = r.reviewVersion || null;
          S.blocks = r.blocks; S.label = r.label; S.season = r.season; S.ep = r.ep;
          S.usedFallback = !!r.fallback;
          S.wikiUrl = r.wikiUrl || null;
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
    // 循环失败：直接用缓存兜底（watch 页片单面板可能只渲染了少量条目）
    const ck = (await get("order:" + pid))["order:" + pid];
    if (ck && ck.v && ck.v.schema === ORDER_SCHEMA && Date.now() - ck.ts < CACHE_TTL) {
      const v = ck.v;
      S.fail = null;
      S.blocks = v.blocks; S.label = v.label; S.season = v.season; S.ep = v.ep;
      S.usedFallback = !!v.fallback;
      S.wikiUrl = v.wikiUrl || null;
      const co = (await get("custom:" + pid))["custom:" + pid];
      S.custom = co && co.length ? co : null;
      S.pos = (await get("pos:" + pid))["pos:" + pid] || null;
      S.sub = (await get("sub:" + pid))["sub:" + pid] || null;
      applySubOrder();
      buildQueue();
      S.hud.style.display = "";
      S.lastVid = vidNow();
      render();
      return;
    }
    // 到这里 = 片单取不到顺序。只对"像 SNL 片单"的才显示不可用胶囊，普通片单继续隐形
    const { title } = readPlaylist();
    const meta = parseLabel(title);
    const special = parseSpecial(title);
    if (meta || special) {
      S.fail = true;
      S.label = meta ? meta.label : special.label;
      console.warn("[LFNY en order] 取不到顺序（wiki 不可达或该期不在内置快照）：", S.pid);
      S.hud.style.display = "";
      renderFail();
    } else {
      S.hud.style.display = "none";
    }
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

  window.__snlDebug = { S, boot, playlistMap, findPlaylist, advanceSeason, moveBlock };
  setTimeout(boot, 800);
  setTimeout(boot, 2500);
})();
