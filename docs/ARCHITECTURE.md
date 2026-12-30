# 架构与数据设计

## 1. 总览

测试题库是一个**单进程、本地优先**的 Web 应用：同一个 Node.js 进程既提供 React 静态前端，也提供 JSON API 和 SQLite 持久化；不依赖 Docker、外部数据库、缓存、消息队列或第三方账号系统。

```text
┌──────────────────────────── 浏览器 ─────────────────────────────┐
│ 首页 /         管理台 /admin       答题邀请 /s/:token          │
│ React 19 + Vite，本地打包字体与全部资源；无外部 CDN            │
└───────────────┬─────────────────────────────────────────────────┘
                │ 同源 fetch；管理员 Cookie；答题 Bearer Token
┌───────────────▼─────────────────────────────────────────────────┐
│ server/index.js → createApp()（Express 5）                     │
│  ├─ 安全响应头 / Origin 校验 / 内存限流                         │
│  ├─ 管理员认证（scrypt + 会话 Cookie + 管理员接口）             │
│  ├─ 公开分享与答题（发布快照、答题凭证、判分、解析）            │
│  ├─ 题库导入/导出（JSON / Excel .xlsx via read-excel-file）    │
│  └─ 静态 dist 与 SPA 回退（/api 除外）                          │
└───────────────┬─────────────────────────────────────────────────┘
                │ 同步 SQLite（WAL + 外键）
┌───────────────▼─────────────────────────────────────────────────┐
│ data/aurum.sqlite                                                │
│ settings · banks · shares · attempts · admin_sessions          │
└─────────────────────────────────────────────────────────────────┘
```

启动过程（`server/index.js` + `server/bootstrap.js`）：

1. `loadConfig()` 读取环境变量并校验；创建 `DATA_DIR`；打开 `DB_PATH`（默认 `data/aurum.sqlite`）并初始化表结构。
2. 若 `settings.active_bank_id` 为空，用 `loadSeedBank()` 读取 `seed/bank.json`（合成演示题库）、经 `normalizeBank()` 规范化后写入 `banks` 并设为活动题库。
3. 若 `settings.admin_password_hash` 不存在，使用 `ADMIN_PASSWORD` 或随机 `randomToken(12)` 生成初始密码，写入 `data/admin-initial-password.txt`（`mode 0600`），并只保存 scrypt 哈希。
4. `app.listen(PORT, HOST)`；收到 SIGINT/SIGTERM 时关闭 HTTP 服务器与数据库。

> 内部历史标识：Cookie 名 `aurum_admin`、sessionStorage 前缀 `aurum_attempt_`、默认数据库文件名 `aurum.sqlite`、环境变量 `AURUM_*` 出现在部分脚本中。这些只是技术标识，对界面品牌与数据迁移没有影响。

## 2. 数据模型（`server/db.js`）

所有 SQL 均使用预编译语句；SQLite 开启 WAL、`foreign_keys=ON`、`busy_timeout=5000`。

| 表 | 主要字段 | 说明 |
|---|---|---|
| `settings` | `key TEXT PK, value TEXT` | 目前保存 `active_bank_id`、`admin_password_hash` |
| `banks` | `id, title, data_json, question_count, total_score, created_at` | 每次导入/初始种子都会新增一条完整题库快照；`active_bank_id` 指向当前活动题库 |
| `shares` | `id, token UNIQUE, label, description, snapshot_json, duration_minutes, allow_retake, is_active, expires_at, created_at` | 每条答题链接保存**独立发布快照**（含题目、答案、解析、评分要点）；公开 token 随机不可猜 |
| `attempts` | `id, share_id→shares(id) ON DELETE CASCADE, name, token_hash UNIQUE, started_at, deadline_at, submitted_at, status('in_progress'/'submitted'), answers_json, result_json, last_saved_at` | 每份答卷仅保存答题凭证的 SHA-256 哈希；提交结果 `result_json` 为完整评分结果 |
| `admin_sessions` | `token_hash PK, created_at, expires_at` | 管理员会话哈希与过期时间；过期在读取时删除，启动时清理 |

设计取舍：

- **发布快照不可变**：题库更新只新增 `banks` 行并切换 `active_bank_id`；`shares.snapshot_json` 在创建时复制选定题目，因此旧链接永远保留当年的题目/答案/评分规则。
- **答题 token 仅存哈希**：数据库泄露也不能直接重放进行中答卷；token 只返回给创建 attempt 的客户端并保存在该标签页的 `sessionStorage`。
- **删除链接级联删除答卷**：删除是管理员明确确认的不可恢复操作；停用只改变 `is_active`，不会删除记录。
- **同步 SQLite**：API 简单可靠；适合单机小规模。大数据量导出在主线程同步读取，是已知可扩展性边界。

