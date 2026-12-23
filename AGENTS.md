# AGENTS.md

## 开工前

- 先读本文件和 `HANDOFF.md`（现在到哪、已知问题）；要看边界和拍过板的决定读 `ROADMAP.md`；动视觉前完整读 `DESIGN.md`。
- **Agent 只审查网页内容的完整性和规范性，不审查、不建议、不代拟具体内容。**
- **方案获批不等于开工许可。** 站主认可方案、或工具返回「计划已批准」，都只代表方向通过；写实现代码要等站主明确说开工。「进入 Plan 阶段」只做调研、提问和文档。
- 保留无关改动与站主手写内容。commit 与 push 由站主进行；站主当轮让 Agent 提交时，照历史命名（如 `website v1.1.2`：一行英文，不写正文、不署名），提交前先问命名。
- push、PR、部署、回滚、DNS、新增外部或付费服务，都要站主明确授权。
- 拍过板的决定（`ROADMAP.md`）不重复问，已完成的阶段不重新审计。
- 文档用中文，只写结论；仓库是 private repo，不对外公开。

## 内容由 Pomelo 编辑

- 内容在站主的本地应用 Pomelo（「呦呦漫游」，`~/Documents/Forge/pomelo`）里编辑和发布：它直接读写 `src/content/`、`src/data/`（词表、外部链接、当下状态、About 图片、资源登记）和 `public/`，发布时先跑 `npm run qa`，再把全部改动提交并推到 `main`。
- **改内容格式前先问站主**：`content.config.ts` 的字段、`src/data/` 里 JSON 的结构、资源登记的格式、内容与上传文件的位置和命名，改了 Pomelo 要跟着改。
- QA 不能写死某一篇作品的名字或日期：站主随时会增删内容，写死了发布就会被拦。没填全的内容（月份、职业摘要、简历）只提醒，不拦。

## 开发与验证

- Node.js 22（≥ 22.23.4，Astro 的要求）+ npm 10，先 `nvm use`。本地站点 `http://127.0.0.1:4328/`。Astro 发现是 Agent 在跑 `astro dev` 会放到后台：用 `npx astro dev status|logs|stop` 管理，用完停掉。
- 依赖写 `^x.y.z`，不用 `latest`；lockfile 只用 Node 22 + npm 10 更新（别的版本生成的，Vercel 上 `npm ci` 会失败）。依赖改动后跑完整 QA。
- 日常修复只跑和改动直接相关的最小验证。完整 `npm run qa` 与双语、明暗、键盘、减弱动效、375 / 768 / 1280px 的浏览器检查，只用于阶段收尾、发布前或站主要求；耗时的先说明理由。
- **视觉验收跑生产构建**（`npm run build` 后 `npm run preview`，或 `.claude/launch.json` 的 `prod-preview`），dev 不算数：dev 不压缩 CSS、不加水印，压缩器改写简写惹出的问题只在构建产物里出现。
- **移动端布局不能拿 Chromium 代验。** iPhone 上的浏览器全是 WebKit，多栏溢出这类地方和 Blink 不一样。要判定真机怎么排，临时用 `swiftc` 写个 WKWebView 探针（加载 URL → 跑 JS → `window.webkit.messageHandlers` 回传 JSON），放 scratchpad，不进仓库。`evaluateJavaScript` 不认 Promise，异步结果走 message handler；桌面 WebKit 没有 `Touch`，触摸手势在 Blink 侧验。Android 用 Blink 验即可。
- 预览面板隐藏时浏览器停掉 `requestAnimationFrame` 和 scroll 事件，动画与手势没法目视，只能做程序化验证。交付时用一两句说清哪些效果没亲眼看过，不给站主列验收清单。
- 内容不刷新：先查 `InvalidContentEntryDataError`，确认是缓存再 `npx astro dev --force`。只改了图片登记、没改正文时，dev 也会显示旧图，同样加 `--force`。Vite 报 `504 Outdated Optimize Dep`：停掉 dev，删 `node_modules/.vite`，重启。

## 内容与数据护栏

- 内容文件叫 `<slug>.zh.md` / `<slug>.en.md`，单例叫 `zh.md` / `en.md`，小写连字符。
- 单例读取走 `requireEntry()`：生产缺内容就中止构建，开发时给可恢复的提示（内容同步的瞬间集合会是空的）。动态路由缺条目时重定向。
- schema 必须容忍空值与半填项，一条坏数据不能冻住整个集合；画廊解析同样容忍半填的行。
- 占位、测试或私人内容未经站主批准不得进入生产；批准过的例外看 `ROADMAP.md`。
- Wander 分类用 `src/data/wander-taxonomy.json` 的稳定 ID，只改显示名；删掉的项要能安全归一化。
- 同名 `.zh` / `.en` 是同一篇作品，没有英文全文时用 stub。年月只存 `YYYY-MM`，不保存、不派生具体日期。
- Wander 筛选：Topic 单选、Category 多选计数、两者 AND。没筛选时先显示最新 50 张，展开或筛选覆盖全部。
- 主站内容用到的图片和文档都在资源库 `public/assets/images`、`public/assets/documents`，每个文件在 `src/data/assets/` 登记一次，内容只引用、不另存副本。网站自己的图标、分享图和状态插图不算内容，不进资源库；隐藏页的素材在 `public/love-shuyu/`，也不进。Logo 源文件在 `design/brand/`，不发布。
- **`public/` 里的东西一律会被发布**，Git 忽略不算数：原始素材放 `design/incoming/`（不进 Git）。
- 图片 ≤ 1.5 MB，其他公开文件 ≤ 5 MB。删资源先预览引用（`npm run assets:delete-preview`），由站主确认，绝不自动删。
- Career 的摘要与模块可增删排序，支持简版 / 详版；两种语言各选各的简历。
- 站内的 `:图标名:` 写法只在正文和指定字段里渲染；元数据、卡片摘要、搜索、RSS 是纯文本出口，新增出口记得 `stripContentIcons`。
- `src/vendor/vermilion/` 是 visual-atelier 按 tag 同步来的已发版本，站内不手改；要改回 visual-atelier 改、发版，每次同步都要站主授权。链接下划线和 Logo A 悬停是网站自己的样式，那边的同名零件与它逐像素一致，不用同步进来。

## 文档职责

同一件事只写一处；读代码就能知道的不写。

- `AGENTS.md`：开发、安全与防返工规则（`CLAUDE.md` 是指向它的软链接）。
- `HANDOFF.md`：现在到哪、已知问题、下一步。做完的删掉，每轮收尾更新。
- `ROADMAP.md`：长期边界、v2 队列、拍过板的决定。
- `DESIGN.md`：视觉基线，和「为什么不能那样做」。
- `CHANGELOG.md`：每个版本一两句。
- `README.md`：目录、内容在哪里改、命令。
- `DEPLOY.md`：发布与回滚手册，站主自用，不进 Git。
