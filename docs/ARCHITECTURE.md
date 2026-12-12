# FilePocket 架构设计

> 版本：0.8.1 · 更新：2026-12 · 作者：FilePocket contributors

本文描述 FilePocket 的整体架构、关键数据流、删除语义和扩展点。目标不是“功能堆叠”，而是让**原文件绝对安全**、索引可以随时丢弃、标签与预览体验足够顺滑。

---

## 1. 设计原则

1. **原文件优先（file-first）**：文件夹是事实来源；数据库只是一个可重建的索引。程序不移动、不改名、不写 XMP/EXIF、不改文件内容。
2. **本地优先（local-first）**：默认零网络请求。AI 标签是显式 opt-in，请求由用户配置的 API 接收。
3. **失败可恢复**：数据库损坏、索引丢失、程序断开，都不影响原始文档。软删除只改数据库；物理删除必须经过两次明确确认。
4. **标签是一等公民**：详情页最上方是独立 AI 标签模块，下方是 AI 内容提炼，再往下是内容标签墙；标签筛选、组合、颜色、折叠/横向滚动都围绕高频检索设计。
5. **可打包**：不引入原生 Node 模块，避免 `node-gyp` / Visual Studio Build Tools / Docker；`electron-builder portable` 直接输出一个 EXE。
6. **未抄参考产品源码**：TagSpaces、Paperless-ngx、Files 仅用于观察产品形态；本仓库的代码、数据结构和 UI 均为独立实现。

---

## 2. 技术选型

| 层 | 选型 | 原因 |
| --- | --- | --- |
| 桌面容器 | Electron 37 | Windows 便携打包成熟；Chromium 内置 PDF/字体/Canvas；无需 WebView2 额外部署 |
| 前端 | React 19 + TypeScript + Vite | 组件化标签墙；类型安全；构建简单 |
| 样式 | 手写 CSS + Design Tokens | 无 Tailwind 构建链；更精确地做标签流式布局与暗色主题 |
| 数据库 | sql.js（SQLite WASM） | 真正的 SQLite 语义；无原生编译；数据库文件可随 FilePocketData 备份 |
| 文件监控 | chokidar 3 | 纯 JS；支持轮询/事件两种模式 |
| DOCX | mammoth | DOCX → 安全 HTML，本地解析 |
| XLSX | 自研 OOXML 读取器（JSZip） | 不依赖原生 canvas；带图表的工作簿也能读 |
| PPTX | JSZip + OOXML 解析 | 提取幻灯片文字与内嵌图片，不依赖 PowerPoint |
| PDF | pdf.js（前端渲染）+ pdfjs legacy（主进程抽取文字） | 离线、可控、无插件 |
| 搜索 | SQLite `LIKE` + 多词 AND | 中文不需要额外分词即可命中；后续可平滑替换 FTS5 |
| 打包 | electron-builder portable | 单文件、绿色、无需管理员权限 |

---

## 3. 进程与模块

```text
┌──────────────────────────────────────────────────────────────────┐
│ Renderer (React, sandboxed)                                       │
│  App ─ Sidebar ─ LibraryView ─ DetailView ─ TagsView ─ TrashView  │
│                    │ TagBoard / TagChip / TagPicker               │
│                    │ PreviewPane / PdfViewer / DocQaModal         │
│                    │ BatchTagModal / TagMergeModal / LoadingOverlay│
│                    │ RootsView / SocialView / DetailView / SettingsView │
│                    └──── window.kura (preload 白名单) ─────┐      │
└─────────────────────────────────────────────────────────────┼──────┘
                                                              │ IPC
┌─────────────────────────────────────────────────────────────▼──────┐
│ Main process (Node.js)                                             │
│  main.cjs       窗口、生命周期、kura:// 文件协议                    │
│  ipc.cjs        IPC 路由与参数校验                                  │
│  config.cjs     配置/数据目录/全局 AI 配置                          │
│  autoIndex.cjs  首次启动总资料库初始化                              │
│  db.cjs         SQLite schema、查询、标签、摘要、异常、软删除        │
│  indexer.cjs    多来源扫描、chokidar、正文队列、自动打标             │
│  textExtract.cjs PDF/DOCX/XLSX/PPTX/代码正文抽取                    │
│  tagging.cjs    可解释的本地规则标签 + 颜色                         │
│  ai.cjs         DSH / DeepSeek Chat Completions 客户端               │
│  preview.cjs    DOCX/XLSX/PPTX/CSV/图片/文本预览                    │
│  social.cjs     QQ/微信本地客户端文件元信息扫描、排除、下载          │
│  xlsxReader.cjs 纯 JS XLSX 读取                                    │
│  actions.cjs    打开/定位/打包/系统回收站/永久删除                   │
│  demo.cjs       原创示例资料库                                      │
└────────────────────────────────────────────────────────────────────┘
```

