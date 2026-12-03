# 站点发布：生产钉 release，预览跟 master

> **状态：设计已定，尚未实现。** 落地拆成两张卡，见第 9 节。
> 实现完成后，本文第 1–4 节就是「现在的做法」，第 7 节保留否决记录。

## 0. 与其它文档的分工

| 文档 | 管什么 |
|---|---|
| [npm-release.md](npm-release.md) | 包怎么发到 npm，staged publish 与 `v2-preview` 标签 |
| [preview-setup.md](preview-setup.md) | PR 的单页预览（一张截图 + 一页 html），surge `--preview` revision 模型 |
| 本文 | 站点（产品页 / docs / tutorials / playground）怎么发到公网 |

站点发布和 npm 发布是两件事，但共享同一个事实：**tag**。npm 的 `v2-preview` 和站上的文档必须来自同一次发布，否则用户装到的版本和读到的说明各说各话——2.3.0 合并到 `release:publish` 之间那段时间，站上已经在教 `jsmind export image`，而 npm 上还是 2.2.0 的 `jsmind export`。

## 1. 结论

| | 生产站 | 预览站 |
|---|---|---|
| 地址 | `https://developers.jsmind.online` | `https://preview.developers.jsmind.online` |
| 托管 | GitHub Pages（Actions 部署） | surge |
| 触发 | `release: published`，另可手动 | `push: [master]` |
| 内容来自 | 该 Release 的 tag | master |
| 读者 | 所有人 | 只有我们自己（不设防，但不对外） |

两条不变式：

1. **生产站的 docs、tutorials、playground 的 bundle、`skills/` 目录，全部来自已发布的 tag。** 用户装到的版本和读到的文档是同一次发布。
2. **预览站只跟 master，与生产不同源，且不被任何生产页面链接。** 它存在的目的是体验未发布的行为，不是给用户看的第二个文档站。

```
tag v2.3.0 ──(release: published)──► npm stage + approve ──► 生产站
master ────(push)──────────────────────────────────────────► 预览站
```

## 2. 生产站

### 2.1 触发：Release 事件，不是 push master

`on: release: published` + `workflow_dispatch`。构建时 checkout 该 Release 的 tag（`refs/tags/<tag>`）。

为什么钉 tag 而不是跟 master：文档要描述用户手上那个版本。master 上随时有未发布的 `src/` 改动，跟着 master 就等于让文档替未来的版本说话。

一段可接受的例外：Release 发布到 npm 批准之间差几分钟（staging 要 2FA）。这个窗口只能接受——反过来「等 npm 批准再发站」需要轮询 npm，违反既定约束，而且比「站点短暂超前几分钟」糟糕得多。

### 2.2 手动发布不传参数

`workflow_dispatch` 本身就是「在某个 ref 上跑」：事件带着分支名或标签名，`actions/checkout` 默认落在它上面。所以不需要 `inputs.ref`：

```bash
gh workflow run static.yml --ref master     # 改完文档，合了就发
gh workflow run static.yml --ref v2.3.0     # 重发；或回滚到上一个版本
```

UI 上是 Actions → Deploy static content to Pages → Run workflow，下拉框里同时有分支和标签。

**不要加 `inputs.ref`。** 它和 dispatch 自己的 ref 下拉是同一个东西的两个入口，多一个就多一处会写错、会与下拉不一致的地方。

手动发布时在 run summary 打印一行，让按下去的人知道自己在发什么：

```
<sha> 距 v2.3.0 有 N 个提交，其中 M 个在 src/
```

### 2.3 删掉 `CNAME` 文件

自定义域名是仓库 Settings 里的一项（Pages 走 Actions 部署，`build_type=workflow`，这个文件本来就被忽略），不该在产物里再养一份可能过期的副本。

一次改完四处，缺一处就是红的或撒谎的：

| 位置 | 处理 |
|---|---|
| `scripts/assemble-site.ts` 的 `writeFileSync(...'CNAME'...)` | 删 |
| 同文件的 `SITE_HOST` 导出 | 删（无其它引用） |
| `__tests__/build/pages-site.test.ts` 里钉死 `developers.jsmind.online\n` 的那条断言 | 删 |
| 文件头、`assembleRootSite` 上方解释 CNAME 的三段注释 | 删 |

