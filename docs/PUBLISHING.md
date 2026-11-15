# 上线清单（Chrome Web Store / GitHub）

代码这边已经就绪：`bash package.sh` 会生成 `dist/snl-en-order-vX.Y.Z.zip`（manifest.json 在压缩包根目录，14 个文件，约 105 KB）。

---

## 一、GitHub（5 分钟，免费）

仓库内容就是这个文件夹（`dist/` 和 `*.zip` 已被 .gitignore 忽略）。

```bash
cd "~/Desktop/agt/projects/SNL en order"
git init -b main
git add -A
git commit -m "SNL en order: play SNL YouTube playlists in broadcast order"
gh repo create snl-en-order --public --source=. --push
```

- 名字建议 `snl-en-order`（与扩展名一致）
- 如果想让别人直接装：README 里的「加载已解压」步骤就够了；也可以顺手开 GitHub Releases，把 `dist/*.zip` 作为附件挂上，别人解压即用
- 隐私政策文件 `PRIVACY.md` 已在仓库里，Chrome 商店填隐私政策 URL 时可以直接用：
  `https://github.com/<你的账号>/snl-en-order/blob/main/PRIVACY.md`

## 二、Chrome Web Store（需要 $5 一次性开发者注册）

### 1. 前置

1. 打开 https://chrome.google.com/webstore/devconsole
2. 用 Google 账号登录，付一次 $5 注册开发者（信用卡，永久有效）
3. 填开发者名称和联系邮箱（会公开显示在商品页）

### 2. 上传

- New item → 上传 `dist/snl-en-order-v1.6.0.zip`
- 上传后商店会自动读取 `manifest.json`：名称、描述、图标、权限都会带出来

### 3. 需要填的表单

| 项目 | 填什么 |
|---|---|
| 类别 | Productivity → Tools（或 Entertainment） |
| 语言 | English（默认）+ 添加 Chinese (Simplified) |
| 截图 | `docs/screenshot.png`（1280×800，已备好） |
| 小图标/宣传图 | 可选：440×280 图块 |
| 单一用途说明 | Plays SNL episode playlists on YouTube in their original broadcast order. |
| 权限理由：`storage` | Stores the user's manual clip order and resume position locally. |
| 权限理由：host `snl.fandom.com` | Reads the episode's broadcast order from the SNL wiki. |
| 权限理由：content script on `youtube.com` | Reads the current playlist and advances to the next clip. |
| 数据使用声明 | 勾选"不收集用户数据"，三项都选 No（无分析、无广告、无出售） |
| 隐私政策 URL | GitHub 上的 `PRIVACY.md` 链接（见上） |
| 远程代码 | 选"No, I am not using remote code"（所有 JS 都在包内） |

### 4. 文案（可直接复制）

**English — short description**
> Plays SNL episode playlists on YouTube in the order the clips actually aired, back to back.

（商店描述上限 **132 字符**，manifest 里的 `__MSG_extDesc__` 也按语言校验；`package.sh` 现在会预检这一条，超了直接拒绝打包。）

**English — detailed description**
> SNL's official YouTube channel puts every clip of an episode into one playlist — but not in broadcast order, and Weekend Update is split into several clips.
>
> SNL en order reads the real rundown from the SNL Fandom wiki and plays the clips back to back in that order:
>
> • Auto-advance clip by clip, then roll into the next episode
> • Sections for CUT FOR TIME and POST-BROADCAST clips, numbered C1/P1
> • Every clip tagged Cold Open / Monologue / Sketch / Pretape / WU / Music / Other
> • Remembers where you stopped in each episode
> • ▲▼ to fix the order — inside Weekend Update it reorders the individual clips
> • English and Simplified Chinese UI
>
> No accounts, no analytics, no data collection. Everything stays in your browser.

**中文 — 简短说明**
> 在 YouTube 上按实际播出顺序连播 SNL 分集播放列表。

**中文 — 详细说明**
> SNL 官方频道把一期的所有片段塞进同一个播放列表，顺序却和电视播出不一样，Weekend Update 还被拆成好几条。
>
> SNL en order 会从 SNL Fandom 维基读到那一期的真实播出顺序，然后照着播：
>
> • 一段播完自动接下一段，一期播完自动进下一期
> • 单独列出 CUT FOR TIME（C1…）和 POST-BROADCAST（P1…）分区
> • 每段标注 Cold Open / Monologue / Sketch / Pretape / WU / Music / Other
> • 记住每期看到第几段，下次可以接着看
> • ▲▼ 可以手动调整顺序，Weekend Update 内部也能单独调
> • 中英双语界面
>
> 不收集任何数据，所有设置只存在本地。


### 图片规格（商店最容易卡的地方）

| 栏位 | 尺寸 | 文件 | 要求 |
|---|---|---|---|
| Store icon（商品图标） | **128×128** | `docs/store-icon-128.png`（或 `.jpg`） | **必须不透明**——带透明圆角的 PNG 会被拒，报错文案是 "The image size is incorrect"，其实是 alpha 通道的问题 |
| Screenshot（截图） | 1280×800 或 640×400 | `docs/screenshot.png` | PNG/JPEG，不能有透明 |
| Small promo tile（可选） | 440×280 | — | 不做也行 |
| Marquee（可选） | 1400×560 | — | 只在首页推荐位用 |

扩展包里 `extension/icon*.png` 保留透明没关系，Chrome 运行时接受；只有**商品页那一栏**要求不透明。

### 权限理由（整段复制进后台，各 ≤1000 字符）

**storage**（585 字符）

