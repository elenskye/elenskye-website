# HANDOFF.md

每轮收尾更新：只写接手的人要知道、代码里看不出的现状；做完的删掉。

## 现在（2026-12-26）

- 线上是 **v1.2.0**，和 `main` 一致；隐藏页已在真机上复核通过。没有未完成的事，下一步看 `ROADMAP.md` 的「v2 开发队列」。

## 已知问题

- `npm audit` 剩 5 条（svgo → css-select → css-what / domutils），是 Astro 自带的依赖，等上游更新。`npm audit fix --force` 会把 Astro 降到 5，不要跑。