**删之前量一次**：先照原样发一版，确认 Settings → Pages 里域名还在、`curl -sI https://developers.jsmind.online/` 仍是 200。workflow 模式下理论上无关，但「产物里没有 CNAME 会不会把 Settings 那条清掉」这件事只有实测能回答；如果被清，把那行写回去，这条决定反转。

### 2.4 否决：push master 就发

会立刻回到「文档说的是 master 上的行为」。这正是本文要消灭的状态。

### 2.5 否决：按「tag 以来有没有 `src/` 改动」自动发

一度考虑：`git diff --name-only <last tag>..HEAD` 不含 `src/`、`example/`、`skills/`、`package.json` 就自动部署，让错别字修复不必等发版。

否决的理由是它需要一条没人会记得的启发式，而手动 `gh workflow run --ref master` 已经把这条路留着了。默认行为只保留一条：Release 才发。

## 3. 预览站

### 3.1 触发与并发

```yaml
on:
  push:
    branches: [master]
concurrency:
  group: site-preview
  cancel-in-progress: true     # 新推送打断旧部署：预览的意义就是跟住 master
```

- `cancel-in-progress: true` 与生产那颗（`pages` 组、`false`）相反，是故意的：生产要排完整，预览只留最新。
- 部署步骤 `continue-on-error: true`：预览挂掉不能影响任何 PR 或合并的状态。失败的症状是预览停在上一版，横幅上的 sha 会自己说出来。

### 3.2 发布命令

```bash
npx --yes surge _site preview.developers.jsmind.online
```

- **不加 `--preview`。** PR 预览那边要每版一个地址（`<ts>--domain.surge.sh`），所以从输出里抓 URL、剥色码；这里要的是固定地址，裸域名发布即是这个域的 production revision，不抓、不剥。
- **`npx --yes` 不能省**（CI 没有 tty，会卡在 "Ok to proceed?"）——与 [preview-setup.md](preview-setup.md) §3.2 同一条坑。
- 构建用同一个 `assemble-site`，只多一个环境变量（第 4 节）。`skills/` 目录照发，不为预览加分支：只在预览 job 里跑的分支，生产 CI 永远测不到。

### 3.3 HTTPS 由 surge 托管

surge 已经为 `preview.developers.jsmind.online` 签发了这个域名专用的证书（Let's Encrypt，`CN=preview.developers.jsmind.online`），所以预览站走 https，证书的签发与续期都在托管侧，仓库里没有任何证书配置。

```bash
curl -vI https://preview.developers.jsmind.online/     # HTTP/2 200，证书 CN 就是该域名
```

- **对外给的链接一律带 `https://`。** 横幅里的链接、issue 里的链接、聊天里贴的链接都写全 scheme，不写裸域名。
- **站点上不放任何需要保密的东西**：没有表单、没有 cookie、没有 token。这条与协议无关——预览站是一个公开可访问的地址，内容本来就打算给所有人看；https 只是让链路不被中间人改写，不改变「谁能读」。
- 实测 `http://` 仍返回 200，没有强制跳转到 https（托管侧配置，另案处理）。仓库里不依赖它：所有链接都写全 `https://`，手输裸域名是唯一会走 http 的路径。

### 3.4 身份标识（四条，缺一条就不是预览而是野站）

1. 根 `robots.txt`：`User-agent: *` + `Disallow: /`。
2. 每个页面 `<meta name="robots" content="noindex">`（预览地址照样会被抓）。
3. 顶部横幅：`preview · unreleased · master@<sha>`，带一条去 `https://developers.jsmind.online` 的链接。
4. 生产站的任何位置都不链接预览站。

横幅注入四处：

| 位置 | 注意 |
|---|---|
| `site/index.html` | 放在 `<header>` **之前**。`pages-site.test.ts` 用 `html.indexOf('<header')` 切片，塞进 header 会改掉那批断言。文案要中英双语（页面靠 `data-en`/`data-zh` 就地切换）。 |
| `docs/.vitepress/` | 一个 layout 组件 |
| `tutorials/.vitepress/` | 同一份组件的副本——仓库惯例不跨根 import，另加一条「两份都在」的断言（`custom.css` 与 AI notice 就是这么处理的） |
| `example/playground.html` | 构建已经用 `rewritePlayground` 改写这个文件，顺手插入。它是「来体验最新版」最常打开的一页，页头的 Docs/Home 是写死的绝对链接，不标识就等于把人静默送回生产 |