### 3.1 渲染进程边界

* `nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`。
* 只通过 `preload.cjs` 暴露最小 API；没有任意路径读取、没有 `child_process`。
* 自定义 `kura://file/<id>` 协议只接受数据库里的 **文件 id**，不接受任意磁盘路径；支持 Range 请求。
* 外部链接由主进程校验 `http(s)` 后用系统浏览器打开。
* CSP 禁止远程脚本；AI 请求在主进程发出，渲染进程不接触 API Key。

### 3.2 数据目录

```text
FilePocketData/                        ← 便携版/安装版：EXE 同级；不可写时弹窗提示，不静默回退
├─ config.json                   ← 用户配置
├─ FilePocket.db                   ← SQLite 索引/标签/回收站状态
└─ demo-library/                 ← 仅在用户点击“示例资料库”时生成
```

开发模式下数据写入仓库的 `dev-data/`，不污染真实用户数据；也可用环境变量 `KURADOCS_DATA_DIR` 指定。

---

## 4. 数据模型

```text
files
  id PK, path UNIQUE, name, ext, category, category_override
  size, mtime, added_at, opened_at
  content_text, summary, content_indexed_at
  favorite, missing, trash_state(active|trashed|system), deleted_at, ai_tagged_at
  ai_summary, ai_summary_at, anomaly_kind, anomaly_reason

tags
  id PK, name UNIQUE COLLATE NOCASE, color, category,
  description, source(user|heuristic|ai|curated), created_at

file_tags
  file_id FK, tag_id FK, source(manual|heuristic|ai|curated|kept), created_at
  PRIMARY KEY(file_id, tag_id)

activity
  id, type, file_id, detail, created_at

social_exclusions
  key PRIMARY KEY, created_at   -- QQ/微信线上文件“排除”记录，不触碰原文件
```

* `path` 是外部事实；`id` 是稳定内部标识，标签/收藏都绑定 id。
* 文件消失时只把 `missing=1`，不删记录；重新出现自动恢复。
* `content_text` 截断存储（默认最多 120k 字符），用于搜索与 AI 摘要，不保存原始二进制。
* `category_override` 支持人工修正“类型标记”，但不改变实际扩展名。

数据库落盘：sql.js 导出为字节流，临时文件写入并 fsync 后原子替换；写盘失败不会直接覆盖原数据库，会弹窗提示并让用户修改操作返回失败。用户修改标签/分类等操作在返回成功前强制落盘。

---

## 5. 索引与监控流程

### 5.1 首次启动自动总资料库（严格范围）

```text
首次启动
  │
  ├─ autoIndex.cjs 只检测 用户目录\下载 / 图片 / 音乐 / 视频
  ├─ 写入 libraryRoots + autoIndex.autoRoots + shallowRoots
  ├─ 右下角显示非模态进度（用户可继续浏览）
  └─ 只扫描四个目录的“根层文件” → 写入索引 → syncSeen()
     （不递归子文件夹，不包含桌面/文档/整个用户目录/整个 C 盘）

后续手动添加文件夹
  └─ library.addRoot(path)
      ├─ 追加到 libraryRoots（绝不覆盖已有来源）
      ├─ 后台扫描，界面仍可操作，实时展示计数/当前路径
      └─ 同一总资料库中立即出现新文件；可切成该文件夹独立视图

删除一条文件夹记录
  └─ library.removeRoot(path)
      ├─ 从 libraryRoots / autoRoots / shallowRoots 移除
      ├─ 只把该目录下、且不被其他保留来源覆盖的文件标记 missing
      └─ 原始文件不动；重新添加可恢复索引
```