```
Used only for three small pieces of local state, all required by the single purpose:

1) Order cache — the broadcast order computed for the open episode playlist, cached 7 days so the SNL wiki is not queried on every page load.
2) Manual order — when the user corrects the running order with the ▲▼ buttons, that per-episode order must survive reloads.
3) Resume point — the clip last watched in each episode, so the panel can offer "Resume #7".

chrome.storage.local only. Nothing is synced, transmitted, sold or shared, and no personal data is stored. Uninstalling deletes all of it.
```

**Host permission**（889 字符）

```
1) https://www.youtube.com/* — the content script that implements the single purpose. On an SNL episode playlist it reads the playlist title plus the clip titles/video IDs the page already shows, then loads the next clip of that same playlist in broadcast order. It does not read account, comment or history data, and stays inactive on every other YouTube page (the UI is hidden unless an official "SNL | Season N Episode M | Host" playlist is detected).

2) https://snl.fandom.com/* — read-only GETs to the public MediaWiki API (action=parse&prop=wikitext) for that episode's lineup table, the source of the broadcast order. Only the episode page name is sent (e.g. "May 16, 2026"), credentials omitted: no cookies, tokens or identifiers.

No tabs, history, bookmarks, scripting or debugger permissions are requested. The only thing added to the page is the extension's own overlay panel.
```

> 要点：审核员最在意「这个权限是不是单一用途必需」。这两段都写清了**具体存了什么/读了什么**、**只在什么条件下运行**、**没有申请哪些权限**。Host 那段同时覆盖了 `snl.fandom.com` 的 host permission 和 `youtube.com` 的 content script 匹配范围——后台把它们算在同一个框里。


### Test instructions（粘进后台，省一轮来回）

```
1) Open this official SNL episode playlist:
   https://www.youtube.com/playlist?list=PLS_gQd8UB-hLwl2RQorUAH4TztYNl276j
2) Click "Play all" (any clip will do).
3) A small pill appears at the bottom-right: "S51E20 · 1/17". Click it to see the full
   running order; the episode's clips are re-sequenced into broadcast order, split into
   the main show, CUT FOR TIME (C1...) and POST-BROADCAST (P1...) sections.
4) Let a clip run to its last second (or seek to the end): playback advances to the next
   clip in broadcast order rather than YouTube's own playlist order.
5) The overlay stays hidden on any other YouTube page - that is expected, not a bug.
No account, login or credentials are needed.
```

### 各标签是否必填

| 标签 | 必填 | 备注 |
|---|---|---|
| Package | 是 | 上传 zip |
| Store listing | 是 | 名称/描述/图标/截图/类别/语言 |
| Privacy | 是 | 单一用途、权限理由、数据使用、远程代码、隐私政策 URL |
| Distribution | 是 | 可见性（建议先 Unlisted）、地区、免费 |
| Test instructions | 否（强烈建议） | 审核员找不到入口就不会测 |
| Access | 否 | 无 OAuth/API 范围，可跳过 |
| Analytics | 否 | 自动统计，无需填写 |

### 5. 审核

- 提交后一般 1–3 个工作日；首次提交可能更久
- 常见退回原因：权限理由写得太笼统、截图与功能不符、描述里出现"SNL"商标暗示官方出品 → **文案里明确写 "unofficial"**（描述末尾加一句 `Unofficial fan tool, not affiliated with NBC or Saturday Night Live.`）
- 通过后扩展自动上架，后续更新只需重新上传 zip 并提高 version

### 6. 后续发版

```bash
# extension/manifest.json 里把 version 加一
bash package.sh
# 商店后台 → Package → Upload new package
```

---

## 三、注意事项

- **商标**：扩展名和描述避免暗示官方；建议在描述里保留 "unofficial fan tool" 这句话
- **YouTube 服务条款**：扩展只是切换播放哪一条视频（等同于用户自己点播单里的下一条），不下载、不遮挡、不修改广告；这类"播放列表排序"扩展商店里已有很多
- **不要用 `--load-extension` 发布流程**：Chrome 137 起该参数已移除，本地测试只能走「加载已解压」

---

## 四、同类扩展与定位（写商品页时用得上）

商店里「YouTube 播放列表排序」类扩展不少，但它们解决的是另一个问题：

| 扩展 | 用户量 / 评分 | 实际做什么 |
|---|---|---|
| Youtube Playlist Reverser | 2 万 / 4.2★ | 一键把自己播放列表倒序 |
| Playlist Sorter for YouTube | 343 / 5.0★ | 按标题、日期排序，可倒序，显示上传日期 |
| YouTube Playlist Organizer | 10 / 5.0★ | 用 AI 把 Watch Later 按主题分组，或按时长/标题/频道排序 |

同类还有 YouTube Playlist Date Sorter、Independent YouTube Playlist Manager、Playlist Pro for YouTube、YouTube Playlist Tools、YouTube Sort 等。

**共同点**：都是按**元数据**（日期/标题/时长/主题）重排，而且多数要**修改你自己的播放列表**（需要登录、会动你的数据）。

**我们的差异（商品页重点讲这个）**：
1. 顺序来自**外部权威来源**（SNL Fandom 维基的当期播出剧本），不是按元数据猜的；
2. **不修改你的播放列表**，只在本地覆盖播放顺序；
3. 一段播完**自动接下一段**，一期播完自动进下一期；
4. 还原电视结构：正式播出 / CUT FOR TIME / POST-BROADCAST 分区，带段落分类标签。

审核风险由此可控：不下载内容、不碰广告、不改用户数据，只是切换播放哪一条。
