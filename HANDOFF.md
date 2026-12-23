# HANDOFF.md

每轮收尾更新：只写接手的人要知道、代码里看不出的现状；做完的删掉。

## 现在（2026-12-23）

- 线上是 v1.1.2。**v1.2.0**（代码、结构与文档整理，加一批缺陷修复）已提交在本地 `main`，等站主推送。
- 本机 Node 22 要 ≥ 22.23.4（Astro 7.5 的要求），已用 nvm 装了 22.24.0。

## 没做完的

- **隐藏页归零时间**：`src/data/love-shuyu-copy.ts` 的 `endBeijing` 是大致时刻，站主定下来后改这一行。不挡任何事，Agent 不主动提醒。
- **隐藏页真机复核**（iPhone 17、小米 13）：动画、手势、音效听感只能由站主在真机上确认。

## 已知问题

- `npm audit` 剩 5 条（svgo → css-select → css-what / domutils），是 Astro 自带的依赖，等上游更新。`npm audit fix --force` 会把 Astro 降到 5，不要跑。
