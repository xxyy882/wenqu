# 问渠 · Wenqu

> 把资料变成问题，把问题变成长期记忆。

问渠是一个**本地优先的个人学习引擎**：导入 PDF / Word / Markdown / 题库，让模型拆概念、出题，先作答再看答案，用 FSRS-6 安排下一次复习，再由薄弱点生成变式题。数据默认留在本机；打开云同步后，可以通过一串同步码在手机、平板、电脑之间做端到端加密的合并。

![问渠桌面端](docs/assets/hero.png)

## 为什么做

法考、考研、语言学习都不缺资料，缺的是「把资料变成可提取的问题，并按记忆规律反复提取」的流程。常见工具要么只做题（没有记忆调度），要么只记笔记（没有检索练习）。问渠把这条闭环做成一个应用：

```
资料 → AI 出题 → 先回忆 → 自评 → FSRS 调度 → 薄弱点诊断 → 变式题 → 下一轮
```

## 功能

- **资料库**：PDF / Word / Markdown / TXT 导入，标签、搜索、文件夹。
- **AI 导入**：按章节 / 题号切块（约 7000 字一段，最多 20 段），模型判断「资料 / 题库」，生成 6–12 张卡；JSON 截断自动二分重试。
- **四种题型**：自由回忆、填空、单选、解释；入库前跑质量闸门（答案泄漏、选项错位、填空标记）。
- **学习**：到期 + 新卡队列，按概念交错；作答前记录把握程度，作答后四档自评；FSRS-6 更新稳定度 / 难度 / 到期时间。
- **记忆库**：概念掌握度、未来 30 天遗忘曲线、薄弱点排序。
- **薄弱点闭环**：针对薄弱概念生成 5 道变式题，预览后进入聚焦队列。
- **追问导师**：带资料来源的流式问答，引用可回到原文。
- **知识图谱**：资料 / 概念节点，颜色表示记忆强度。
- **统计**：热力图、连续天数、正确率、用时。
- **云同步**：`wq1.room.token.key` 同步码 + XChaCha20-Poly1305 端到端加密；修订号乐观并发，LWW + tombstone 合并。
- **三端**：PWA、Windows Electron（内置 Node 服务 + 局域网共享）、Android WebView（JS Bridge 保存文件）。

![学习界面](docs/assets/study.png)

## 架构

```mermaid
flowchart LR
  UI[React 19 + TypeScript] --> STORE[本地状态 / localStorage]
  UI --> DESKTOP[Electron + 内置 Node 服务]
  UI --> LLM[OpenAI 兼容模型]
  UI --> SYNC[Cloudflare Worker]
  SYNC --> D1[(D1 元数据)]
  SYNC --> KV[(KV 密文)]
  CRON[Cloudflare Cron] --> SYNC
```

| 层 | 技术 |
|---|---|
| 前端 | React 19、TypeScript、Vite、React Router |
| 记忆 | `ts-fsrs`（FSRS-6） |
| 文档 | `pdfjs-dist` legacy、`mammoth`（DOCX） |
| 加密 | `@noble/ciphers`（XChaCha20-Poly1305）、Web Crypto（AES-GCM 云整理） |
| 桌面 | Electron + 内置 Node HTTP 服务（127.0.0.1:5199） |
| 云 | Cloudflare Workers、D1、KV、Cron |
| AI | OpenAI 兼容 `/chat/completions`，默认 DeepSeek |

更细的数据模型、同步协议和 AI 管线见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 快速开始

```bash
npm install
npm run dev        # http://127.0.0.1:5199
npm run build      # tsc --noEmit + vite build
npm run desktop    # build + Electron
npm run dist       # Windows 便携版（release/）
```

首次打开会注入一组「学习科学」示例卡；在 **设置 → AI 导师** 填入 OpenAI 兼容的 Base URL、Key、模型即可启用 AI。

### 云同步（可选）

1. 在 Cloudflare 创建 D1 与 KV；
2. 修改 `sync-worker/wrangler.toml` 里的 `database_id` / `id`；
3. `cd sync-worker && npx wrangler deploy`；
4. 构建前设置 `VITE_SYNC_ENDPOINT=https://<你的-worker>.workers.dev`（见 `.env.example`）。

不配置同步时，应用完全离线可用。

## 目录

```
src/                  React 应用（页面、组件、lib）
server/               桌面端本地 Node 服务
electron/             Electron 主进程
sync-worker/          Cloudflare Worker（同步 + 定时审校）
docs/ARCHITECTURE.md  数据模型、同步协议、AI 管线
docs/CASE_STUDY.md    一页纸项目复盘（面试用）
public/               PWA 图标、manifest、Service Worker
```

> Android WebView 壳、应用打包与托管部署脚本依赖本机 Android SDK / 账号，未纳入仓库；仓库聚焦可运行的核心应用与 Worker。

## 设计取舍

- **本地优先，而不是账号优先**：数据先写本机，断网、电脑关机都能学；同步是可选的加密备份。代价是主存储受浏览器配额限制（localStorage 约 5MB），迁移 IndexedDB 在路线图上。
- **AI 只做候选，不做裁判**：模型可以生成题、解释、批改，但不直接改 FSRS 状态；入库前必须预览确认。
- **规则闸门 + 人工确认**：质量闸门只能拦「答案泄漏 / 选项错位 / 填空标记」这类明显问题，不能保证事实正确。
- **同步用 LWW + tombstone，而不是 CRDT**：实现简单，覆盖单人多设备；并发编辑同一张卡时只能保留较新版本，字段级合并 / CRDT 是后续方向。

## 已知边界

- 无 OCR：扫描版 PDF、拍照题库需要先转文字。
- 多选 / 不定项不支持；题库会标记而不是静默转单选。
- 单文件导入，最多 20 段 / 约 12 万字。
- 云同步不是实时推送，约 20 秒轮询；同步码丢失且设备全丢时无法恢复。
- 自动化测试与 CI 尚未补齐（路线图第一项）。

## 路线图

- [ ] 自动化测试 + GitHub Actions（FSRS 调度、合并、质量闸门）
- [ ] localStorage → IndexedDB，复习记录归档
- [ ] FSRS 参数优化器 + 可调 retention
- [ ] 字段级同步合并 / CRDT
- [ ] 混合检索（BM25 + embedding）与页码引用
- [ ] 多选 / 不定项题型

## 许可

代码以 MIT 许可发布，见 [LICENSE](LICENSE)。仓库不包含任何题库原文、个人学习数据或部署密钥。

---

如果这个项目对你有帮助，欢迎提 issue 或 star。