## 3. 核心流程

### 3.1 创建答题链接

`POST /api/admin/shares`（管理员）：

1. 校验 `preset`、`title`、`description`、`durationMinutes`（0–480 整数）、`expiresInDays`（0–365 整数）、`allowRetake`。
2. `chooseSnapshot(activeBank, preset)`：
   - `full`：全部题目；
   - `mcq`：全部 `type=single`；
   - `quick`：从单选题中按 `Math.floor(i * singleCount / count)` 均匀抽取最多 10 道（`count = min(10, 单选数)`）。
3. 计算快照计数/总分，生成随机分享 token；`shares.snapshot_json` 保存完整快照，返回管理台视图（含 `url`、状态、统计）。
4. 展示给管理员的 `url` 由 `PUBLIC_BASE_URL`（如设置）或当前请求的协议+Host 动态生成；分享 token 本身不变。

### 3.2 开始答题

`POST /api/share/:token/attempts {name}`：

- 仅当链接存在、启用、未过期时允许；否则 404/410。
- 校验姓名（1–40 字符，去除控制字符）。
- 生成随机 `attemptToken`（32 字节 → base64url，约 256-bit），数据库只存 `sha256Hex`。
- 若试卷限时，记录 `deadline_at = now + durationMinutes*60000`；返回 `{attemptToken, attempt, exam}`。
- `exam.questions` 经 `toParticipantQuestion` 投影：只含 `id, number, type, section, stem, score, options`；简答额外有 `gradingNote`；**永远无答案、解析、参考要点、评分规则、原文页码**。

### 3.3 草稿保存

`PATCH /api/attempts/current`（Bearer）：

1. `authAttempt` 按 token 哈希取 attempt + share；无效凭证统一 401。
2. 已提交 → 409 `ALREADY_SUBMITTED`。
3. 超过 `deadline + 15s` → 按已保存草稿强制结算，返回 409 `ATTEMPT_EXPIRED`。
4. 校验答案对象（非数组；题号必须属于当前快照；单选值为字符串；简答为字符串且 >3000 字报错）。
5. `sanitizeAnswers` 过滤未知题号、无效选项、空简答；简答截断到 3000 字；更新 `answers_json` 与 `last_saved_at`。

管理员停用链接**不会**阻止已有 attempt 的保存/交卷；只有删除才会使凭证失效（401）。

### 3.4 交卷与评分

`POST /api/attempts/current/submit`（Bearer）：

1. 已提交：幂等返回已存 `result` 与 attempt（即使再次提交的答案不同）。
2. 当前时间超过 `deadline + 15s`：以已保存草稿结算，结果标记 `autoSubmitted: true`；请求里带的新答案不采纳。
3. 宽限内或未超时：以本次提交答案 `sanitizeAnswers` 后结算（同时写回 answers）。
4. `gradeSubmission(snapshot, answers)` 在服务端完成全部评分并生成 review：
   - 单选：`given === answer` 得分，否则 0；
   - 简答：`scoreShort` 按 rubric 累加并截断到题目分值；
   - 汇总总分/满分/得分率（一位小数）、客观题/简答分项、答对题数、已答/未答数、逐题 review。
5. `attempts.status='submitted'`，`submitted_at=now`，`result_json` 持久化；回复公开结果。
6. 管理员通过 `GET /api/admin/attempts` 读取 `summarizeResult` 摘要，通过 `GET /api/admin/attempts/:id` 读取完整 `result.review`。

### 3.5 过期、停用与自动交卷

- `shareStatus(share)`：`disabled`（`is_active=0`）优先于 `expired`（`expires_at <= now`）优先于 `open`。
- 公开信息 `GET /api/share/:token` 与新建 attempt 在 `disabled`/`expired` 时返回 410 对应 code。
- 已开始答卷：GET/PATCH/POST 均按 attempt 自己的 token 和 `deadline_at` 判断，不因链接停用/过期被拒绝；截止后 15 秒宽限内允许最终保存/交卷；之后读取自动结算并带 `autoSubmitted`。
- `GET /api/attempts/current` 在 `in_progress` 且超宽限时触发结算；答题前端到点自动调用提交，失败后每 3 秒重试并保留手动“重新提交”按钮。

### 3.6 导入题库

`POST /api/admin/bank/import {filename, contentBase64}`：