### 3.5 这个 zone 是不合规的（已知，接受）

`developers.jsmind.online` 是一条 CNAME（→ `hizzgdev.github.io`），而 `preview.developers.jsmind.online` 是它名下的子记录。RFC 2181 §10.1 要求 CNAME 名下不能有其它数据、不能有子记录；严格实现（BIND 一类）会拒绝加载这样的 zone。

实测：阿里云的权威服务器接受并正常服务，本机系统解析器与 c-ares 都能解（`preview.developers.jsmind.online → geo.surge.world → 172.104.96.133`）。

代价与退路：如果出现「这个域名在某人那儿打不开」的反馈，第一个怀疑对象就是这里；退路是 `developers-preview.jsmind.online`（同级的另一条 CNAME，不依赖这个非规范结构）。不为了让 zone 合规去动生产 DNS——把一个能用的记录改成 GitHub 的四条 A + 四条 AAAA，等于自己接管一份 IP 列表，风险由我们承担、收益为零。

## 4. 配置与 secrets

### 4.1 一张 profile 表，环境变量只选行

```js
// site.config.mjs
const ENVS = {
    production: 'https://developers.jsmind.online',
    preview: 'https://preview.developers.jsmind.online',
};
export const SITE_ORIGIN = ENVS[process.env.JSMIND_SITE_ENV ?? 'production'];
export const PRODUCTION_URL = ENVS.production;
```

规则：

- **环境变量只决定用哪一行，不决定域名是什么。** 域名在 git 里可审阅；在 CI 里手写一串域名，拼错一个字母就能让跨站导航静默指到别处，而构建不会红。
- 非法值直接非零退出（`JSMIND_SITE_ENV=preveiw` 不许退化成生产）。
- 默认值与今天完全一致：不设变量时 `pages-site.test.ts` 不用改就能绿。

### 4.2 `PRODUCTION_URL` 是独立常量

预览构建里 `SITE_ORIGIN` 是预览地址，横幅上「去正式站」的链接不能从它派生，否则指回自己。这是最容易写错的一处，因为正常构建里两者相同。

### 4.3 两个 surge token

| secret | 域名 | 用途 |
|---|---|---|
| `SURGE_PR_PREVIEW_TOKEN` | `jsmind-v2-pr-preview.surge.sh` | PR 单页预览（改自现有 `SURGE_TOKEN`） |
| `SURGE_PREVIEW_TOKEN` | `preview.developers.jsmind.online` | 预览站 |

```bash
surge tokens add --domain preview.developers.jsmind.online -m "ci"
```

- 一个 token 只绑一个域，泄露的影响面就是那一个域；所以不共用。
- 迁移顺序：**先**在 Settings 里建好两个新 secret，**再**上改引用名的 PR。反过来，PR 预览会在中间那段时间里静默丢掉链接（症状就是评论里没有链接，见 `ci.yml` 该步骤的注释）。
- 每个 workflow 里的运维注释块（域名 / secret 名 / 重签命令 / revision 留存）各自写各自的，那是这个仓库唯一的运维入口。

## 5. 已知缺口（上线前就知道，不修）

| 缺口 | 后果 |
|---|---|
| 生产部署失败（Pages hiccup） | 站点停在上一版而 npm 已更新；没有通知渠道。这个规模下不值得为它加机制 |
| 正文里写死的 `https://developers.jsmind.online` 链接 | 预览页里点它会跳回生产。横幅是唯一提示（见 §3.4） |
| 预览与生产不同源 | 语言与暗色偏好不共享（`localStorage` 按 origin 隔离） |
| 预览可能落后于生产 | master 长期不动但发过版时会出现；横幅上的 sha 说得清 |

## 6. 验收（每条都能红）