排除规则（自动扫描与手动添加都会应用）：

- Windows、Program Files、Program Files (x86)、ProgramData、AppData、System Volume Information、$Recycle.Bin、WindowsApps；
- `node_modules`、`.git`、`.svn`、`dist`、`build`、`.cache` 等工程/缓存目录；
- `.ssh`、`.gnupg`、`.aws`、`.docker`、`.npm`、`.cargo`、`.gradle` 等隐藏配置和软件缓存；
- `skipHidden=true` 时跳过所有以 `.` 开头的文件/目录；不会把私钥、`.env` 等带入索引。

旧版本兼容：`autoIndex.rulesVersion < 2` 时，会自动移除旧版“整个用户目录 / C:\Users / 桌面 / 盘符根”自动根，
再迁移为四个浅层用户目录；旧索引立即标记 missing，桌面和文档不会再出现在自动扫描结果中。

```text
扫描
  │
  ├─ 自动来源：仅根层文件（shallow）
  ├─ 手动来源：递归
  ├─ 每批让出事件循环，进度事件 180ms 节流
  ├─ 元数据扫描完成后再启动正文队列（默认并发 2）
  └─ 正文完成事件 450ms 合并后再通知渲染进程
        │
        ▼
syncSeen()：本轮没见到的活动文件 → missing=1（保留标签）
```

### 5.2 安全边界

* 所有会触碰磁盘的动作（打开、系统回收站、永久删除、打包）都在主进程校验路径必须位于 `libraryRoots` 任一来源内。
* 系统回收站使用 Electron `shell.trashItem`，只有用户点击按钮才会调用。
* 永久删除要求 `trash_state != active` 且 UI 二次勾选确认。
* 默认删除只更新 `files.trash_state='trashed'`。

### 5.3 多来源监控

`libraryRoots` 中所有目录都会被 chokidar 监听；新增/修改/移除文件自动更新索引。所有来源合并为同一个列表、同一套标签、同一个回收站。

### 5.4 总资料库管理页

侧边栏点击「总资料库」进入独立 `RootsView`：

* 顶部文件夹卡片展示所有来源（自动/手动），支持添加、选中和删除记录；
* 选中文件夹后，在该页内嵌复用全部文档页的搜索、标签、类型、排序与文件卡片；
* 删除只把该来源的索引标记 missing，并保留其他来源；原文件不动；
* 详情页返回时回到总资料库页，保持当前选中文件夹。


---

## 6. 标签体系（核心模块）

### 6.1 标签来源

| 来源 | 生成者 | 说明 |
| --- | --- | --- |
| `heuristic` | `tagging.cjs` | 可解释规则：文件名强命中或正文至少 2 次命中 + 后缀语义；导入后立即生成，最多 4 个 |
| `ai` | 用户配置的 DSH / DeepSeek API | 读取截断正文，最多返回 1 个最匹配标签 + 1–2 句摘要；无匹配时允许零标签 |
| `user` | 用户 | 在标签库/文件标签编辑器中创建、改名、换色、删除 |
| `curated` | 示例资料库 | 仅用于首次体验，不影响真实文件 |

标签颜色为每个标签的独立属性；分类（主题/学科/技术/项目/状态/来源/自定义）只用于分组，不覆盖颜色。

### 6.2 规则标签怎么做到“足够丰富”

* 规则库覆盖合同、票据、实验报告、论文、数学、英语、人工智能、算法、前端、后端、会议、项目、财务、数据、设计、教程、笔记、法律、简历、安全、产品、汇报、阅读等主题。
* 只有文件名命中，或正文同一规则至少重复命中 2 次，才生成规则标签；目录名不再作为证据，避免“简历/合同”等文件夹污染所有文件。每个文件最多 4 个规则标签。
* AI 标签独立判定：最多一个最匹配标签，空数组表示内容不匹配，禁止为了凑数硬打标签。
* 代码文件按扩展名追加语言标签（Python、TypeScript、React…）。
* 每个分类最多先取 3 个最高分标签，再补足总数到 9 个；没有命中时回退到“待整理”。
* 规则标签可被 AI 标签补充，也可被用户删除；AI 重跑只替换来源为 `ai` 的关联，手动/规则标签保留。

