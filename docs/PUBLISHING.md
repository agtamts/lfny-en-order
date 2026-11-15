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
> Plays SNL episode playlists on YouTube in the order the sketches actually aired.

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