| # | 命令 | 期望 | 反证 |
|---|---|---|---|
| 1 | 删 CNAME 后 `curl -sI https://developers.jsmind.online/` | `200`，且 Settings → Pages 仍显示域名 | 域名被清时这里 404，把 `CNAME` 写回去 |
| 2 | `gh workflow run static.yml --ref v2.2.0`，跑完 `curl -s https://developers.jsmind.online/docs/en/guide/cli.html \| grep -c 'export image'` | `0` | ref 没生效时这个数与 `--ref v2.3.0` 的结果相同 |
| 3 | 同上换成 `--ref v2.3.0` | `≥1` | 同上 |
| 4 | `curl -s https://preview.developers.jsmind.online/robots.txt` | 含 `Disallow: /` | 缺文件时得到 surge 的 404 页 |
| 5 | `curl -s https://preview.developers.jsmind.online/` | 含 `content="noindex"` 与横幅文案 | 横幅只在产品页插入时，docs 页抓不到 |
| 6 | `grep -rl 'preview.developers' _site`（生产构建产物） | 空 | 混进产物时非空 |
| 7 | 连推两次 master，看预览首页横幅的 sha | 等于 `git rev-parse --short HEAD` | `cancel-in-progress` 没配时会是前一次 |
| 8 | `JSMIND_SITE_ENV=preveiw npm run assemble-site` | 非零退出并列出合法值 | 静默退化成生产时是 0 |
| 9 | 不设变量跑 `node --test __tests__/build/pages-site.test.ts` | 全绿 | 默认值被动过时这里先红 |

首次部署另测一次体积（surge 的限制是每项目 450 MB / 10,100 文件，见 [preview-setup.md](preview-setup.md) §3.3）：`find _site -type f | wc -l; du -sh _site`。源侧是 65 篇 markdown（docs 56 + tutorials 9），产物预计几百个文件，量一次确认。

## 7. 否决过的方案

| 方案 | 否决理由 |
|---|---|
| 预览挂在生产的 `/preview/` 路径 | Pages 一次部署是整站快照，master 推送只部署预览半会冲掉生产内容；必须每次重建两半（生产那半从 tag）。外加 base 前缀要参数化、内容里的绝对 URL 要重写。独立主机没有这些成本 |
| 第二个 Pages 仓库 / `preview.jsmind.online` | 一个仓库只有一个 Pages 站，第二份就要第二个部署仓库；再加 DNS、证书、第二套 workflow。换来的只是 URL 好看 |
| docs 按发布版本归档（`/docs/2.2/`） | 现在没有需求，发布说明（`releases/<v>.md` → GitHub Release）就是逐版本记录。tag 构建这套机制落地后，要归档只是复用 |
| 按「树里有没有 `src/` 改动」自动发生产 | 见 §2.5：一条没人会记得的启发式，而手动 dispatch 已经覆盖 |
| 给 `workflow_dispatch` 加 `inputs.ref` | 见 §2.2：与 dispatch 自带的 ref 下拉重复 |

## 8. 运维速查

| 我要 | 命令 |
|---|---|
| 改完文档立刻上生产 | 合并 PR → `gh workflow run static.yml --ref master` |
| 回滚站点到上一个版本 | `gh workflow run static.yml --ref v2.2.0`（换成目标 tag） |
| 看这次发布的是哪个 ref | run 页头部的 ref，或 run summary 里那行提交统计 |
| 重签预览 token | `surge tokens add --domain preview.developers.jsmind.online -m "ci"`，把结果存回 `SURGE_PREVIEW_TOKEN` |
| 看预览站当前跟的是哪个提交 | 页面顶部横幅的 `master@<sha>` |
| 预览打不开 | 先 `curl -vI https://preview.developers.jsmind.online/` 看证书与响应（§3.3）；再 `surge` 那一步的日志 |

## 9. 落地顺序

两张卡，第一张先做——第二张要用第一张抽出来的 profile。

**卡一：生产站钉 Release**（#388）
- `site.config.mjs` 加 profile 表与 `PRODUCTION_URL`，非法值报错退出
- `static.yml` 触发改为 `release: published`，checkout 该 tag；保留 `workflow_dispatch`；run summary 打印提交统计
- 删 `CNAME` 写入 + `SITE_HOST` + 对应断言与注释（§2.3，含删前的实测）
- `__tests__/build/pages-site.test.ts` 加一条：预览 profile 下的 origin 与产物链接正确

**卡二：预览站**（#389，依赖 #388）
- 新 workflow：master push → build → `surge _site preview.developers.jsmind.online`
- 横幅四处（§3.4）+ `robots.txt` + `noindex`
- 两个 surge secret 的迁移（§4.3）
- 首次部署记录体积与文件数（§6）

完成后回填本文状态行，并把 `team/automations/skills/jsmind-v2/references/site-publishing.md` 里的域名与 secret 名补上。
