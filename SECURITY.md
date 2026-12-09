# 安全说明

## 报告问题

请通过 GitHub Security Advisory（仓库 Security 页 → Report a vulnerability）私下报告，不要在公开 issue 里贴同步码、API Key、个人数据或可直接利用的细节。

## 密钥与个人数据

这个仓库**不包含**以下内容，提交前也请不要加入：

- `.deed-token`、`.deed-site.json`、`.deed-mobile.json`、`.cf-workers-subdomain`；
- `.env` / `.env.*`（`VITE_SYNC_ENDPOINT` 等构建变量）；
- `sync-worker/wrangler.local.toml`（真实 D1 / KV ID）；
- `release/` 下的桌面数据目录、Electron profile、打包产物；
- `docs/internal/` 下的产品文档、审计报告、生成脚本；
- 任何题库原文、学习记录、截图中的同步码。

如果不小心提交了 Key：立即在模型服务商后台吊销并轮换，然后清理 Git 历史（`git filter-repo`），不要只在新提交里删除。

## 设计上的安全边界

- **主同步**：客户端用 XChaCha20-Poly1305 加密后再上传，Cloudflare 只存密文；服务端只保存 token 的 SHA-256 哈希。
- **同步码**：`wq1.room.token.key` 同时是房间、写权限和密钥。泄露即等同于把该房间的读写权限交出去；当前没有只读 token、设备列表、撤销或密钥轮换。
- **云整理**：定时审校需要 Worker 读取快照并调用模型，因此快照由 `AUDIT_SECRET` 加密但 Worker 运行时可解密。它**不是**端到端加密，这是明确的取舍。
- **本地存储**：状态与 AI Key 存在 `localStorage` / 桌面状态文件中，是明文；PWA 与 WebView 对同源脚本可见，没有 OS keychain 或应用锁。
- **同步码丢失**：没有账号找回；所有设备都丢失且没有备份时，云端密文无法恢复。

## 依赖与供应链

- 前端依赖锁定在 `package-lock.json`；
- Cloudflare Worker 依赖见 `sync-worker/`；
- 建议在发布前跑 `npm audit` 并关注 Electron / pdfjs 的安全更新。

## 许可与免责

本项目以 MIT 许可发布，按「现状」提供，不对数据丢失、模型输出错误或同步失败作任何担保。使用前请自行备份，尤其是 `release/问渠数据/state.json`。