### 6.3 标签墙交互

```text
┌ 内容标签  72 ──────────────────────── [任一|全部] [展开全部] ┐
│ 内容主题  │ ● 2024  ● 笔记  ● 报表  ● 备考 …   → 横向滚动     │
│ 学科领域  │ ● 动态规划  ● 极限  ● 卷积神经网络 …              │
│ 技术栈    │ ● 前端  ● 代码  ● React …                         │
│ 项目/状态 │ ● 里程碑  ● 重要                                  │
└─────────────────────────────────────────────────────────────────┘
```

* 默认每个分类一条横向轨道，超出时出现左右滚动按钮（hover 显示，支持触控板横向滚动）。
* “展开全部”把每个分类切成 `flex-wrap` 的流式标签块，并限制面板最大高度、内部纵向滚动。
* 选中标签排序到最前，保证点击后仍可见；选中的筛选条件在面板上方以可移除 chip 展示。
* “任一/全部”切换 SQL 中 `EXISTS ... IN` 与“每个标签各一个 EXISTS”的语义。
* 标签点击 = 筛选；编辑必须走显式“编辑标签”按钮，避免误操作。
* 详情页顺序：AI 标签模块置顶，AI 内容提炼紧随其后，然后才是内容标签墙与预览；点标签回到资料库并自动带上该标签条件。
* 所有标签只写入数据库；删除标签只删关联，不碰原文件。

### 6.4 Tag 组件 API

```tsx
<TagBoard
  tags={tags}                 // 全部标签（带 usage 计数）
  selectedIds={selectedIds}   // 当前筛选/文件标签
  onToggle={toggleTag}        // 点击回调
  expanded={expanded}         // 横向轨道 ↔ 流式换行
  variant="filters" | "detail"
  size="sm" | "md"
/>
```

`TagChip` 是唯一的视觉原子，使用 CSS 变量 `--tag-color` 控制背景、边框、文字与选中态；没有为每个颜色写死 class。

---

## 7. 搜索

当前实现（0.1）：

```sql
WHERE trash_state='active' AND missing=0
  AND (
    lower(name) LIKE ? ESCAPE '\'
    OR lower(content_text) LIKE ? ESCAPE '\'
    OR EXISTS (标签名 LIKE ?)
  )
```

* 用户输入按空白切分，最多 6 个词，全部满足（AND）。
* 标签筛选与文本搜索可以叠加；标签内部支持任一/全部。
* 中文直接子串匹配，不依赖分词；英文大小写不敏感。
* 索引在扫描时异步更新，搜索无需等待 AI。

后续迁移到 SQLite FTS5 时，只需要替换 `db.listFiles()` 中构造文本条件的片段，渲染层无需改动。

---

## 8. 预览

| 格式 | 方式 | 限制 |
| --- | --- | --- |
| PDF | pdf.js 渲染到 Canvas | 单页渲染 + 翻页/缩放；主进程负责抽取文字 |
| DOCX | mammoth → HTML → DOMPurify | 保留段落、表格、图片；复杂域代码可能降级 |
| XLSX/CSV | 自研 OOXML/CSV → 表格 | 最多 8 个 sheet、300 行、48 列 |
| PPTX | JSZip 提取文字/图片 | 非像素级还原，明确提示“本地解析预览” |
| 图片 | `kura://` 协议 | 支持 PNG/JPG/GIF/WebP/SVG/AVIF |
| 代码/文本 | Prism + 纯文本 | 200k 字符上限；不执行任何代码 |
| Markdown | react-markdown + GFM | 不渲染原始 HTML |
| 旧版 Office / 压缩包 / EXE | 降级提示 + 系统程序打开 | 不做转换 |

预览上限默认 80MB，可在设置中调整。预览过程只读；不会为了打开而转换或修改文件。

---

## 9. AI 能力（标签 / 摘要 / 问答 / OCR / 规整）

