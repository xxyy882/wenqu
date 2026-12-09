# 问渠架构说明

这份文档讲「当前实现」而不是「愿景」：数据怎么存、AI 怎么出题、FSRS 怎么调度、同步怎么合并，以及每一层的取舍。

## 1. 分层

```
React 19 + TypeScript
├── 页面：今日 / 资料 / 记忆库 / 追问 / 图谱 / 统计 / 设置
├── lib/store.ts        状态、持久化、增删改、同步冲突
├── lib/fsrs.ts         FSRS-6 调度（ts-fsrs）
├── lib/ai.ts           AI 导入 / 提炼 / 批改 / 导师
├── lib/cardQuality.ts  质量闸门
├── lib/cloudSync.ts    同步码、加密、拉取/推送、合并
└── lib/cloudAudit.ts   云整理（Cron）
        │
        ├── Electron + server/server.mjs   桌面端本地 HTTP 服务（127.0.0.1:5199）
        ├── Android WebView + JS Bridge    内置静态资源，文件保存走系统文档
        ├── Cloudflare Worker + D1 + KV    同步与定时审校
        └── OpenAI 兼容 /chat/completions  模型调用
```

## 2. 数据模型

一份状态是可序列化的 `AppState`（`src/lib/types.ts`）：

| 实体 | 关键字段 | 作用 |
|---|---|---|
| `Source` | id、title、content、kind、tags、folder | 一篇资料 / 题库原文 |
| `Concept` | id、sourceId、name、summary、tags | 资料中的概念，卡片按概念聚合 |
| `Card` | id、sourceId、conceptId、type、prompt、answer、explanation、options、correctIndex、memory、stats、origin、qualityIssue | 一张可复习的题 |
| `FsrsMemory` | dueAt、stability、difficulty、state、reps、lapses、lastReviewAt | FSRS 记忆状态 |
| `ReviewEvent` | cardId、rating、correct、verdict、response、confidence、elapsedSec、at | 一次作答历史 |
| `ChatThread` | title、messages、contextCardId、contextSourceId | 追问导师的对话 |
| `Settings` | dailyNewLimit、dailyReviewLimit、examDate、ai | 个人设置与模型配置 |
| `tombstones` | `source:<id>` / `card:<id>` / `chat:<id>` → 删除时间 | 多端合并时防止删除内容复活 |

题型有四种：`recall`（自由回忆）、`cloze`（`{{c1::答案}}` 填空）、`choice`（2–8 个选项 + `correctIndex`）、`explain`（解释机制 / 区别 / 举例）。

## 3. 存储

| 环境 | 位置 | 说明 |
|---|---|---|
| 桌面版 | `release/问渠数据/state.json` | 内置 Node 服务读写；Electron profile 另存缓存 |
| PWA | 浏览器 `localStorage` | 站点数据，清理浏览器数据会删除 |
| Android | WebView `localStorage` | 卸载 / 清除应用数据会删除 |
| 云同步 | Cloudflare KV（密文）+ D1（房间元数据） | 主状态端到端加密 |

保存策略：本地先写，180ms 防抖落盘；桌面端同时写服务端状态。当前是**整份 JSON 全量序列化**，没有分表 / 归档；这是 5MB 配额与性能瓶颈的来源，迁移 IndexedDB 在路线图上。

## 4. AI 管线

### 4.1 导入

1. 本地只做文字提取（PDF 用 `pdfjs-dist` legacy；DOCX 用 `mammoth`），不做卡片生成。
2. `splitDocument` 按章节标题 / 题号边界切块，默认 7000–9000 字一段；最多 20 段（约 12 万字）。
3. 每段单独请求模型，要求先判断 `mode: material | question_bank`，再返回 JSON。
4. JSON 截断 / 解析失败时，把当前段二分后重试，最多 3 层。
5. 合并、按 `type + 归一化题干` 去重，跑质量闸门，进入预览；用户勾选后才入库。

### 4.2 质量闸门（`src/lib/cardQuality.ts`）

规则级检查，不判断事实正确性：

- 清理题干末尾误粘贴的「答案：」「解析：」「考点：」；
- 选择题 `correctIndex` 与 `answer` 不一致时以选项为准，无法对应则拦截；
- 填空检测 `{{c1::...}}`，题型误判时强制按填空展示；
- 题干仍出现答案 / 正确选项时标记 `qualityIssue` 并在 UI 隐藏；
- 已有卡片载入时自动修复，做题页提供「题目或答案有误？去修正」。

### 4.3 追问导师

