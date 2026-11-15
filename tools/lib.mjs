// 在 node 里加载 extension/lib.js（浏览器里同一份实现）
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function loadSNL() {
  const src = readFileSync(path.join(ROOT, "extension/lib.js"), "utf8");
  new Function(src)();               // IIFE 会把 SNL 挂到 globalThis
  if (!globalThis.SNL) throw new Error("lib.js 没有导出 SNL");
  return globalThis.SNL;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