- 仅管理员；校验 `.json`/`.xlsx` 扩展名、大小 ≤2MB、base64 格式；`.xlsx` 校验 ZIP 魔数；`.docx`/`.xls` 明确拒绝并提示改用 Excel 模板/JSON。
- Excel：`read-excel-file` 读取全部工作表（`题库信息`、`单选题`、`简答题`、`评分要点`，忽略 `使用说明` 等）；按第 1 行表头映射列；校验题号/分值/正确答案/选项/rubric 引用、概念组与最少命中数、要点分值合计；题号生成 `mc-<n>`/`sa-<n>`，简答 rubric 完全来自工作簿；最终交给 `normalizeBank` 校验并重算 meta/章节。
- JSON：`normalizeBank` 校验并重算 meta 的计数/总分/章节；任何字段错误抛出可读中文 400，不改变当前题库。
- `store.addBank` 写入新题库并切换 `active_bank_id`；旧 shares 的快照不受影响。
- 模板下载：`GET /api/admin/bank/template`（管理员）从 `templates/test-bank-import-template.xlsx` 返回带说明与示例的 `.xlsx`。

## 4. 前端架构

- `src/App.jsx`：按 `location.pathname` 渲染 `/`、`/admin`、`/s/:token`；错误边界 + 404；全局 SkipLink。
- `pages/Home.jsx`：品牌、Hero、即时出分环、统计、流程、设计原则；`GET /api/public/overview` 获取当前题库统计；无题库（`hasBank=false`）时引导进入管理台导入。
- `pages/Admin.jsx`：登录态检查、仪表盘概览、tabs（链接与测评/题库管理/成绩记录）；创建链接、停用确认、删除确认、导入、导出（fetch+blob）、答卷详情、toast。
- `pages/Share.jsx`：按 `sessionStorage` 尝试恢复已有 attempt；否则读取分享信息进入落地页；状态机 `boot → landing → quiz → result`，错误态按 code 分类；再测确认。
- `QuizScreen.jsx`：逐题作答；题卡；单选 roving tabindex/方向键/快捷键；草稿自动保存（450ms 防抖 + 序号防乱序）+ beforeunload 提醒；倒计时（绝对 deadline、250ms tick）与自动交卷；移动端答题卡抽屉（焦点进入/循环/Esc/scroll lock）；确认弹窗；a11y 播报。
- `ResultScreen.jsx`：分数环、评语、分项、用时、复制成绩、逐题解析折叠（`aria-expanded`）、超时自动结算提示、简答参考评分免责声明。
- `ReviewList.jsx`：单选选项高亮正误、解析、原文依据；简答你的作答/参考答案/命中要点/未命中要点/得分/评分说明。
- `components.jsx`：Brand、Ambient、LoadingScreen、SiteFooter、SkipLink、Modal（role=dialog、aria-modal、焦点陷阱、Esc、关闭后焦点归还、滚动锁、data-autofocus）、InlineError。
- 设计：`styles.css` 单一设计系统；颜色/间距/断点；`prefers-reduced-motion`；响应式 960px/720px 等断点；打印未专门支持。
- 构建：Vite 8 + `@vitejs/plugin-react`；产物进 `dist/`；服务器从 `dist/` 提供静态资源并做 SPA 回退；`index.html` 不含任何后端数据。

## 5. 扩展建议

- 身份/防作弊：接入 SSO、一次性签名链接、设备指纹或监考；替代匿名姓名。
- 多管理员/角色：增加 `admins` 表、权限与审计日志；增加密码重置/改密界面。
- 题库版本管理：保留更多元数据、题目版本对比、按章节/难度组卷与随机题序。
- 高并发：换用外部数据库（PostgreSQL）、异步任务/导出；网关限流与审计。
- 导入：扩展更多工作簿布局（如选项列自定义、题型扩展）、增加 XLSX 导出；DOCX 解析器已移除。
- 评分：简答可加人工复核队列/二次评分，或接入 LLM 语义评分并保留参考规则兜底。
- 可观测性：结构化日志、错误追踪、健康检查与备份自动化。

## 6. 安全边界速览

- 公开接口的唯一“钥匙”是高熵链接 token 与 attemptToken；没有用户账号，分享链接即凭证，请不要把管理台密码或含 `data/` 的备份公开。
- 管理员会话 Cookie 仅发送到 `/api/admin`；没有管理员会话时，所有管理 API 返回 401。
- 内存限流在单进程重启后清零；反向代理后请配置 `TRUST_PROXY`，否则真实客户端 IP 无法区分，匿名入口可能共享 IP 桶。
- 真正暴露公网前请套 HTTPS 反代、限制管理台访问、备份并保护 `data/`；`data/` 里包含答卷人姓名与成绩。