- 从当前卡片 / 概念 / 资料检索相关原文，拼成上下文；
- 有模型时流式回答，先直接回答，再给类比，最后提一个检验理解的问题；
- 无模型时本地检索原文，返回相关片段和三层追问；
- 引用只保存 `sourceQuote` 文本，没有页码 / 字符偏移（路线图：混合检索 + 页码引用）。

## 5. FSRS-6 调度

`ts-fsrs` 的 `DefaultScheduler`，当前参数（`src/lib/fsrs.ts`）：

```ts
{
  version: 'FSRS-6',
  desiredRetention: 0.9,
  enableFuzz: false,
  enableShortTerm: true,
  learningSteps: ['1m', '10m'],
  relearningSteps: ['10m'],
  maximumInterval: 36500,
}
```

- 四档评分：1 忘记了、2 有点难、3 想起来了、4 太简单。
- 每次评分更新 `stability / difficulty / dueAt / reps / lapses`；「忘记了」会把卡片放回本轮一次。
- `retrievability()` 用遗忘曲线估算当前可提取概率，供记忆库掌握度使用。
- 目前没有 optimizer、没有 per-deck 参数、没有 fuzz / load balance / bury；优化器与可调 retention 在路线图上。

## 6. 云同步

### 6.1 同步码

```
wq1.<room>.<token>.<key>
```

- `room`：128 位随机房间 ID；
- `token`：写 / 读令牌，服务端只存 SHA-256 哈希；
- `key`：XChaCha20-Poly1305 密钥，只在客户端保存。

同步码同时是身份和钥匙，不能发到公开群聊。

### 6.2 协议

1. 客户端把 `AppState` 序列化后加密：`base64(nonce) + "." + base64(ciphertext)`。
2. `PUT /v1/state/<room>` 携带 `Authorization: Bearer <token>` 与修订号；修订号不一致返回 409。
3. 客户端收到 409 后重新拉取、合并，再重试。
4. 合并规则：
   - 资料 / 卡片按 `updatedAt` 取较新；
   - `ReviewEvent` 按 id 并集；
   - 对话消息按 id 并集；
   - 删除写 `tombstones`，防止已删内容复活。
5. 轮询：每 20 秒、切回前台、窗口聚焦、联网时拉取；本地保存后约 1.6 秒防抖上传。

### 6.3 安全边界

- 主同步是端到端加密，Cloudflare 只存密文；
- 云整理（Cron 审校）需要 Worker 解密快照，因此**不是**端到端加密，这是单独的取舍；
- 本地 `localStorage` 中的状态是明文，AI Key 也在其中；PWA / WebView 对同源脚本可见；
- 同步码丢失且所有设备丢失时，云端密文无法恢复。

## 7. 关键文件

| 文件 | 职责 |
|---|---|
| `src/lib/store.ts` | 状态、持久化、增删改、FSRS 记录、同步冲突 |
| `src/lib/fsrs.ts` | FSRS-6 初始化、复习、调度预览 |
| `src/lib/ai.ts` | 模型请求、导入 / 提炼 / 批改 / 导师、分块与 JSON 重试 |
| `src/lib/cardQuality.ts` | 题干清理、答案 / 选项一致性、填空检查、泄漏拦截 |
| `src/lib/cloudSync.ts` | 同步码、加密、拉取 / 推送、合并、轮询 |
| `src/lib/cloudAudit.ts` | 云端整理配置、快照、建议、接受 / 忽略 |
| `src/lib/import.ts` | PDF / Word / 文本提取（只做文字层） |
| `sync-worker/src/index.js` | 同步 / 云整理 API 与 Cron |
| `server/server.mjs` | 桌面端本地服务、局域网共享、配对 token |
| `electron/main.cjs` | Electron 窗口、托盘、内置服务启动 |

## 8. 故障模式

| 故障 | 当前行为 | 风险 |
|---|---|---|
| localStorage 超限 | toast 提示导出备份 | 不降级、不分片，可能写失败 |
| 模型 Key 无效 / 网络失败 | 直接报错，不回退本地规则 | AI 导入不可用，已有卡片不受影响 |
| JSON 截断 | 二分重试，最多 3 层 | token 成本上升 |
| 两端同时改 | 修订号 409，整库二选一 | 可能丢一侧修改 |
| 同步码泄露 | 持有者可读写该房间 | 无撤销 / 轮换 / 只读分享 |
| 云整理 Worker 被攻破 | 可解密审计快照 | 主同步密文仍安全，但快照暴露 |

这些是当前实现的真实边界，不是待办清单的重复；后续版本会逐项收敛。
