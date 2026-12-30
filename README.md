# 测试题库 · TEST BANK

一套面向内部培训、知识测评与学习反馈的**本地自托管在线题库答题系统**：在管理台导入自己的题库，创建答题链接发给别人，对方无需注册即可作答，提交后立即看到分数、逐题解析和简答题参考要点。

黑色 + 香槟金的主界面、轻量单进程服务、SQLite 本地存储、零外部账号依赖——装好 Node.js 就能在自己电脑上运行。

仓库地址：<https://github.com/KONGMING3308/test-bank>

> **重要声明：本仓库不包含任何用户提供的原始题库内容。**  
> 仓库里的 `seed/` 与 `tests/fixtures/` 全部是程序合成的占位示例（例如“示例单选题 01”“示例要点甲”），仅用于开箱演示和自动化测试，不代表任何真实考试、文件或单位。

---

## 目录

- [功能特性](#功能特性)
- [快速开始](#快速开始)
- [内置演示题库说明](#内置演示题库说明)
- [配置项](#配置项)
- [使用指南](#使用指南)
- [评分与试卷规则](#评分与试卷规则)
- [导入自己的题库](#导入自己的题库)
- [架构与数据](#架构与数据)
- [API 一览](#api-一览)
- [安全设计](#安全设计)
- [测试与质量](#测试与质量)
- [独立审计与整改摘要](#独立审计与整改摘要)
- [目录结构](#目录结构)
- [已知边界](#已知边界)
- [许可与致谢](#许可与致谢)

---

## 功能特性

### 题库与导入
- 在管理台一键**下载 Excel 导入模板**（.xlsx，内置「使用说明」与可照抄的示例）；填写后直接上传即可。
- 支持 **Excel（.xlsx）** 与**标准 JSON** 两种导入方式，可自由组合单选/简答（≤500 题）；可在管理台导出当前 JSON 作为模板。
- **DOCX 导入已停用**：旧版 DOCX 模板/解析器不再提供；请改用 Excel 模板或 JSON（JSON 同样兼容旧数据）。详见 [导入格式](docs/IMPORT_FORMAT.md)。
- 导入前做完整结构校验：题型、分值、选项、答案、简答评分要点、字符串长度、文件大小等；失败时给出中文错误，不污染当前题库。
- 题库重新导入后，旧的答题链接仍使用各自的历史发布快照，不受新题库影响。

### 答题链接与后台
- 管理员密码登录 `/admin`；首次启动自动生成初始密码并写入本地文件。
- 一键创建三种预设试卷：**综合测评**（全部题目）、**客观题专项**（仅单选题）、**快速体验**（从单选均匀抽取最多 10 题）。
- 可设置答题时长（0 表示不限时）、链接有效期（1 / 7 / 30 天 / 长期）以及是否在交卷后显示“再测一次”入口。
- 链接可随时停用、重新启用、删除；支持一键复制；列表展示答卷数、进行中人数和权限状态。
- 成绩记录包含姓名、链接、总分、得分率、单选/简答分项、用时与提交时间；可查看逐题答卷详情、导出带 BOM 的 CSV。
- 成绩列表超过 200 份时显示真实总数并提示只展示最近 200 份，完整数据可导出 CSV。

### 答题体验
- 黑金视觉系统：Noto Serif SC 中文衬线标题 + Manrope 数字/英文，本地打包字体，不加载外部 CDN。
- 邀请落地页展示试卷标题、说明、题量、满分、限时、有效期、是否允许再次作答。
- 单项选择题可点击或用 A–D / 1–4 选择；选项聚焦时支持方向键、Home/End 在组内移动并选中；全局 ←/→ 切题，焦点在输入框/选项组/弹窗时不误触。
- 简答题输入带字数提示，单题最多 3000 字；标注“参考评分、不替代人工阅卷”。
- 450 ms 防抖自动保存、保存状态可见与读屏播报、网络失败横幅与重试、离开页面前提醒。
- 倒计时基于服务端返回的剩余秒数，支持到点自动交卷、最后 1 分钟提示、5 分钟/1 分钟/10 秒读屏播报；截止后保留 15 秒网络宽限。
- 切题后自动聚焦新题题干并播报位置；移动端底部答题卡为模态抽屉，支持 Esc、焦点循环和背景滚动锁。
- 成绩单：总分圆环、评语、题型明细、用时、复制成绩、再测入口、逐题解析（单选正误与解析、简答命中/未命中的参考要点）。
- 删除、交卷、停用均有确认；默认焦点位于安全的“取消/再检查一下”按钮；管理员会话过期时登录页给出明确提示。

### 可靠性与安全
- 单进程 Node.js + 内置 `node:sqlite`（WAL、外键级联），无需 Docker、外部数据库、Redis 或独立账号系统。
- scrypt 管理员密码哈希；随机会话 token 仅以 SHA-256 哈希落库；HttpOnly + SameSite=Strict 会话 Cookie，HTTPS 公网地址下强制 Secure。
- 全部管理员接口需登录；Origin 校验；CSP、X-Frame-Options DENY、nosniff、Referrer-Policy 等安全响应头。
- 提交前公开接口不返回答案、解析、参考答案或评分规则；开始答题签发独立、高熵的答题凭证。
- 多维度内存限流：登录、开始答题、API；已登录答题凭证与管理员会话各自独立分桶，匿名请求按 IP 分桶。
- 静态资源与接口分离，SPA 回退不吞 `/api` 路径；错误响应不泄露堆栈。
- CSV 导出防公式注入；答题姓名、输入文本均做长度与字符净化。

---

## 快速开始

### 环境要求

- Node.js **22+**（推荐 24+；本项目在 Node.js **26.13** 下开发与验证；`node:sqlite` 在早期 Node 22 中可能需要实验开关）。
- npm 10+；Windows / macOS / Linux 均可运行（已针对 Windows 做主要验证）。
- 可选：Python 3.10+ 与 `openpyxl`，仅在重新生成合成演示题库 / Excel 夹具与模板时需要，不是应用运行依赖。

### 启动

```bash
npm install
npm run build
npm start
```

打开 <http://127.0.0.1:8787>。首次启动会：

1. 在 `data/aurum.sqlite` 创建本地数据库；
2. 如果还没有活动题库，则写入 `seed/bank.json` 中的**合成演示题库**；
3. 随机生成管理员初始密码，保存到 `data/admin-initial-password.txt`（数据库只保存 scrypt 哈希）。

管理员入口：<http://127.0.0.1:8787/admin>，输入上面的初始密码。  
请在启动后立即查看该文件，**不要将 `data/` 提交到 Git 或发到公开渠道**（仓库 `.gitignore` 已忽略整个 `data/` 与 `artifacts/`）。

### 首次生成演示链接（可选）

服务启动后，在另一个终端运行：

```bash
npm run demo:links
```

会使用本机初始管理员密码登录并幂等创建两条链接：

- **示例题库 · 快速体验**：10 道单选题 / 20 分 / 10 分钟
- **示例题库 · 综合测评**：62 题（50 单选 + 12 简答）/ 220 分 / 45 分钟

结果写入 `data/test-links.json`，终端也会打印两条可访问的 URL。删除该文件不会影响已创建的链接；再次运行会复用同名链接。

### 对外提供测试链接

本地默认监听 `0.0.0.0:8787`，同一局域网可通过 `http://<本机 IP>:8787` 访问。  
如果要发给不在同一网络的人测试，需要使用 HTTPS 隧道或反向代理，并设置 `PUBLIC_BASE_URL`：

```bash
PUBLIC_BASE_URL=https://your-public.example npm start
```

PowerShell：

```powershell
$env:PUBLIC_BASE_URL = "https://your-public.example"
npm start
```

设置后，管理台生成的 `share.url` 使用该公开 origin；已有链接 token 存在 SQLite 中不会改变，但展示的 URL 会随 `PUBLIC_BASE_URL` 变化。生产/长期使用建议使用固定域名隧道或服务器反向代理。

---

## 内置演示题库说明

- `seed/bank.json` 是**程序合成**的 62 道占位题：50 道单选（每题 2 分）+ 12 道简答（每题 10 分），共 220 分。
- 单选题干形如“示例单选题 01：以下四个选项中，哪一项被标记为本题的示例正确答案？”，简答题关键词为“示例要点甲/乙”等；答案、解析、评分要点全部是合成数据。
- 生成脚本：[scripts/generate-demo-fixtures.py](scripts/generate-demo-fixtures.py)，它同时生成：
  - `seed/bank.json`（演示题库）
- `tests/fixtures/question-bank.xlsx`（用于验证 Excel 导入的 62 题合成夹具）
- `templates/test-bank-import-template.xlsx`（面向用户的 Excel 导入模板：使用说明 + 示例题 + 评分要点）
- 这些文件**不含**任何用户私有题库文本、题目答案、单位名称或原文页码；仅用于让仓库克隆后可立即体验和跑通测试。
- 正式使用时，请在管理台下载 Excel 模板并填入自己的题库（或导入 JSON），或通过 `POST /api/admin/bank/import` 上传 `.xlsx` / `.json`；导入会替换当前活动题库，并保留旧链接快照。

重新生成（可选）：

```bash
python scripts/generate-demo-fixtures.py
```

---

## 配置项

通过环境变量配置（不依赖 `.env` 自动加载；Node 可用 `node --env-file=.env server/index.js`）。示例见 [.env.example](.env.example)。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | HTTP 监听端口（1–65535） |
| `HOST` | `0.0.0.0` | 绑定地址；只允许本机可设 `127.0.0.1` |
| `PUBLIC_BASE_URL` | 空 | 对外公开 origin（如 `https://quiz.example.com`）；设置后生成链接用它，并为非本机主机的管理员 Cookie 强制 `Secure` |
| `DATA_DIR` | `./data` | 运行数据目录（SQLite、初始密码文件、演示链接结果等） |
| `DB_PATH` | `<DATA_DIR>/aurum.sqlite` | SQLite 文件路径 |
| `ADMIN_PASSWORD` | 空 | 仅首次初始化管理员时使用的手动密码；不设置则随机生成写入文件 |
| `TRUST_PROXY` | `loopback` | Express `trust proxy` 设置：`loopback`、`false`、`true`、跳数或 IP/网段；反向代理在 Docker/异机时按实际网络配置，否则无法取得真实客户端 IP |

> `.env` 里不要放真实管理员密码或提交到 Git。

---

## 使用指南

### 管理员

1. 打开 `/admin`，输入管理员初始密码。
2. **链接与测评**：查看当前所有答题链接及其状态；点击「创建答题链接」：
   - 填写链接名称、开场说明；
   - 选择综合测评 / 客观题专项 / 快速体验；
   - 设置答题时长（0 为不限时，留空会明确报错而不会静默视为 0）、有效期、是否允许再次作答；
   - 创建成功后可复制链接或直接打开。
3. 在链接卡片上可复制、打开、停用/重新启用或删除：
   - **停用**：只停止新入口与新答卷；已经开始的人仍可继续保存并交卷。停用前会弹确认并提示当前进行中人数。
   - **重新启用**：恢复接收新答卷。
   - **删除**：永久删除链接及其答卷记录（先在弹窗中确认）。
   - 过期链接不再允许新答卷，但已开始的答卷可继续完成。
4. **题库管理**：查看活动题库、导出 JSON、拖拽/选择上传新题库；查看题目、选项、答案、解析和评分要点（仅管理员可见）。
5. **成绩记录**：查看提交记录列表、打开答卷详情、导出 CSV。超 200 条时表格只显示最近 200 条并明确显示总数。

> “允许再次作答”开关只控制交卷结果页是否显示「再测一次」入口；它**不是**防止重新打开链接或换设备的身份校验。本系统定位为内部培训/学习自测，不是高风险考试的防作弊平台。

### 答题者

1. 打开链接，确认标题、说明、题量、总分、时长与提示。
2. 填写姓名或昵称开始；答案草稿自动保存到服务端。
3. 答题：单选按钮/A–D/1–4；简答输入；答题卡跳题；移动端底部答题卡按钮。
4. 提交：最后点击「提交答卷」并确认；时间到自动交卷（网络失败时每 3 秒自动重试，也可点“重新提交”）。
5. 成绩单：看到总分、得分率、单选/简答分项、用时；可复制成绩、查看逐题解析，若链接允许可再测一次。
6. 刷新/重新打开同一个标签页：从 sessionStorage 取回答题凭证，恢复进行中的答卷或已提交的成绩（换浏览器/清站点数据会丢失这个本地凭证，无法自动回到原答卷）。

---

## 评分与试卷规则

### 试卷预设

| 预设 | 组成 | 默认时长 | 说明 |
|---|---|---|---|
| `full` 综合测评 | 全部题目 | 45 分钟 | 当前演示题库为 62 题 / 220 分 |
| `mcq` 客观题专项 | 全部单选题 | 30 分钟 | 演示题库为 50 题 / 100 分 |
| `quick` 快速体验 | 从单选题按等距抽样最多 10 题 | 10 分钟 | 演示题库为 10 题 / 20 分；单选题不足 10 道时全部使用 |

- 管理员可在创建时覆盖时长（0–480 分钟整数；0 不限时）；默认时长为预设值。
- 试卷快照在创建链接时冻结：之后重新导入题库不改变旧链接内容。
- 每条链接只有一个固定题目顺序（当前版本不随机题序）。

### 评分

- **单项选择题**：服务端权威评分，标准答案精确匹配（去首尾空白、忽略大小写）；选对得该题满分，选错/未答得 0 分。
- **简答题**：规则型参考评分，按 `rubric.groups` 命中累加并截断到题目分值：
  - `any: [关键词...]`：文本规范化（NFKC、全半角、去空白/标点/符号、大小写归一）后包含任一关键词即命中；
  - `concepts: [[同义说法...], ...]` + `min`：至少命中 `min` 组概念即命中；
  - 每组有独立 `points`；命中的组的分数累加，最多不超过该题分值。
- 简答题在所有界面均标注“参考评分，不替代人工阅卷”；成绩单单列“简答题参考分”。
- 到点后保留 **15 秒** 网络宽限：宽限内到达的保存/提交接受最终答案；超过宽限则严格按已保存草稿结算，并在成绩中写入 `autoSubmitted: true`，成绩页会显示“按截止时已保存答案自动结算”的提示。
- 交卷幂等：重复提交返回同一结果；已提交后修改答案返回 409。
- `gradeSubmission` 返回总分、满分、百分制得分率、客观题分项、简答分项、已答/未答题数、逐题 review（含单选正确答案/解析/原文依据，或简答参考答案/命中/未命中要点/评分说明）。管理员可见完整 review；公开接口在提交前绝不下发这些字段。

---

## 导入自己的题库

### 方式一：JSON（推荐，通用）

在管理台题库页点击 **导出 JSON** 可获得完整模板；导入时提交同样的结构即可。最小示例：

```json
{
  "schemaVersion": 1,
  "meta": {
    "title": "我的内部测评",
    "subtitle": "岗位基础知识",
    "code": "MY-001",
    "revision": "2026.1"
  },
  "questions": [
    {
      "id": "q-01",
      "type": "single",
      "section": "基础题",
      "stem": "题干文字……",
      "options": [
        { "key": "A", "text": "选项 A" },
        { "key": "B", "text": "选项 B" },
        { "key": "C", "text": "选项 C" },
        { "key": "D", "text": "选项 D" }
      ],
      "answer": "B",
      "score": 2,
      "explanation": "解析文字……",
      "sourcePage": "第 3 页"
    },
    {
      "id": "q-02",
      "type": "short",
      "section": "简答题",
      "stem": "简答题干……",
      "score": 10,
      "referenceAnswer": ["要点一的参考答案……", "要点二的参考答案……"],
      "rubric": {
        "note": "按关键要点参考评分。",
        "groups": [
          { "label": "写出关键词甲", "points": 5, "any": ["关键词甲"] },
          { "label": "写出关键词乙或同义说法", "points": 5, "any": ["关键词乙", "同义说法"] }
        ]
      },
      "gradingNote": "按知识要点参考评分，仅用于学习反馈，不替代人工阅卷。"
    }
  ]
}
```

校验规则（摘要）：

- 顶层必须为对象，`questions` 非空且 ≤ 500 题；`meta` 可省略，`title` 最多 120 字。
- 每题 `id` 只允许字母/数字/`_`/`-`，最长 64 且不可重复；`type` 为 `single` 或 `short`；`score` 为 0–1000 正数。
- 单选：`options` 2–8 个，key 为 `A`–`H` 且不重复；`answer` 必须在选项中；`score` 建议为整数（系统取数值）。
- 简答：必须提供 `referenceAnswer`（非空数组或字符串）与 `rubric.groups`；每组 `points` > 0 且 ≤ 题目分值，全部组 `points` 之和 ≥ 题目分值（由 `normalizeBank` 校验）；每组提供 `any` 或 `concepts`+`min`。
- 其他字段长度限制、文件大小上限 2 MB；详细规则见 [server/bank.js](server/bank.js) 与 [server/importer.js](server/importer.js)。
- 所有计数/总分/章节由服务器根据题目重新计算，不能由客户端伪造。

### 方式二：Excel 导入模板（.xlsx，推荐给日常维护题库的同事）

管理台「题库管理」页提供 **下载 Excel 导入模板** 按钮（管理员接口 `GET /api/admin/bank/template`），下载文件名为 `测试题库_Excel导入模板.xlsx`，工作簿包含：

- **使用说明**：字段解释、填写规则与操作步骤；导入时被忽略，可保留或删除。
- **题库信息**：题库标题、副标题、题库编码、版本、出题单位、来源说明、首次发布日期、来源题库。
- **单选题**：`题号`、`章节`、`题干`、`选项A`–`选项H`、`正确答案`、`分值`、`解析`、`原文依据`。至少填写选项 A、B 两个，最多 8 个；`正确答案` 填 A–H 中已填选项对应的字母；`题号` 为正整数且同表唯一。
- **简答题**：`题号`、`题干`、`分值`、`参考答案`、`评分说明`、`原文依据`。`参考答案` 在单元格内可按 Alt+Enter 换行，每行一条。
- **评分要点**：`简答题题号`、`要点名称`、`分值`、`匹配方式`（`any` 或 `concepts`）、`关键词/概念组`、`最少命中组数`：
  - `any`：关键词用竖线 `|` 分隔，作答包含任一关键词即命中该组；
  - `concepts`：概念组之间用分号 `;` 分隔，同组同义说法用 `|` 分隔；作答至少命中「最少命中组数」组才命中该组（不填则默认需命中全部概念组）；
  - 每组的分值必须 >0，且该简答题全部要点分值之和必须 ≥ 题目分值；每道简答题至少配置一条要点。

特点与限制：

- 支持任意数量的单选 + 简答组合（总题数 ≤500，文件 ≤2 MB），不再限定 50+12。
- 题型/题号/分值/答案/评分要点等错误会带工作表与行号的中文提示；校验失败不改变当前活动题库。
- 旧版 `.docx` 导入已停用，`.xls` 也不再支持；请使用 `.xlsx`（旧 `.xls` 在 Excel 中另存为 `.xlsx`）或 JSON。
- 仓库自带 [templates/test-bank-import-template.xlsx](templates/test-bank-import-template.xlsx) 为完整示例模板（5 道单选 + 3 道简答，覆盖 `any`/`concepts` 两类评分）；`tests/fixtures/question-bank.xlsx` 是 62 题合成测试夹具（仅占位，不是用户题库）。
- 重新生成模板/夹具：`python scripts/generate-demo-fixtures.py`（需要 `openpyxl`，不是应用运行依赖）。

更详细的列说明与 Excel 填写示例见 [docs/IMPORT_FORMAT.md](docs/IMPORT_FORMAT.md)。

---

## 架构与数据

详见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

```
Browser (React 19 + Vite)
   │  same-origin fetch / JSON / HttpOnly admin cookie / Bearer attempt token
   ▼
Express 5 app (server/app.js)
   ├─ security.js    scrypt / random tokens / rate limiter
   ├─ bank.js        normalizeBank + seed loader
├─ importer.js    JSON + Excel（.xlsx）import
   ├─ scoring.js     participant projection / rubric scoring
   └─ node:sqlite (server/db.js)
          ├─ settings  (admin_password_hash ...)
          ├─ banks     (每次导入的完整题库快照)
          ├─ shares    (公开 token、发布快照、规则、过期、状态)
          ├─ attempts  (每人一份、草稿、状态、成绩 JSON)
          └─ admin_sessions (哈希后的会话 token、过期时间)
```

数据流要点：

1. 管理员导入 → `banks` 新增记录；旧 `shares` 保存自己的 `snapshot_json`，永远与导入时的题库一致。
2. 创建链接 → `chooseSnapshot(activeBank, preset)` 选出题目并冻结到 `shares.snapshot_json`；公开 token 为随机 144-bit。
3. 答题者开始 → `attempts` 新增 `in_progress` 记录；返回随机 256-bit `attemptToken`（仅存 SHA-256 哈希）。
4. 保存草稿/交卷均需 `Authorization: Bearer <attemptToken>`；服务端重新校验题目 id、答案类型与长度。
5. 交卷 → `gradeSubmission` 评分 → `result_json` 落库；之后只读。
6. 管理员删除链接 → 外键级联删除 `attempts`；停用/过期只影响新入口，不影响已开始答卷完成。

---

## API 一览

更完整的请求/响应示例与字段见 [docs/API.md](docs/API.md)。

### 公开
| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/health` | 健康检查 |
| `GET` | `/api/public/overview` | 当前活动题库的公开概览（不含题目/答案） |
| `GET` | `/api/share/:token` | 分享落地页信息（不含题目、答案） |
| `POST` | `/api/share/:token/attempts` | `{name}` 开始答题，返回 `attemptToken` 与公开试卷 |
| `GET` | `/api/attempts/current` | 读取当前答卷草稿或已提交成绩（Bearer） |
| `PATCH` | `/api/attempts/current` | 保存草稿（Bearer；已提交返回 409） |
| `POST` | `/api/attempts/current/submit` | 交卷并即时返回成绩（Bearer；幂等） |

### 管理员（需要 `aurum_admin` 会话 Cookie；写请求校验 Origin）
| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/api/admin/login` | `{password}` 登录 |
| `POST` | `/api/admin/logout` | 退出并清除会话 |
| `GET` | `/api/admin/session` | 登录态 |
| `GET` | `/api/admin/overview` | 概览与统计 |
| `GET` | `/api/admin/bank` | 当前活动题库完整内容 |
| `GET` | `/api/admin/bank/export` | 导出 JSON |
| `GET` | `/api/admin/bank/template` | 下载带示例的 Excel 导入模板（.xlsx） |
| `POST` | `/api/admin/bank/import` | `{filename, contentBase64}` 导入 `.xlsx` / `.json`（DOCX 已停用） |
| `GET` / `POST` | `/api/admin/shares` | 链接列表 / 创建链接 |
| `PATCH` / `DELETE` | `/api/admin/shares/:id` | `{active}` 停用/启用 / 删除 |
| `GET` | `/api/admin/attempts?limit=1..500` | 成绩列表（含 `total` 总数） |
| `GET` | `/api/admin/attempts/export.csv` | 导出 CSV |
| `GET` | `/api/admin/attempts/:id` | 单份答卷详情与逐题解析 |

---

## 安全设计

- **管理员凭据**：`scrypt`（N=16384, r=8, p=1，随机 16 字节盐）哈希；初始密码只写入本地 `data/admin-initial-password.txt`；不存明文、不在日志中输出密码。
- **会话**：登录成功生成随机 token，Cookie `aurum_admin` 为 `HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=…`；数据库存 SHA-256；过期自动清理；`Secure` 在 HTTPS 或（公开地址为 HTTPS 且请求主机非本机回环）时启用。
- **Origin / CSRF**：`/api/admin` 非只读请求校验 `Origin`（同 Host 或 `PUBLIC_BASE_URL`），不匹配返回 403；SameSite=Strict 作为浏览器侧第二层保护。
- **答案隔离**：`toParticipantQuestion` 仅暴露题干、选项、分值、题型、评分提示；`GET current` 在未提交时只返回答案草稿；完整答案/解析/要点仅提交后返回或仅管理员可见。
- **防遍历/枚举**：分享 token 24 字节 base64url（约 144-bit），attemptToken 32 字节（约 256-bit）；无法通过数字 ID 读取他人答卷。
- **限流**：内存固定窗口。登录 20 次/15 分钟/IP；开始答题 300 次/10 分钟/(IP + 分享 token)；API 600 次/分钟，按答题凭证/管理员会话/匿名 IP 分桶。限流重启清零，适合单机小规模使用；公网大规模部署建议配合网关限流。
- **输入与输出**：Express JSON 限制 4 MB；导入文件 2 MB；字符串长度上限；参数化 SQL；HTML 全量 React 文本渲染（无 `dangerouslySetInnerHTML`）；CSP `default-src 'self'` 等。
- **安全响应头**：CSP、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Cross-Origin-Resource-Policy: same-origin`。
- **导出安全**：CSV 对 `= + - @ \t \r` 开头的单元格加前缀，防公式注入；文件名固定 ASCII。
- **数据建议**：`data/` 包含管理员哈希、题目快照、答卷人姓名与成绩；请限制本机目录权限并做好备份；不要提交到公开仓库。

更高阶部署（公网长期运行）建议：放在 Caddy/Nginx 后启用 HTTPS，正确设置 `TRUST_PROXY`，限制 `/admin` 来源，定期备份 SQLite；如果需要对外注册/多管理员/审计日志，应另行扩展身份体系。

---

## 测试与质量

```bash
npm test          # 19 项 Node 测试：评分引擎 9 + API/安全/导入/Excel 模板 10（无需浏览器）
npm run test:ui   # 11 项 SSR 渲染冒烟 + 27 项 happy-dom 交互断言
npm run build     # Vite 生产构建
npm audit --omit=dev
```

测试特点：

- 后端测试使用临时 SQLite 与随机端口，不接触 `data/` 真实数据；启动/清理自动完成。
- 全部测试使用**合成演示题库、合成 Excel 夹具与 Excel 模板**；不依赖、不包含任何用户原始题库。
- 测试覆盖：管理员认证/Origin/会话、快速与综合卷全流程、链接停用与过期生命周期、限时宽限与 `autoSubmitted`、导入校验与快照隔离、限流分桶、HTTPS Cookie、评分、答案净化、题目外发字段隔离、UI 键盘/ARIA/焦点/自动保存/倒计时/空时长校验等。
- `scripts/live-smoke.mjs` 可在服务启动并运行 `npm run demo:links` 后做真实 HTTP 端到端冒烟（本地或 HTTPS 隧道）。`--cleanup` 会清理它创建的“自动验收-流程测试”答卷。

更详细的质量、独立审计与验证记录见 [docs/QA_AND_AUDIT.md](docs/QA_AND_AUDIT.md)。

---

## 独立审计与整改摘要

本项目在交付前由两个不同厂商模型进行过独立代码审查（只读审计，随后由实现方整改并回归）：

- **安全与后端正确性审计**（Gemini）：5 项发现（Critical 1 / High 1 / Medium 1 / Low 2）。
  - 已修复：反代后限流分桶误伤（答题凭证/管理员会话独立桶、开始限流按 IP+分享 token、新增 `TRUST_PROXY`）；停用链接不再阻断进行中答卷；超时宽限由 2s 提升到 15s 并标记 `autoSubmitted`、成绩单提示；HTTPS 公网地址 Cookie 强制 Secure。
  - 暂缓（接受风险）：SQLite 同步查询在超大导出时的主线程开销；当前定位单机小规模，健康数据量下影响为毫秒级。
- **UI/UX、可访问性与前端 QA 审计**（Qwen）：34 项发现（P1 2 / P2 14 / P3 18）。
  - P1 全部修复：单选组 roving tabindex + 方向键/Home/End + A–D/1–4 选择且不与全局切题冲突；管理员会话过期不再静默回登录页。
  - P2 全部处理：删除/交卷/停用默认焦点安全、停用确认、时长留空明确报错、总数与截断提示、倒计时低余量横幅与读屏播报、切题焦点/播报、自动保存播报与失败横幅、tabs ARIA 与键盘、移动端答题卡抽屉焦点/Esc/滚动锁、占位符对比度、简答参考评分披露、`allowRetake` 文案诚实化、同名重复作答序号、停用文案。
  - P3：11 项已修、2 项部分、5 项暂缓（详见质量文档）。
- 复测回归中额外发现并修复：成绩单引用了未导入的 `Refresh` 图标，会导致开启“再测一次”的链接在成绩页运行时崩溃。

> 原始审计报告涉及私有交付环境中的真实题库元数据与部署截图，未随本公开仓库分发；本仓库仅保留脱敏后的审计摘要（见 [docs/QA_AND_AUDIT.md](docs/QA_AND_AUDIT.md)）。

---

## 目录结构

```text
test-bank/
├─ server/                     Express 后端
│  ├─ index.js                 启动与优雅关闭
│  ├─ app.js                   API、安全头、管理员认证、链接/答卷/导入路由
│  ├─ db.js                    node:sqlite 持久层
│  ├─ scoring.js               答案净化、评分、结果输出
│  ├─ bank.js                  题库校验规范化、种子加载
│  ├─ importer.js              JSON + Excel（.xlsx）导入解析
│  ├─ security.js              scrypt、token、Cookie、限流
│  ├─ bootstrap.js             首次启动种子/管理员密码
│  └─ config.js                环境配置
├─ src/                        React 19 前端
│  ├─ pages/Home.jsx           黑金首页
│  ├─ pages/Admin.jsx          管理台（登录/链接/题库/成绩）
│  ├─ pages/Share.jsx          分享落地/流程状态机/再测
│  ├─ QuizScreen.jsx           作答、自动保存、倒计时、答题卡
│  ├─ ResultScreen.jsx         成绩单
│  ├─ ReviewList.jsx           单选解析 / 简答要点复盘
│  ├─ components.jsx、icons.jsx、api.js、utils.js
│  └─ styles.css               设计变量与全部响应式样式
├─ seed/
│  ├─ bank.json                合成演示题库（62 道占位题，不来自任何真实题库）
├─ templates/
│  └─ test-bank-import-template.xlsx  带使用说明与示例的 Excel 导入模板
├─ public/favicon.svg
├─ scripts/
│  ├─ generate-demo-fixtures.py  生成合成演示题库/Excel 夹具/Excel 模板
│  ├─ create-demo-links.mjs      创建两条演示链接（幂等）
│  └─ live-smoke.mjs             对运行中服务做端到端 HTTP 冒烟
├─ tests/
│  ├─ api.test.js、scoring.test.js、helpers.js
│  ├─ render-smoke.mjs、dom-smoke.mjs
│  └─ fixtures/question-bank.xlsx  合成 62 题 Excel 测试夹具
├─ docs/
│  ├─ ARCHITECTURE.md、API.md、IMPORT_FORMAT.md、QA_AND_AUDIT.md
├─ data/                       运行时数据（被 .gitignore 忽略；不提交）
├─ artifacts/                  本地截图/冒烟报告（被 .gitignore 忽略）
├─ index.html、vite.config.js、package.json、package-lock.json
├─ .env.example、.gitignore、README.md
```

---

## 已知边界

- **定位**：内部培训、学习自测、轻量知识测评；不是高风险正式考试平台。
- **身份**：答题者只填姓名/昵称，无统一账号、无邮箱/手机验证；无法阻止换设备重复作答；`allowRetake=false` 只隐藏结果页再测入口，不强制一次。正式考核请结合人工复核/身份系统。
- **简答题**：规则型关键词参考评分，不是语义模型或人工评分；可能被关键词堆砌影响，仅用于即时学习反馈。界面已全程披露。
- **Excel 导入**：仅支持 `.xlsx`（Excel 2007+）或 JSON；旧版 `.docx` / `.xls` 已停用；`.xlsx` 需遵循模板表头（可添加行、删除示例行、调整题号/题量）；不支持宏工作簿 `.xlsm`，请另存为 `.xlsx`。
- **单机规模**：内存限流、同步 SQLite，适合小团队/单管理员；大规模并发或审计合规需求需升级存储、限流与身份系统。限流按进程内存计数，重启清零；多实例部署需外部共享限流。
- **UI 验证**：自动化 UI 测试基于 happy-dom 与 Vite SSR，另外有真实浏览器渲染截图验收记录，但仓库不含截图；不同浏览器/移动端真机需自行复核。
- **时间/时区**：时间戳以 UTC ISO 存储，浏览器按本地时区显示；管理员/答题者终端时区不同时显示会不同。
- **浏览器**：面向现代常青浏览器；无 IE 支持；部分新 CSS（如 `text-wrap: pretty`）会被旧浏览器优雅降级。

---

## 许可与致谢

- 本仓库暂未附开源许可证文件；默认由作者保留权利。如需公开复用、商用或二次分发，请先在 GitHub 添加合适的 LICENSE，并自行核对第三方依赖许可。
- 第三方依赖：Express（MIT）、React（MIT）、Vite（MIT）、`read-excel-file`（MIT）、`@fontsource-variable/noto-serif-sc` 与 `@fontsource-variable/manrope`（SIL OFL / 相应字体许可）、`node:sqlite`（Node.js 内置）、开发测试用 happy-dom（MIT）。生成模板/夹具的脚本使用 `openpyxl`（MIT，仅开发期可选）。
- 界面设计、后端与评分实现为原创；调研过 SurveyKing、Questra、quiz-portal 等开源项目的功能与思路，但未复制其代码。
- 感谢所有独立审计、测试与反馈让这个项目更稳。

---

**测试题库 · TEST BANK** — 把题目导入自己的电脑，把链接发给该答的人，让分数即刻回响。
