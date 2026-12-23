# Elen Skye Website

Elen Skye 的双语个人网站，以「漫游」连接写作、项目、画作与个人经历。Astro 静态站，Pagefind 站内搜索，Vercel 托管；内容在站主的本地应用 Pomelo（「呦呦漫游」）里编辑和发布。中文在根路径，英文在 `/en`。

正式网站：<https://elenskye.com>（`www` 永久重定向到根域名）。

## 目录

| 路径 | 用途 |
| --- | --- |
| `src/content/` | About、Career、Now、Wander 双语内容 |
| `src/data/` | 站点文案、词表、外部链接、资源登记（`assets/`）、隐藏页的文案与数据 |
| `src/pages/`、`src/layouts/`、`src/components/` | 双语路由、公共布局与组件；`og/` 在构建时生成文章分享图 |
| `src/lib/` | 内容、资源、搜索、RSS 的构建期逻辑 |
| `src/scripts/` | 浏览器端脚本 |
| `src/styles/` | 字体、主题与全站样式 |
| `src/vendor/vermilion/` | 从 visual-atelier 同步来的图形与动效，不手改 |
| `public/assets/` | 资源库：内容用到的全部图片与文档 |
| `public/` 其余 | 网站图标、搜索脚本、隐藏页的文件 |
| `design/` | Logo 源文件（`brand/`）；原始素材（`incoming/`，不进 Git）。都不发布 |
| `scripts/` | QA、资源审计、删除预览、作品水印、隐藏页照片压缩 |

隐藏页 `/love-shuyu/`：页面 `src/pages/love-shuyu.astro`，各部分在 `src/components/love-shuyu/`、`src/styles/love-shuyu/`、`src/scripts/love-shuyu/`，素材在 `public/love-shuyu/`（第三方来源与许可证见其中的 `THIRD-PARTY.md`）。

## 内容在哪里改

| 要改的东西 | 去哪里 |
| --- | --- |
| Wander 作品、Now 与当下状态、About、Career 与简历、资源库、分类词表、外部链接 | Pomelo →「呦呦漫游」 |
| 站点文案、导航 | `src/data/site.ts` |
| 隐藏页的起止时间、生日、信与按钮文案 | `src/data/love-shuyu-copy.ts` |
| 隐藏页的 11 个时间线节点 | `src/data/love-shuyu-timeline.ts`（漏填会报错，不会带着空白上线） |
| 隐藏页的歌词 | `src/data/love-shuyu-lyrics.ts` |

隐藏页改完文字后，分页、折角和横线对齐会自动重算。

## 命令

先 `nvm use`（Node.js 22 + npm 10）。

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按 lockfile 安装依赖 |
| `npm run dev` | 本地开发，`http://127.0.0.1:4328/` |
| `npm run build` | 生产构建，含作品水印与搜索索引 |
| `npm run preview` | 看构建产物；视觉验收走这里 |
| `npm run check` | 类型检查（含 `.astro`） |
| `npm run qa` | 完整检查，发布前必跑；各项也能单独跑（`package.json`） |
| `npm run assets:delete-preview -- <资源名>` | 删资源前看它被哪里引用，只读 |
| `npm run watermark -- <图片…>` | 给图片加水印试看，输出在原图旁边；拿仓库外的副本试 |
| `node scripts/love-shuyu-photos.mjs` | 压缩隐藏页照片，不带参数会打印用法 |

## 发布

在 Pomelo 里点「发布」：先跑 `npm run qa`，过了再把全部改动提交并推到 `main`，Vercel 自动上线。手动发布与回滚见 `DEPLOY.md`。不在 Vercel 手工上传 `dist/`，也不直接改线上文件。
