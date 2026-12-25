# Closed-Loop Development

一套给多个 AI agent 会话协作开发用的流程：谁做哪一步、每次换手交什么、哪些规则由机器检查、谁定时来看。
A development loop for projects built by several AI agent sessions: roles, handoffs, machine-checked rules and a patrol.

它不是一个框架，也不依赖任何 agent 产品。它由三样东西组成：

1. **一份领域模型**（[`docs/model.md`](docs/model.md)）：流程里有什么、彼此什么关系、什么必须永远成立、谁能改什么。
2. **几份数据文件的格式和读它们的脚本**：阶段账本、旅程覆盖表、评审路由、合并门、巡检。脚本是无依赖的 Node ESM，放进任何仓库都能跑。
3. **一份接入指南**（[`docs/adopt.md`](docs/adopt.md)）：一个新项目从零接上要做的事，按先后排好。

## 它解决的问题

agent 写得很快，所以流程失败的方式不是做错，而是漏掉：答应过的事没人做，验收对照了错的东西，提醒每天重复却没人换办法，判定器从没见过反例。
检查只能读已经存在的东西，漏掉的东西没有一行可读，所以什么都不会红。这套流程的做法是让每个承诺先成为一行有负责人的数据，缺一格就让检查失败。

原则只有一条：**必须每次都发生的事交给脚本和 CI，手册和记忆只写机器查不了的判断。**

## 现在有什么（v0.1 准备中）

| 部分 | 状态 |
|---|---|
| 领域模型 `docs/model.md` | 有。每条不变量标了它有没有在真实项目里拦住过真实的问题 |
| 接入指南 `docs/adopt.md` | 有。**没有在第二个项目上走过一遍** |
| 阶段账本与守卫 `scripts/guards/stage-ledger.mjs` | 有，带测试。从源项目抽取，在那里拦住过真实的漏项 |
| 旅程表与守卫 `scripts/guards/journeys.mjs` | 有，带测试。从源项目抽取，在那里拦住过真实的漏项 |
| 认领 `scripts/claims.mjs` | 有，带测试。从源项目抽取 |
| 评审路由 `scripts/review-route.mjs` 与 `docs/state/review-map.json` 的样例 | 有，带测试。从源项目抽取 |
| 抽取工具 `tools/extract.mjs`、每周漂移检查 | 有，带测试。2026-12-25 第一次照漂移报告重新抽取，报告里有一处改写对不上，照它改了清单 |
| PR 模板 `.github/PULL_REQUEST_TEMPLATE.md` | 有。照源项目的模板写的通用版 |
| 合并门、席位裁定进 CI、巡检的通用部分、三个目标数 | 没有抽。它们在源项目里和项目专有的检查写在同一个文件，等第二个项目真的开始再拆开；这之前怎么用见 [`docs/adopt.md`](docs/adopt.md) 第 3 节 |

这个仓库用它自己带的守卫管自己：[`docs/state/stage.json`](docs/state/stage.json) 是它的阶段账本（还剩哪几批没抽），[`docs/state/journeys.json`](docs/state/journeys.json) 是它的旅程表，[`docs/state/review-map.json`](docs/state/review-map.json) 是它的评审路由。三份也是能过守卫的最小样例。

```
npm test          # 守卫和抽取工具的测试，不装任何依赖
npm run guards    # 抽取的副本没被手改、阶段账本、旅程表、评审路由
```

## 来源与同步

这套流程在一个真实项目（公开仓库 `btnalit/NextTime-AI`）里长出来，经过一次「为什么会漏项」的倒查和整改。现阶段那个项目是源头，这里单向从它抽取：

- 一条规则先在源项目里拦住过一次真实的问题，再进这里；没验证过的照样可以进，但必须标明。
- 抽取是一条命令，不是手工复制：`node tools/extract.mjs --source <源项目的检出>` 照 [`extract.json`](extract.json) 取文件、做其中写明的几处改写，并在 [`PROVENANCE.json`](PROVENANCE.json) 里记来源文件、提交和写出内容的哈希。改写对不上（源项目改了这里不同的那一处）就停下。
- 抽取来的文件不在这里手改，CI 的 `extract --check` 会红。要改就改源项目，或改 `extract.json` 里的改写并写明理由。
- 源文件变了，[每周的工作流](.github/workflows/source-drift.yml)开一个 issue，列出哪些文件变了、哪条改写对不上。
- 流程规则不在这里单独改。等有第二个项目用起来，再反过来由这里做源头。

诚实的说明：到目前为止这套流程只在一个项目上运行过。能不能原样搬到另一个大型项目，没有证据，只有按通用性做的设计。

## 许可

还没有选许可证，由仓库所有者决定。在那之前默认保留所有权利。
