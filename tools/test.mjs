// 回归测试：用 fixtures 里的「维基行 + 片单」跑一遍匹配，比对顺序
//   node tools/test.mjs            全部跑
//   node tools/test.mjs --update   把当前输出写成新的 expected（只在人工核对过之后用）
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, loadSNL } from "./lib.mjs";

const SNL = loadSNL();
const FIX = path.join(ROOT, "tools/fixtures");
const UPDATE = process.argv.includes("--update");
const CATS = new Set(["Cold Open", "Monologue", "Sketch", "Pre-recorded", "Weekend Update", "Music Performance", "Other"]);

// 人工核对过的金标准：断言「某一行必须由某条视频占位」。
// 和 expected 快照不同，这些是查过维基原文后写下的，用来防算法退化。
const GOLD = {
  S51E1: [
    { row: "The Kid From Number Eight", contains: "El Chavo Del Ocho",
      why: "维基简介写明 The Kid From Number Eight 就是 El Chavo Del Ocho 的英文版" },
  ],
};

let fail = 0;
const files = readdirSync(FIX).filter(f => f.endsWith(".json")).sort();
if (!files.length) { console.log("没有 fixtures"); process.exit(1); }

for (const file of files) {
  const p = path.join(FIX, file);
  const fx = JSON.parse(readFileSync(p, "utf8"));
  const blocks = SNL.match(fx.rows, fx.videos);
  const got = blocks.flatMap(b => b.videos.map(v => v.vid));
  const problems = [];

  if (got.length !== fx.expected.length) {
    problems.push(`视频条数 ${got.length}，期望 ${fx.expected.length}`);
  }
  for (let i = 0; i < Math.min(got.length, fx.expected.length); i++) {
    if (got[i] !== fx.expected[i]) {
      const t = id => (fx.videos.find(v => v.vid === id) || {}).title || id;
      problems.push(`第 ${i + 1} 条不同：得到「${t(got[i])}」，期望「${t(fx.expected[i])}」`);
      break;
    }
  }
  for (const b of blocks) {
    if (!CATS.has(b.cat)) problems.push(`未知分类「${b.cat}」（${b.wiki}）`);
    if (![0, 1, 2, 3].includes(b.group)) problems.push(`未知分区 ${b.group}（${b.wiki}）`);
  }
  const placed = new Set(got);
  const lost = fx.videos.filter(v => !placed.has(v.vid));
  if (lost.length) problems.push(`有条目没进队列：${lost.map(v => v.title).join(" / ")}`);

  const name = `S${fx.season}E${fx.ep}`;
  for (const g of GOLD[name] || []) {
    const blk = blocks.find(b => b.wiki === g.row);
    if (!blk) problems.push(`金标准：${g.row} 这一行不在输出里`);
    else if (!blk.videos.some(v => v.title.includes(g.contains)))
      problems.push(`金标准：${g.row} 应落「${g.contains}」（${g.why}），实际是 ${
        blk.videos.map(v => v.title).join(" / ") || "未上传"}`);
  }
  if (problems.length) {
    fail++;
    console.log(`✗ ${name}  ${problems.length} 个问题`);
    problems.forEach(x => console.log("   -", x));
  } else {
    console.log(`✓ ${name}  ${blocks.length} 块 / ${got.length} 条`);
  }

  if (UPDATE) {
    fx.expected = got;
    writeFileSync(p, JSON.stringify(fx, null, 1));
  }
}

console.log(fail ? `\n${fail} 个 fixture 未通过` : "\n全部通过");
process.exit(fail ? 1 : 0);
