# LFNY en order

把 YouTube 上 Saturday Night Live 的分集播放列表，按节目**实际播出顺序**重新排列并连续播放的浏览器扩展（Chrome / Firefox）。

A browser extension (Chrome & Firefox) that plays SNL episode playlists on YouTube **in the order the sketches actually aired**.

SNL 官方频道会把一期的所有片段塞进同一个播放列表，但顺序和电视播出不一样，Weekend Update 还会被拆成好几条。这个扩展会去 [snl.fandom.com](https://snl.fandom.com/wiki/Episode_Guide) 读那一期的播出顺序，把片段对齐后一段接一段播放，还原电视上的样子。

![screenshot](docs/screenshot.png)

> 非官方粉丝工具。与 NBC、Saturday Night Live、SNL Fandom 无关。
> Unofficial fan tool. Not affiliated with NBC, Saturday Night Live or the SNL Fandom wiki.

## 功能 What it does

- 从片单标题认出「第几季第几期」，去维基抓当期播出顺序
- 播完自动跳下一段；一期播完自动接下一期，季终接下一季第 1 期
- 列表按维基结构分区：正式播出 / `CUT FOR TIME`（C1…）/ `POST-BROADCAST`（P1…）
- 每段带分类标签：Cold Open / Monologue / Sketch / Pretape / WU / Music / Other
- 每期记住看到第几段，下次可以「继续第 N 段」
- ▲▼ 调整顺序：整段挪动；Weekend Update 内部调整它自己那几条
- 界面中英双语，跟随浏览器界面语言

## 安装 Install

### Chrome
1. Chrome 打开 `chrome://extensions`，右上角打开「开发者模式」
2. 点「加载已解压的扩展程序」，选本仓库的 `extension/` 文件夹

### Firefox
1. 先打包出 Firefox 版：`bash package-firefox.sh`
2. Firefox 打开 `about:debugging#/runtime/this-firefox` →「临时载入附加组件…」
3. 选 `dist/firefox/manifest.json`（不是 `extension/` 下面那个）

打开任意一期 SNL 片单点 Play all 即可。右下角胶囊显示 `S51E17 · 2/14`，点开是完整顺序表。

## 工作原理 How it works

```
playlist title ──► season/episode ──► snl.fandom.com episode page
                                          │
                                          ▼
                         colour-coded lineup rows (broadcast order)
                                          │
YouTube playlist clips ───────────────────┴──► fuzzy match ──► ordered queue
                                                                   │
                                        video 'timeupdate' ────────┘
                                        (结束前 10 秒切段；广告播放中不切)
```

匹配全部在本地 content script 里完成。**已核准的期**优先从 GitHub Pages 拉取（`agtamts.github.io/lfny-en-order-data/approved.json`，本地缓存 1 小时），拉不到时退回内置快照；未核准的期现场抓维基自动匹配，维基不可达时再退回自动生成的快照（S50–S52 共 47 期）。

## 数据来源与人工核对

顺序来自 SNL Fandom 维基（网友编辑，绝大多数正确、偶尔有误）。为了把维基对不上、或顺序存疑的期数修准，配了一套人工核对 + 自动分发管线：

- 核对工作台：<https://lfny.agtamts.uk>（Cloudflare Workers + D1）
- GitHub Actions **每周自动导入**新期数（周一/周四），随节目播出自动进后台待核准
- `node tools/sync.mjs` —— 手动推送自动顺序 + find 对照到后台
- 后台核准后，点工作台「⇧ 导出」按钮（或 `gh workflow run auto-export-approved -R agtamts/lfny-en-order-data`）把已核准的期发布到 <https://agtamts.github.io/lfny-en-order-data/approved.json>
- 插件运行时从这个公开 JSON 拉核准顺序；`node tools/pull-export.mjs` 则把同一份数据回灌进 `extension/fallback.json` 作离线兜底

## 说明 Notes and limitations

- 顺序来自社区维基，通常正确但不保证——所以留了手动调整
- 有些段落 YouTube 上根本没有（多数音乐表演、个别被撤下的片段），以灰色无编号行显示并跳过
- 只对 `SNL | Season N Episode M | Host` 格式的官方分集片单生效，其它页面完全不干预
- 不收集任何数据，设置和手动顺序只存在本地

## 开发 Development

```bash
node tools/test.mjs                       # 回归测试：fixtures 里的维基行+片单，比对顺序
node tools/sync.mjs                       # 推送自动顺序 + 音乐表演自动化到核对后台
node tools/pull-export.mjs                # 回灌已核准的期到 fallback.json
node tools/build-fallback.mjs --season 50,51,52   # 重新生成自动快照
bash package.sh                           # Chrome 包：stamp → 测试 → 预检 → zip
bash package-firefox.sh                   # Firefox 包：派生 gecko 配置 → zip + 未打包目录
```

- `extension/lib.js` 是**唯一一份**解析 + 匹配实现，浏览器和 node 工具共用；改它就等于改了全部。
- `tools/` 需要装了 `yt-dlp` 的 python（脚本会自动找；找不到就把路径写进 `.ytdlp-python`）。
- `extension/build.js` 是 stamp 生成的缓存版本号，改了 `lib.js`/`content.js` 就跟着变，旧顺序缓存自动失效。

## Privacy

不收集数据、无分析、无账号。扩展只读取当前 YouTube 播放列表页面内容，并按需请求 SNL Fandom 维基页面。其余（设置、手动顺序、断点）都在浏览器本地存储。见 [PRIVACY.md](PRIVACY.md)。

## License

MIT — see [LICENSE](LICENSE).