默认 DeepSeek；所有能力复用 `ai.cjs` 中的同一个 `chat()` 调用链路：

```text
ai.cjs：POST {baseUrl}/chat/completions
  ├─ generateTags：只生成 1 个最匹配标签（单文件允许新建）
  ├─ summarizeDocument：只生成 1–2 句摘要
  ├─ generateImageInsight：图片 OCR + 摘要 + 可选标签
  ├─ pickExistingTag：批量打标时只从已有标签库选择
  ├─ askDocument：当前文档正文 + 历史对话 + 问题（严格原文）
  └─ suggestTagMerges：标签名/分类列表 → 合并建议
        │
        ▼
标签写入 tags/file_tags；摘要写入 files.ai_summary
```

* 详情页顺序：顶部独立 AI 标签模块 → 下方 AI 内容提炼模块 → 内容标签墙 → 预览/元数据。
* 单文件 AI 标签可以生成一个新标签；批量 AI 标签只匹配已有标签，绝不 `ensureTag` 新标签。
* 摘要固定 1–2 句，只概括主旨/结论；结果直接在 AI 内容提炼模块下方渲染，不依赖长内容速览。
* 文档问答：严格只依据当前文档原文，只输出最终结论与依据；后端提示词禁止思考/推理/分析步骤，`cleanAnswer` 再清洗 `reasoning_content` 和常见思考前缀；有记录给出肯定/否定结论，完全无记录时只回复“文档内没有相关记录”；保留重点/公式/待办。空响应最多三次尝试：全量截断 → 关键词相关段落 → 更短相关段落，逐次降低温度。
* 扫描件 OCR：图片类文件无正文时优先调用 AI 视觉识别；成功则写入正文、摘要和标签；失败或被模型拒绝时保持原有“待整理”，不做强制修改。
* 标签判定：AI 最多输出一个最显著标签；不确定/只提及一次/仅路径巧合时返回空数组。规则标签也收紧为“文件名命中或正文至少 2 次”。
* 批量手动标签：`tags:apply` 只操作已有 tag id，支持批量赋予/移除；不会创建标签。
* 异常拦截：空文档/乱码文档在调用 API 前被识别，跳过标签、摘要与问答，卡片和详情页显示标记。
* 单次只处理一篇文档；批量打标串行执行，失败返回失败项，`ai:progress` 显示进度。
* 重跑 AI 只删除 `source='ai'` 的关联，规则/手动标签保留；文件级标签来源来自 `file_tags.source`。
* 默认 Base URL `https://api.deepseek.com/v1`、模型 `deepseek-flash`；也允许任意 OpenAI 兼容端点，地址/Key/模型都可在设置中修改。
* 添加/切换/删除资料库来源只改 `libraryRoots`，不会清空全局 AI 配置。
* 翻译、润色、精简模块已移除，不再调用 AI 改写接口。
* API Key 明文保存在 `config.json`，README 和设置页均提示“不要提交到 Git”。

### 9.1 线上文件（QQ / 微信）

`electron/social.cjs` 只做本机客户端已落盘文件的元信息扫描，不调用任何第三方接口：

```text
Documents/WeChat Files, xwechat_files  ─┐
Documents/Tencent Files                ─┼─> 账号目录 -> FileStorage/File, msg/file, FileRecv, nt_data/File
                                         │
tasklist 检测 WeChat/QQ 进程 ────────────┘
        │
        ▼
SocialView：平台 → 账号 → 平铺文件列表（独立搜索）
        ├─ 排除：social_exclusions 表持久化，不删原文件
        └─ 下载：原生目录选择 -> copyFile 到目标目录，原文件不动
```

