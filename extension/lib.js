// LFNY en order —— 唯一一份解析 + 匹配实现
// 浏览器里由 content.js 使用；tools/*.mjs 用同一份文件跑回归和生成 fallback。
//
// 维基 wikitext ──► wiki.episodeRows() ──► match() ──► 播出顺序
(function (global) {
  /* ============================================================
   * 一、fandom 维基解析（纯函数，输入 wikitext，输出结构化行）
   * ============================================================ */

  const COLORS = /^(grey|gray|black|darkred|navy|white|red|blue|green|purple|orange|yellow|darkblue|pink|brown|teal|gold|silver|maroon|olive|cyan|magenta|#?[0-9a-fA-F]{3,8})$/;

  // 颜色 → fandom 的分类（见 Template:Lineup-key）
  const COLOR_CAT = {
    grey: "Cold Open", gray: "Cold Open",
    darkred: "Sketch",
    navy: "Pre-recorded",
    "#bf7b00": "Weekend Update",
    green: "Music Performance",
    black: "Other", "#191919": "Other",
  };

  // 章节切分：{ "sketches and musical performances": "正文", ... }
  function splitSections(wt) {
    const heads = [...wt.matchAll(/\n(==+)[ \t]*([^=\n]+?)[ \t]*\1[ \t]*\n/g)]
      .map(m => ({ start: m.index, end: m.index + m[0].length, name: m[2].trim().toLowerCase() }));
    const out = {};
    heads.forEach((h, i) => {
      const next = i + 1 < heads.length ? heads[i + 1].start : wt.length;
      if (!(h.name in out)) out[h.name] = wt.slice(h.end, next);
    });
    return out;
  }

  // 按顶层 | 切分模板参数（跳过 {{...}} 和 [[...]] 里的）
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

  // "{{lineup3|颜色|标题|图|简介}}" 序列 → [{title, cat}]
  function lineupRows(body) {
    const rows = []; let i = 0;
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
      if (title) {
        // 简介里常写着别名（"…El Chavo Del Ocho - or, 'The Kid From Number 8.'"），
        // 别名匹配只靠它，所以必须留下
        const summary = args.length >= 4 ? cleanWiki(args[args.length - 1]).slice(0, 400) : "";
        rows.push({ title, cat: COLOR_CAT[color || ""] || "Other", summary });
      }
      i = j;
    }
    return rows;
  }

  // 整页 → [{title, cat, group}]，group: 0 正式播出 / 1 Cut for Time / 2 Post-Broadcast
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

  // Episode Guide → { 第几期: "May 16, 2026" }
  function parseGuide(wt, season) {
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
    return Object.keys(map).length ? map : null;
  }

  /* ============================================================
   * 二、匹配：维基行（播出顺序）× YouTube 片单（上传顺序）
   * ============================================================ */

  const MG_RE = /(.+?)\s+performed\s+["\u201c](.+?)["\u201d]/;
  const STOP = new Set(["the", "a", "an"]);
  const GENERIC = new Set(["movie", "trailer", "commercial", "the", "a", "an", "live", "sketch",
    "part", "2", "3", "4", "and", "of", "with", "ft"]);
  const MONO = /monologue/i;

  const stripSnl = t => (t || "").replace(/\s*-\s*SNL\s*$/i, "").trim();

  function classify(title) {
    const t = (title || "").toLowerCase();
    if (t.includes("cold open")) return "cold_open";
    if (t.includes("opening montage")) return "montage";
    if (t.includes("monologue")) return "monologue";
    if (t.includes("commercial bumper") || t.includes("next episode")) return "bumper";
    if (t.startsWith("weekend update")) return "wu";
    if (t.startsWith("goodbyes") || t.includes("closing credits")) return "goodbye";
    if (t.includes(" performed ")) return "musical";
    return "sketch";
  }

  // 过渡性片段（不算正片）：开场蒙太奇 / 下期预告 / 道别 / 乐队镜头 / 悼念
  function isDropped(title) {
    const c = classify(title);
    if (c === "montage" || c === "bumper" || c === "goodbye") return true;
    const t = (title || "").toLowerCase();
    return t.includes("band shot") || t.includes("in memoriam");
  }

  function norm(s) {
    return (s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ")
      .split(" ").filter(w => w && !STOP.has(w)).join(" ").trim();
  }

  function lcsRatio(a, b) {
    if (!a.length || !b.length) return 0;
    const m = a.length, n = b.length;
    let prev = new Array(n + 1).fill(0), cur = new Array(n + 1).fill(0);
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
      }
      [prev, cur] = [cur, prev];
      cur.fill(0);
    }
    return (2 * prev[n]) / (m + n);
  }

  function sim(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return 0.92;
    const ta = new Set(a.split(" ")), tb = new Set(b.split(" "));
    const small = ta.size <= tb.size ? ta : tb, big = small === ta ? tb : ta;
    let subset = true;
    for (const w of small) if (!big.has(w)) { subset = false; break; }
    if (subset && small.size) return small.size >= 2 ? 0.85 : 0.62;
    let inter = 0;
    for (const w of ta) if (tb.has(w)) inter++;
    const jac = inter / (ta.size + tb.size - inter);
    return Math.max(lcsRatio(a, b) * 0.85, jac);
  }

  function distinct(t) {
    return new Set(norm(t).split(" ").filter(w => w && !GENERIC.has(w)));
  }

  // rows: [{title, cat, group}]  videos: [{vid, title}] 片单原顺序
  function match(rows, videos) {
    const rk = r => r.title + "\u0000" + (r.group || 0);   // 行身份 = 标题 + 分组（同名不同分组是不同的段）
    const vids = videos.map((v, i) => ({
      ...v, clean: stripSnl(v.title), used: false, i,
      wu: stripSnl(v.title).toLowerCase().startsWith("weekend update"),
    }));
    const matches = [];
    const has = r => matches.some(m => m.key === rk(r));

    // A: 维基行里点名了 Weekend Update 的某个子段
    for (const r of rows) {
      if (classify(r.title) !== "wu" || !r.title.includes(":")) continue;
      const sub = r.title.split(":").slice(1).join(":").trim();
      if (!sub) continue;
      let best = null, bs = 0;
      for (const v of vids) {
        if (v.used || !v.wu) continue;
        const s = sim(sub, v.clean.split(":").slice(1).join(":"));
        if (s > bs) { best = v; bs = s; }
      }
      if (best && bs >= 0.6) { best.used = true; matches.push({ src: "wu_sub", key: rk(r), title: r.title, grp: r.group || 0, idx: [best.i], score: bs }); }
    }

    // B: 逐行贪心匹配
    const pending = rows.filter(r => !isDropped(r.title) && !has(r));
    const scored = [];
    pending.forEach(r => {
      const k = classify(r.title);
      for (const v of vids) {
        if (v.used) continue;
        const c = v.clean;
        let score = 0;
        if (k === "cold_open") {
          if (c.toLowerCase().includes("cold open")) score = sim(r.title.replace(/Opening/g, "Open"), c) + 0.15;
        } else if (k === "monologue") {
          if (c.toLowerCase().includes("monologue")) score = 0.85;
        } else if (k === "wu") {
          if (v.wu) score = 0.3;
        } else if (k === "musical") {
          const m = MG_RE.exec(r.title);
          if (m && c.toLowerCase().startsWith(m[1].trim().toLowerCase())) {
            score = sim(m[2], c.split(":").slice(1).join(":")) + 0.2;
          }
        } else {
          if (v.wu) continue;
          score = sim(r.title, c);
          if (/monologue|cold open/i.test(c)) score *= 0.5;
          if (c.includes(":")) score = Math.max(score, sim(r.title, c.split(":")[0]));
        }
        if (score > 0) scored.push({ score, r, v });
      }
    });
    scored.sort((a, b) => b.score - a.score);
    const taken = new Set();
    for (const s of scored) {
      if (s.v.used || taken.has(rk(s.r)) || s.score < 0.45) continue;
      s.v.used = true; taken.add(rk(s.r));
      matches.push({ src: "row", key: rk(s.r), title: s.r.title, grp: s.r.group || 0, idx: [s.v.i], score: s.score });
    }

    // C1: 带简介的 WU 行（Cut for Time / Post-Broadcast 里的 WU 子段）用简介里的人名去配具体视频
    for (const r of rows) {
      if (classify(r.title) !== "wu" || (r.group || 0) === 0 || has(r)) continue;
      const hay = new Set(norm(`${r.title} ${r.summary || ""}`).split(" "));
      if (!hay.size) continue;
      let best = null, bs = 0;
      for (const v of vids) {
        if (v.used || !v.wu) continue;
        const toks = [...distinct(v.clean)].filter(t => t.length >= 4);
        if (!toks.length) continue;
        const hit = toks.filter(t => hay.has(t)).length;
        const score = hit / toks.length;
        if (hit >= 2 && score >= 0.5 && score > bs) { best = v; bs = score; }
      }
      if (best) {
        best.used = true;
        matches.push({ src: "alias", key: rk(r), title: r.title, grp: r.group || 0, idx: [best.i], score: bs });
      }
    }

    // C2: 剩下的 Weekend Update 片段归到主条目（group 0），保持片单顺序
    const mainWu = rows.find(r => classify(r.title) === "wu" && !r.title.includes(":") && (r.group || 0) === 0);
    const wuLeft = vids.filter(v => !v.used && v.wu);
    if (wuLeft.length) {
      let target = matches.find(m => mainWu && m.title === mainWu.title && m.grp === 0);
      if (!target && mainWu) { target = { src: "row", key: rk(mainWu), title: mainWu.title, grp: 0, idx: [] }; matches.push(target); }
      if (target) { target.idx.push(...wuLeft.map(v => v.i)); wuLeft.forEach(v => { v.used = true; }); }
    }

    // D: 剩余视频 vs 仍未匹配的维基行（维基改过名的情形）
    for (const r of rows) {
      if (isDropped(r.title) || has(r)) continue;
      const dr = distinct(r.title);
      let best = null, bs = 0;
      for (const v of vids) {
        if (v.used) continue;
        const dv = distinct(v.clean);
        let inter = 0;
        const union = new Set([...dr, ...dv]);
        for (const w of dr) if (dv.has(w)) inter++;
        if (!inter) continue;
        let s = inter / union.size;
        let sub = true;
        const small = dr.size <= dv.size ? dr : dv, big = small === dr ? dv : dr;
        for (const w of small) if (!big.has(w)) { sub = false; break; }
        if (sub) s += 0.3;
        if (s > bs) { best = v; bs = s; }
      }
      if (best && bs >= 0.55) { best.used = true; matches.push({ src: "renamed", key: rk(r), title: r.title, grp: r.group || 0, idx: [best.i], score: bs }); }
    }

    // E: 维基简介里写的别名（例：The Kid From Number Eight 的简介里有 El Chavo Del Ocho）
    const aliasRows = rows.filter(r => !isDropped(r.title) && !has(r));
    if (aliasRows.length) {
      const pool = vids.filter(v => !v.used && !v.wu);
      const scored = [];
      for (const r of aliasRows) {
        const hay = new Set(norm(`${r.title} ${r.summary || ""}`).split(" "));
        if (!hay.size) continue;
        for (const v of pool) {
          const toks = [...distinct(v.clean)].filter(t => t.length >= 4);
          if (!toks.length) continue;
          const hit = toks.filter(t => hay.has(t)).length;
          const score = hit / toks.length;
          if (hit >= 2 && score >= 0.5) scored.push({ score, v, r });
        }
      }
      scored.sort((a, b) => b.score - a.score);
      for (const s of scored) {
        if (s.v.used || has(s.r)) continue;
        // 同一视频对两行的分数太接近就不猜，宁可留成 extra
        const rival = scored.find(x => x.v === s.v && x.r.title !== s.r.title && !has(x.r));
        if (rival && s.score - rival.score < 0.15) continue;
        s.v.used = true;
        matches.push({ src: "alias", key: rk(s.r), title: s.r.title, grp: s.r.group || 0, idx: [s.v.i], score: s.score });
      }
    }

    // 片单里有、维基里没有的：不静默丢，单列出来
    for (const v of vids) {
      if (v.used) continue;
      v.used = true;
      matches.push({ src: "extra", title: v.clean, idx: [v.i], extra: true });
    }

    // 维基有、片单没有
    for (const r of rows) {
      if (isDropped(r.title) || has(r)) continue;
      matches.push({ src: "missing", key: rk(r), title: r.title, grp: r.group || 0, idx: [] });
    }

    const orderOf = new Map();
    rows.forEach((r, i) => { if (!orderOf.has(rk(r))) orderOf.set(rk(r), i); });
    matches.sort((a, b) => (orderOf.get(a.key) ?? 1e6) - (orderOf.get(b.key) ?? 1e6));

    const catOf = new Map(), groupOf = new Map();
    rows.forEach(r => {
      if (!catOf.has(rk(r))) catOf.set(rk(r), r.cat || "Other");
      if (!groupOf.has(rk(r))) groupOf.set(rk(r), r.group || 0);
    });

    return matches.map(m => {
      const cat = m.extra
        ? (MONO.test(m.title) ? "Monologue" : "Other")
        : (MONO.test(m.title) || m.idx.some(i => MONO.test(vids[i].clean)))
          ? "Monologue" : (catOf.get(m.key) || "Other");
      const flags = [];
      // 相似度偏低 = 这段可能是靠猜配上的
      if (m.score != null && m.score < 0.62) flags.push("low-match");
      // Weekend Update 内部几条的先后是按片单上传顺序推的，维基只给一条
      if (cat === "Weekend Update" && m.idx.length > 1) flags.push("wu-order");
      // 靠"改名"阶段兜上的，也提示一下
      if (m.src === "renamed") flags.push("renamed");
      // 靠维基简介里的别名称配上的（如 The Kid From Number Eight = El Chavo Del Ocho）
      if (m.src === "alias") flags.push("alias");
      return {
        wiki: m.title,
        cat,
        group: m.extra ? 3 : (m.grp != null ? m.grp : (groupOf.get(m.key) || 0)),
        extra: !!m.extra,
        kind: m.idx.length ? classify(m.title) : "missing",
        missing: !m.idx.length,
        src: m.src,
        confidence: m.score != null ? Math.round(m.score * 100) / 100 : null,
        flags,
        videos: m.idx.sort((x, y) => x - y).map(i => ({ vid: vids[i].vid, title: vids[i].clean, i: vids[i].i })),
      };
    });
  }

  const API = { match, classify, sim, stripSnl, norm,
    wiki: { splitSections, splitTop, cleanWiki, lineupRows, episodeRows, parseGuide, COLOR_CAT } };

  global.SNL = API;
  global.SNLMatch = API;          // 兼容旧引用
})(typeof window !== "undefined" ? window : globalThis);
