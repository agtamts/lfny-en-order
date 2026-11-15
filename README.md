# LFNY en order

A Chrome extension that plays Saturday Night Live episode playlists on YouTube **in the order the sketches actually aired**.

SNL's official YouTube channel puts every clip of an episode into one playlist — but not in broadcast order, and Weekend Update is split into several clips. This extension reads the real rundown from [snl.fandom.com](https://snl.fandom.com/wiki/Episode_Guide) and plays the clips back to back in that order, so an episode runs the way it did on TV.

![Cold Open → Monologue → Sketch → Weekend Update → Music → CUT FOR TIME](docs/screenshot.png)

> Unofficial fan tool. Not affiliated with NBC, Saturday Night Live or the SNL Fandom wiki.

## What it does

- **Detects the episode** from the playlist title (`SNL | Season 51 Episode 17 | Colman Domingo`).
- **Fetches the broadcast order** from that episode's page on the SNL Fandom wiki (the colour-coded lineup table), then aligns the YouTube clips to it.
- **Plays straight through.** When a clip ends it jumps to the next one in broadcast order; when the episode ends it rolls on into the next episode, and from a season finale into the next season's premiere.
- **Splits the list into sections** the way the wiki does: the broadcast itself, `CUT FOR TIME` (C1, C2 …) and `POST-BROADCAST` (P1, P2 …).
- **Tags every clip** with the wiki's own classification: Cold Open, Monologue, Sketch, Pretape, WU, Music, Other. (The wiki files Monologue under "Other"; here it gets its own tag.)
- **Remembers your place** per episode — reopen a playlist and it offers `Resume #7`.
- **Lets you fix the order.** ▲▼ moves a whole segment; inside Weekend Update it reorders the individual clips instead, because that is where the wiki's ordering is least reliable. Edits are stored locally; `Reset order` puts the wiki order back.
- **Speaks your language.** UI strings ship in English and Simplified Chinese and follow Chrome's UI language.

## Install (unpacked)

1. Download or clone this repo.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `extension/` folder.

Open any SNL episode playlist on YouTube and press *Play all*. The pill in the bottom-right corner shows `S51E17 · 2/14`; click it for the full running order.

## How it works

```
playlist title ──► season/episode ──► snl.fandom.com episode page
                                              │
                                              ▼
                             colour-coded lineup rows (broadcast order)
                                              │
YouTube playlist clips ───────────────────────┴──► fuzzy match ──► ordered queue
                                                                        │
                                            video 'timeupdate' ─────────┘
                                              (0.45 s before the end, so
                                               YouTube's own autoplay
                                               doesn't win the race)
```

All matching happens locally in the content script. Wiki responses are cached in `chrome.storage.local` for 7 days; a bundled snapshot of season 51 is used if the wiki cannot be reached.

## Notes and limitations

- Broadcast order comes from a community-edited wiki. It is usually right, but not always — hence the manual reorder.
- Some segments are **not on YouTube at all** (most music performances, occasional pulled clips). They appear as dimmed rows without a number and are skipped.
- Only episode playlists in the `SNL | Season N Episode M | Host` format are touched. Every other YouTube page is left alone.
- The playlist must be one of the official per-episode playlists; a hand-made playlist is not detected.

## Privacy

No data is collected, no analytics, no accounts. The extension reads the current YouTube playlist from the page and requests the relevant SNL Fandom wiki page. Everything else (settings, manual order, resume point) stays in your browser's local extension storage. See [PRIVACY.md](PRIVACY.md).

## Development

```bash
node tools/test.mjs                       # 回归测试：fixtures 里的维基行+片单，比对顺序
node tools/fetch-fixtures.mjs 51:17 52:5  # 抓新 fixture（改匹配逻辑后补几个）
node tools/build-fallback.mjs --season 51,52   # 重新生成 extension/fallback.json
bash package.sh                           # stamp → 测试 → 预检 → 出 zip
```

- `extension/lib.js` 是**唯一一份**解析 + 匹配实现，浏览器和 node 工具共用；改它就等于改了全部。
- `tools/` 需要装了 `yt-dlp` 的 python（脚本会自动找；找不到就把路径写进 `.ytdlp-python`）。
- `extension/build.js` 是 stamp 生成的缓存版本号，改了 `lib.js`/`content.js` 就跟着变，旧顺序缓存自动失效。

## License

MIT — see [LICENSE](LICENSE).

---

# 中文说明

把 YouTube 上 SNL 的分集播放列表，按节目**实际播出顺序**重新排列并连续播放的 Chrome 扩展。

非官方粉丝工具，与 NBC、Saturday Night Live、SNL Fandom 无关。

SNL 官方频道会把一期的所有片段塞进同一个播放列表，但顺序和电视播出不一样，Weekend Update 还会被拆成好几条。这个扩展会去 [snl.fandom.com](https://snl.fandom.com/wiki/Episode_Guide) 读那一期的播出顺序，把片段对齐后一段接一段播放。

## 功能

- 从片单标题认出「第几季第几期」，去维基抓到当期的播出顺序
- 播完自动跳下一段；一期播完自动接下一期，季终接下一季第 1 期
- 列表按维基结构分区：正式播出 / `CUT FOR TIME`（C1、C2…）/ `POST-BROADCAST`（P1、P2…）
- 每段带分类标签：Cold Open、Monologue、Sketch、Pretape、WU、Music、Other
- 每期记住看到第几段，下次打开可以「继续第 N 段 / Resume #N」
- ▲▼ 可以调整顺序：整段挪动；Weekend Update 内部则是调整它自己那几条的先后（这里最容易错）
- 界面中英双语，跟随 Chrome 的界面语言

## 安装（开发者模式）

1. 下载或 clone 本仓库
2. Chrome 打开 `chrome://extensions`
3. 右上角打开「开发者模式」
4. 点「加载已解压的扩展程序」，选 `extension/` 文件夹

打开任意一期 SNL 片单点 Play all 即可，右下角胶囊显示进度，点开是完整顺序表。

## 说明

- 顺序来自网友编辑的维基，绝大多数正确，偶尔有误 —— 所以留了手动调整
- 有些段落 YouTube 上根本没有（多数音乐表演、个别被撤下的片段），会以灰色无编号行显示并跳过
- 只对 `SNL | Season N Episode M | Host` 格式的官方分集片单生效，其它页面完全不干预
- 不收集任何数据，设置和手动顺序只存在本地