* 只扫描当前 Windows 用户目录下的常见客户端数据目录；进程不在运行/未登录时返回空账号与提示。
* 线上文件二级页取消群聊/好友分组，按平台、账号平铺展示；微信/QQ 各自独立文件名搜索；页面固定标注测试阶段。
* 微信优先从 `FileStorage/MsgAttach`、`msg/attach` 的会话目录识别来源；旧版按月目录 `FileStorage/File` 若无法从客户端获得会话，会显示未识别，不会猜造会话名。
* QQ 扫描 `FileRecv`、`FileRecv/Group`、`nt_qq/nt_data/File`，并兼容 QQ NT 根层目录；读取失败时保留微信可用文件并给出简短警告，不让整个板块崩溃。
* 每个平台维护独立文件名搜索状态，实时过滤当前平台已抓取列表；清空恢复，不影响全局搜索。
* 设置项 `ui.hideHelpText` 持久化；渲染进程把 `data-hints="off"` 写到根节点，CSS 统一隐藏辅助小字，不隐藏核心数据、测试阶段提示或操作按钮。
* 客户端加密数据库、撤回文件、未开放会话不读取；发送人/会话名拿不到时显示“未知”，时间用本地文件时间近似。
* 每个账号上限 700 条、全局 2200 条；单条路径异常直接跳过，不阻塞整页。
* 文件 ID 为平台+账号+路径的稳定哈希；下载只接受当前扫描缓存中的 ID，渲染进程不能传入任意路径。
* 页面分页渲染（每页 120 条），离开页面调用 `social:clear` 释放主进程缓存。
* 微信、QQ 各自维护独立搜索状态，仅按文件名过滤当前平台已抓取列表；搜索不触碰全局搜索和其他页面。

### 9.2 内存与资源

* `files` 列表 SQL 只返回 `substr(content_text,1,280)` 预览和 `length(content_text)` 真实长度，不再把每条长正文整体传给渲染进程；详情页仍按需读取完整正文。
* 文件列表上限 600；线上文件列表分页；超过 80 项关闭逐项入场动画，减少同时运行的 CSS 动画。
* `LibraryView` 请求带取消标记，`Preview` 切换文件时清空旧 payload；PDF 渲染任务在清理时取消；`SocialView` 卸载时清空扫描缓存。
* 没有跨请求的 AI 响应缓存；批量 AI 串行执行，前端只保存当前进度和结果，不保留历史回答数组。

---

### 9.3 窗口、托盘与图标

* 主窗口关闭行为由 `ui.closeBehavior` 控制：每次询问 / 最小化托盘 / 直接退出；首次默认询问并保存选择。
* 托盘菜单提供“打开主界面”和“退出 FilePocket”；真正退出前设置 `isQuitting=true`，允许窗口关闭并执行数据库落盘。
* 托盘/窗口图标使用 `electron/assets/icon.ico`；安装包图标使用 `build/icon.ico`，包含 16/32/48/64/128/256 多尺寸。
* 单实例再次启动会唤起隐藏的主窗口。

---

## 10. 删除状态机
```text
                  默认删除（软删除）
  active ─────────────────────────────► trashed
    ▲                                     │
    │            恢复索引                  │
    └─────────────────────────────────────┤
                                          │ 用户点击“移入系统回收站”
                                          ▼
                                        system
                                          │
                                          ├─ 仅移除索引 ──► 记录消失（文件仍在系统回收站）
                                          └─ 永久删除文件 ─► 文件删除 + 记录消失

  trashed ── 到期提示（不自动执行）──┬─ 仅移除索引 ─► 记录消失，文件保留
                                    ├─ 永久删除 ───► 文件删除 + 记录消失
                                    └─ 暂不处理 ───► 继续保留
```

* 默认删除 = `trashed`，原文件保留。
* `system` 表示文件已由 Windows 回收站接管；应用内只能清索引，无法直接恢复。
* 保留天数仅用于计算“到期提示”；计时器不会删除任何东西。
* 永久删除会先验证路径在资料库内，再 `fs.rmSync`；UI 必须勾选确认项。

---

## 11. 配置

完整字段见 [`config.example.json`](../config.example.json)。关键点：

