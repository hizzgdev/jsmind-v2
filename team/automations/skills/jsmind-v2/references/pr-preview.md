# PR 预览：把产物变成一个能点开的链接

`Render preview` job 对每个改动渲染面的 PR 产出一份预览。判断标准只有一条：**reviewer 能不能
一次点击就看到这一版的产物**。凡是需要登录、下载、解压、双击的路径，都等于没做。

## 现有形状

1. `scripts/prepare-preview.ts` 把 `example/v2-features.json` 复制成 `tmp/preview-data.json`，并随机抽一个 tone
2. `render-map` composite action 渲染成 `tmp/preview.png`（带启动重试）
3. 图片用维护者的 PAT（`PR_PREVIEW_TOKEN`）传到 `uploads.github.com/user-attachments/assets`，拿回一个
   `github.com/user-attachments/assets/<uuid>` 的 blob 地址
4. 用 `github.token` 发一条带 `<!-- jsmind-render-preview -->` 标记的 comment；重跑时先删旧再贴新

图片走两步、两个 token 是故意的：上传必须维护者身份，发评论必须是 bot 身份。缺 `PR_PREVIEW_TOKEN`
时 warn 并跳过，不能让预览失败拖红测试——预览是附加物，不是闸门。

## 那个上传端点只收图片

实测（同一 token、同一分钟）：`content_type=image/png` → 201；`text/html`（以及 `text/plain`、
`application/zip`、`application/octet-stream`）→ 422 `content_type is not included in the list of
allowed content types`。所以 **HTML 产物不能照 PNG 的路径挂上去**，别在这上面反复试。

## artifact 链接不是「双击试试」

`actions/upload-artifact@v7` 可以 `archive: false`（单文件原样上传，不解压），但：

- 链接只能取 `artifact-url` 这个 output。手拼 `/actions/runs/<id>/artifacts` 是 404；
  正确地址会 307 到 `/suites/<id>/artifacts/<id>`。
- **未登录点开是 GitHub 的 “Page not found”**，不是登录提示；登录后是下载而不是打开。
- artifact 有保留期（`retention-days`，上限 90）。

作为「看一眼」的入口它比不做更糟：它把「双击这个文件」变成四步操作里的一步。

## surge：真正能点开的路

```bash
npx surge tmp/preview.html "<repo>-pr-<n>.surge.sh"        # 发布
npx surge teardown "<repo>-pr-<n>.surge.sh"                # 删除（需 owner token）
```

- **单文件可以直接发**：`surge page.html my-page.surge.sh` 会把该文件发布成那个域名的 `index.html`，
  不需要建目录、不需要改名。
- token 走环境变量 `SURGE_TOKEN`（README 明说这样不会留在 shell history 与日志）；
  `surge tokens add --domain <d> -m ci` 签发，一个 token 可以限定到一个域名——每 PR 一个域名时
  只能发不限定域名的 token，那就更要用环境变量。
- **没有 TTL / 自动过期**：CLI 主体 `lib/surge.js` 里 `expire` / `ttl` 零命中，删除只有手动
  `surge teardown`。所以「PR 关闭后清理」是我们自己的事：`on: pull_request: types: [closed]`
  + 一行 npx，`closed` 同时覆盖合并与放弃。
- 不清理的代价只是域名积累（每份几十 KB 静态页），收益是 comment 里的链接长期有效——不清理是
  一个可以明说的决定，但要写下来，不能当漏项。

## 别拿富卡片 action 去凑「只要一个 URL」

`surge-preview` 这类 action 的评论形状写死在源码里：成功时**无条件**塞一行二维码
（`if (status === 'success') lines.push({ label: '📱 Mobile', value: formatQRCode(...) })`），
`action.yml` 里没有对应 input；它还会自己发一整张表（状态徽章图、Commit、Size、Logs、页脚）。
`screenshot` / `lighthouse` 确实是可选输入，二维码不是。

要「同一条 comment、只有一个链接」，就直接调 CLI（上面那两行），comment 由我们自己的模板拼。
评估任何 action 之前先读它的 `action.yml` **和** `src/`：inputs 列表不等于全部功能，写死的部分
才是决定能不能用的那部分。

## 什么时候值得做这件事

产物还不能交互（只能滚）时，live 链接的增量价值很低：PNG 已经展示了画面，
`__tests__/ui/export-html.test.ts` 也已经用真浏览器、`file://`、无网络跑过一次并断言了节点数与
滚动可达。等页面真的能交互（平移缩放、工具栏）之后，可点开的预览才开始付利息。
