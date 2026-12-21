# jsMind V2 文档

本目录只收录**对外发布的产品文档**。对内的开发材料（里程碑、路线图、内部需求、归档等）不在此索引。

公开文档站入口：[https://developers.jsmind.online/docs/](https://developers.jsmind.online/docs/)。站点提供中英文；入口地址会恢复上次选择的语言（若无记录则默认英文）。下面的指南、参考和设计说明都指向已发布的文档站页面。

`docs/requirements/` 是仓库里的对外规范源文件，尚未迁入文档站，因此仍用仓库内路径列出。`team/` 和仓库根目录的 `AGENTS.md` 不上文档站。

`skills/` 不在 `docs/` 下，但同样随站点一起发布：`skills/jsmind/SKILL.md` 在站点上的地址是 [skills/jsmind/SKILL.md](https://developers.jsmind.online/skills/jsmind/SKILL.md)，内容与仓库内文件一致，所以取技能不必 clone 仓库。整个 `skills/jsmind/` 目录（含 `INSTALL.md`、`references/`）都发布在同一个前缀下。

```
docs/
├── README.md                       # 本文件：对外文档索引
├── en/                             # 英文文档站源文件
│   ├── guide/                      # 指南（入门与日常用法，含 CLI）
│   ├── design/                     # 设计说明（为什么这样设计）
│   ├── reference/                  # API、功能说明与数据格式
│   └── community/                  # 社区、贡献与支持
├── zh/                             # 中文文档站源文件（与 en/ 成对）
├── requirements/                   # 对外规范（尚未迁入文档站）
│   ├── v2-data-format.md           # 磁盘格式（schema、校验规则、错误码）
│   └── v2-cli.md                   # CLI 命令结构、退出码契约
└── images/
    ├── design/                     # 设计说明的示意图：手写 SVG，文件本身就是源文件
    │   ├── layering.svg
    │   └── change-flow.svg
    └── layout/                     # 布局相关的示意图（ProcessOn 源文件）
        ├── README.md
        ├── box-model.png
        ├── box-model-node.png
        ├── box-model-compose.png
        ├── coordinates.png
        └── coordinates-node.png
```

## 指南

- [概述（英文）](https://developers.jsmind.online/docs/en/guide/) · [中文](https://developers.jsmind.online/docs/zh/guide/) — 产品定位、与 v1 的关系，以及当前能做的事
- [快速上手（英文）](https://developers.jsmind.online/docs/en/guide/getting-started) · [中文](https://developers.jsmind.online/docs/zh/guide/getting-started) — 安装 2.x 版本并用 CLI 创建第一张导图
- [Skill（英文）](https://developers.jsmind.online/docs/en/guide/skill) · [中文](https://developers.jsmind.online/docs/zh/guide/skill) — 仓库中的 jsMind skill，以及可复制给 agent 的 prompt
- [CLI（英文）](https://developers.jsmind.online/docs/en/guide/cli) · [中文](https://developers.jsmind.online/docs/zh/guide/cli) — 文档站上的命令说明（预览版）；仓库里的规范源文件见 [v2-cli.md](requirements/v2-cli.md)

## 参考

参考分两组，职责不同：`API` 组由已发布的类型声明 `dist/jsmind.d.ts` 自动生成，按**对象**分组——每页围绕调用方持有的对象（`jsMind` 主对象、`jm.commander`、导图模型、节点、边），把对象本身和它的方法用到的类型放在一起，页头标注 `Do not edit by hand`；`功能说明` 组是手写的任务指南，把 API、命令行和行为语义串起来讲一件事怎么用。所以序列化类型收在「jsMind 主对象」页、导出图片的类型收在「显示命令」页，不再单列类型页；「序列化」「导出图片」这两个名字留给功能说明组。同一个主题在两组里是「类型长什么样」和「怎么把事做成」两个维度，不是重复。

- [API 快速上手（英文）](https://developers.jsmind.online/docs/en/reference/api) · [中文](https://developers.jsmind.online/docs/zh/reference/api) — 公开 API 预览
- [节点内容（英文）](https://developers.jsmind.online/docs/en/reference/node-content) · [中文](https://developers.jsmind.online/docs/zh/reference/node-content) — 节点内容类型与创建
- [节点移动（英文）](https://developers.jsmind.online/docs/en/reference/node-move) · [中文](https://developers.jsmind.online/docs/zh/reference/node-move) — 节点移动 API
- [交互（英文）](https://developers.jsmind.online/docs/en/reference/interact) · [中文](https://developers.jsmind.online/docs/zh/reference/interact) — 可选模块 `jsmind/interact` 的鼠标与触摸手势
- [导出图片（英文）](https://developers.jsmind.online/docs/en/reference/image-export) · [中文](https://developers.jsmind.online/docs/zh/reference/image-export) — 导出图片（API + 命令行）
- [序列化（英文）](https://developers.jsmind.online/docs/en/reference/serialization) · [中文](https://developers.jsmind.online/docs/zh/reference/serialization) — 序列化接口、JSON / FreeMind、校验层

## 设计说明

这些文章解释「为什么这么设计」和「各层怎么配合」，不是入门教程。

- [架构总览（英文）](https://developers.jsmind.online/docs/en/design/) · [中文](https://developers.jsmind.online/docs/zh/design/) — 六层架构、数据流、双通道设计
- [布局系统（英文）](https://developers.jsmind.online/docs/en/design/layout-system) · [中文](https://developers.jsmind.online/docs/zh/design/layout-system) — 坐标系统、盒模型、布局流程、间距规则
- [主题系统（英文）](https://developers.jsmind.online/docs/en/design/theme-system) · [中文](https://developers.jsmind.online/docs/zh/design/theme-system) — 主题数据驱动、tone、覆盖链、阴影合并
- [混合边系统（英文）](https://developers.jsmind.online/docs/en/design/hybrid-edge-system) · [中文](https://developers.jsmind.online/docs/zh/design/hybrid-edge-system) — 树用直接字段，额外关系用边

## 社区

- [Community](https://developers.jsmind.online/docs/en/community/) · [社区](https://developers.jsmind.online/docs/zh/community/) — 交流、贡献、赞助与支持

## 数据格式

- [数据格式](requirements/v2-data-format.md) — v2 磁盘格式规范（schema、校验规则、错误码）；文档站上的对应页面仍在编写，规范见 `requirements/v2-data-format.md`

## 示意图

图分两组，出处和维护方式不同。

- 设计说明用的图在 [`images/design/`](images/design/)：`layering.svg` 是分层示意，`change-flow.svg` 是一次模型变更如何走到屏幕。
  这两张是手写 SVG，`images/design/` 下的文件本身就是源文件，改图直接改 SVG，不必回到别的工具再导出。
- 布局用的图在 [`images/layout/`](images/layout/)：ProcessOn 源文件导出的 PNG，改图回 [ProcessOn](https://www.processon.com/diagraming/6959b6e33304bb1f4157446d) 改，再导出同名 PNG 覆盖。