* `libraryRoots`：总资料库的全部来源；首次启动自动写入「下载 / 图片 / 音乐 / 视频」，手动添加会追加。
* `autoIndex.rulesVersion`：扫描规则版本；旧版宽根（用户目录/桌面/盘符根）自动迁移。
* `autoIndex.autoRoots` / `autoIndex.shallowRoots`：自动来源与仅扫描根层的目录。
* `skipHidden`：默认跳过隐藏文件/目录，避免 `.ssh`、`.env` 等敏感内容进入索引。
* `trashRetentionDays`：软删除提示周期，不是自动删除周期。
* `ai.*`：默认 DeepSeek；`autoTagOnImport` 默认 `false`；API 配置全局持久化。
* `typography.globalScale` / `typography.sections`：全局与侧边栏/资料库/标签/详情/设置分板块字号。
* `preview.maxFileSizeMB`、`scan.maxContentFileSizeMB`：保护内存与启动速度；文件超过预览上限才展示内容速览。
* `ignoredDirs`：扫描时跳过的目录名（不含路径分隔符）。

---

## 12. 扩展路线

1. **自定义 AI 端点**：默认 DSH / DeepSeek，也可以把 `ai.baseUrl` 改为任意 OpenAI 兼容服务。
2. **FTS5 + trigram**：在 `db.listFiles()` 替换文本条件；保留现有标签组合逻辑。
3. **OCR 扩展**：当前已支持图片类扫描件的 AI OCR；扫描版 PDF 需要在 `preview.cjs` 中将页面转成图片后再送入视觉模型。
4. **语义搜索**：新增 embedding 表与向量索引；标签仍是可解释的一层，不互相替代。
5. **文件类型插件**：`preview.cjs` 的 `kind` 协议允许新增 `kind: 'custom'` 渲染器。

---

## 13. 构建与验证

```text
scripts/setup-windows.ps1   自动 Node/pnpm/依赖/类型检查/portable 打包
pnpm typecheck              TypeScript 无输出即通过
pnpm build:renderer         Vite 产物
pnpm build:win              dist + electron-builder portable
```

* 当前不引入原生模块，因此**不需要** Visual Studio Build Tools / node-gyp / Docker。
* 便携目标产物：`release/FilePocket-0.8.1-portable.exe`。
* CI 参考 `.github/workflows/build.yml`；构建机器需要 Windows x64。
* 视觉验证用 `KURA_SCREENSHOT_PATH` 环境变量（见 README“开发调试”）。

---

## 14. 界面动效

* 统一使用 `cubic-bezier(0.34, 1.56, 0.64, 1)` 弹性曲线（CSS 变量 `--ease-spring`）。
* 启动：splash 轻量入场；扫描使用非模态右下角进度面板；索引完成后卡片错峰进入。
* 列表：卡片/列表项从下方轻浮并淡入，延迟按索引递增；超过 80 项自动关闭入场动画，避免长列表卡顿。
* 标签：标签墙展开时按 `--chip-index` 逐个缩放回弹；点击有压缩/回弹与高亮。
* 筛选/视图切换：结果容器以筛选签名重新挂载，触发卡片错峰入场；排序/类型/标签/列表视图都有连续过渡。
* 悬浮/点击：卡片抬升与阴影、按钮按下缩放、标签点击回弹、底部批量栏弹簧入场。
* 详情页 AI 标签/摘要模块按顺序滑入；摘要生成后用 `summary-pop` 回弹显示。
* `prefers-reduced-motion: reduce` 或设置中关闭弹性动画时，停止关键帧与过渡。

---

## 15. 已知限制与取舍

* 首启自动索引只覆盖用户主目录下的下载/图片/音乐/视频根层，不扫描桌面/文档/整个 C 盘；其他磁盘需要手动添加来源。
* 自动目录不递归子文件夹；手动添加的文件夹才递归。
* sql.js 在内存中操作数据库，超大资料库（>10 万文件）建议迁移到 better-sqlite3；当前列表上限 600，避免一次渲染过多卡片。
* PPTX 只做文字/图片级预览，复杂动画、SmartArt、图表不做像素级渲染。
* 旧版 `.doc/.xls/.ppt` 不解析，提示用系统程序打开。
* 中文搜索是 LIKE 子串，不提供相关性排序；FTS5 是明确的下一阶段工作。
* 软删除不会移动文件，因此原文件被外部删除后，回收站恢复只能恢复索引，不能恢复文件。
* 无代码签名：Windows SmartScreen 可能提示未知发布者。正式发行应签名。
