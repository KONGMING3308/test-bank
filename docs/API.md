# API 参考

- 基础地址：`http://127.0.0.1:8787`（或你的部署域名）
- 请求/响应均为 JSON（CSV/JSON 导出除外），UTF-8。
- 所有 `/api` 响应带 `Cache-Control: no-store`。
- 错误统一为 `{ "code": "ERROR_CODE", "message": "中文可读信息" }`；常见状态码：400 参数/格式错误、401 未认证/凭证无效、403 Origin 不匹配、404 不存在、409 业务冲突、410 链接停用/过期、429 限流。
- 管理员写请求需带 `Origin`（与请求 Host 或 `PUBLIC_BASE_URL` 同源）；浏览器会自动附带 Cookie，脚本调用请自行携带 `Cookie: aurum_admin=...`。
- 答题接口需带 `Authorization: Bearer <attemptToken>`。

## 1. 健康与公开信息

### `GET /api/health`
```json
{"ok":true,"name":"aurum-quiz","time":"2026-12-30T00:00:00.000Z"}
```
`name` 为内部标识；不影响品牌显示。可用于探活与反代健康检查。

### `GET /api/public/overview`
```json
{
  "hasBank": true,
  "title": "示例题库（通用演示数据）",
  "subtitle": "内置合成示例，仅用于功能演示与测试，不代表任何真实考试内容",
  "code": "DEMO",
  "revision": "1.0",
  "questionCount": 62,
  "totalScore": 220,
  "singleCount": 50,
  "shortCount": 12,
  "sectionCount": 4
}
```
无活动题库时返回 `{"hasBank":false}`。不含任何题目、答案或解析。

### `GET /api/share/:token`
成功 200：
```json
{
  "share": {
    "title": "示例题库 · 综合测评",
    "description": "共 62 道合成示例题……",
    "preset": "full",
    "questionCount": 62,
    "totalScore": 220,
    "durationMinutes": 45,
    "allowRetake": true,
    "expiresAt": "2027-01-29T00:00:00.000Z",
    "hasShort": true,
    "singleCount": 50,
    "shortCount": 12
  }
}
```
错误：404 `SHARE_NOT_FOUND`；410 `SHARE_DISABLED`（`active=false`）或 `SHARE_EXPIRED`。不返回题目列表、答案、解析。

### `POST /api/share/:token/attempts`
请求体：`{"name": "张三"}`（去首尾空白后 1–40 个字符，去除 ASCII 控制字符）。

成功 201：
```json
{
  "attemptToken": "随机 base64url（约 43 字符）",
  "attempt": {
    "id": 1,
    "name": "张三",
    "status": "in_progress",
    "startedAt": "2026-12-30T00:00:00.000Z",
    "deadlineAt": "2026-12-30T00:45:00.000Z",
    "submittedAt": null,
    "lastSavedAt": null,
    "remainingSeconds": 2700,
    "serverNow": "2026-12-30T00:00:00.000Z"
  },
  "exam": {
    "title": "示例题库 · 综合测评",
    "preset": "full",
    "questionCount": 62,
    "totalScore": 220,
    "durationMinutes": 45,
    "allowRetake": true,
    "hasShort": true,
    "singleCount": 50,
    "shortCount": 12,
    "questions": [
      {
        "id": "mc-01",
        "number": 1,
        "type": "single",
        "section": "基础示例",
        "stem": "示例单选题 01：……",
        "score": 2,
        "options": [{"key":"A","text":"示例选项 A（……）"}]
      },
      {
        "id": "sa-01",
        "number": 51,
        "type": "short",
        "section": "简答题",
        "stem": "示例简答题 01：……",
        "score": 10,
        "gradingNote": "按知识要点参考评分，仅用于学习反馈，不替代人工阅卷。"
      }
    ]
  }
}
```
错误：400 `INVALID_NAME`；404/410 链接不可用；429 频繁。

> `attemptToken` 只在这里返回一次；请保存在当前标签页的 `sessionStorage`。公开试卷中不包含正确答案/解析/参考要点/评分规则。

## 2. 答题接口（Bearer）

### `GET /api/attempts/current`
- `in_progress` 且未超宽限：`{attempt, exam, answers}`（`answers` 为已保存草稿；`exam` 同公开结构）。
- 已提交：`{attempt, exam, result}`（`result` 为完整评分结果，含 review）。
- 超过 deadline+15s 的进行中答卷：自动按已保存草稿结算，返回 `result` 与 `attempt(status=submitted)`；`result.autoSubmitted=true`。
- 401 `ATTEMPT_UNAUTHORIZED`：缺失/无效 token、链接被删除。

### `PATCH /api/attempts/current`
请求：`{"answers": {"mc-01":"A","sa-01":"文字……"}}`
成功 200：`{"ok":true,"savedAt":"…"}`。
- 已提交：409 `ALREADY_SUBMITTED`。
- 超过宽限：自动结算，409 `ATTEMPT_EXPIRED`。
- 非法 payload：400 `INVALID_ANSWERS`。
- 未知题号会被忽略；未授权的题号不写入；简答截断至 3000 字（校验先拒绝 >3000 的提交）。

### `POST /api/attempts/current/submit`
请求：同上（也可传空对象/缺省）。成功 200：
```json
{
  "result": {
    "totalScore": 220.0,
    "maxScore": 220,
    "percent": 100,
    "objectiveScore": 100,
    "objectiveMax": 100,
    "objectiveCorrect": 50,
    "objectiveCount": 50,
    "shortScore": 120,
    "shortMax": 120,
    "answeredCount": 62,
    "unansweredCount": 0,
    "questionCount": 62,
    "review": [
      {
        "questionId": "mc-01",
        "number": 1,
        "type": "single",
        "section": "基础示例",
        "stem": "……",
        "options": [{"key":"A","text":"……"}],
        "yourAnswer": "A",
        "correctAnswer": "A",
        "isCorrect": true,
        "answered": true,
        "score": 2,
        "maxScore": 2,
        "explanation": "……",
        "sourcePage": "第1页（示例）"
      },
      {
        "questionId": "sa-01",
        "number": 51,
        "type": "short",
        "section": "简答题",
        "stem": "……",
        "yourAnswer": "……",
        "referenceAnswer": ["……"],
        "score": 10,
        "maxScore": 10,
        "answered": true,
        "hitGroups": ["写出「示例要点甲」"],
        "missedGroups": [],
        "gradingNote": "……",
        "sourcePage": "第10页（示例）"
      }
    ]
  },
  "attempt": {"id":1,"status":"submitted","submittedAt":"…"}
}
```
- 重复提交幂等：返回已保存的同一 result。
- 超过宽限：以已保存草稿结算，`result.autoSubmitted=true`；新提交答案不被采纳。
- 仍限时但宽限内：接受本次答案并结算，不设 `autoSubmitted`。
- 401/404/429 同上。

## 3. 管理员认证

Cookie 名：`aurum_admin`（`HttpOnly; SameSite=Strict; Path=/api/admin`；HTTPS/公开 HTTPS 地址下加 `Secure`；`Max-Age` 12 小时）。

### `POST /api/admin/login`
请求：`{"password":"…"}`（长度 ≤200）。成功 200：`{"authenticated":true}` + `Set-Cookie`。
错误：400 `BAD_PASSWORD_INPUT`；401 `INVALID_CREDENTIALS`；403 `ORIGIN_NOT_ALLOWED`；429 `TOO_MANY_REQUESTS`。

### `POST /api/admin/logout`
清除会话并返回 `{"authenticated":false}`（会话不存在也安全返回）。

### `GET /api/admin/session`
返回 `{authenticated:true/false, publicBaseUrl?: "https://…"}`。

## 4. 管理接口（需管理员 Cookie）

| 方法 | 路径 | 说明 / 请求 / 响应 |
|---|---|---|
| GET | `/api/admin/overview` | `{bank:{questionCount,totalScore,singleCount,shortCount,meta:{…}}, stats:{banks,shares,activeShares,attempts,submitted,averagePercent}}`；`averagePercent` 为已提交答卷平均得分率（无提交为 null） |
| GET | `/api/admin/bank` | `{id, importedAt, bank:{schemaVersion,meta,questions:[…全部含答案/解析/评分要点]}}` |
| GET | `/api/admin/bank/export` | 附件 `test-bank.json`，UTF-8 JSON 当前题库 |
| GET | `/api/admin/bank/template` | 下载 Excel 导入模板（`test-bank-import-template.xlsx`，带使用说明与示例；浏览器文件名 `测试题库_Excel导入模板.xlsx`）；需要管理员会话；不存在 404 `TEMPLATE_NOT_FOUND` |
| POST | `/api/admin/bank/import` | `{filename:"xxx.xlsx"|"xxx.json", contentBase64:"…"}`；`.docx`/`.xls` 已停用并返回 400；成功 200 `{id, bank:{…摘要}, message}`；错误 400 `BANK_INVALID` / 401 / 429 |
| GET | `/api/admin/shares` | `{shares:[ShareView…]}`；`ShareView` 含 `id,token,label,description,preset,questionCount,totalScore,durationMinutes,allowRetake,active,expired,status,createdAt,expiresAt,attemptsCount,submittedCount,url` |
| POST | `/api/admin/shares` | `{preset:"full"|"mcq"|"quick", title, description?, durationMinutes?, allowRetake?, expiresInDays?}`；成功 201 `{share}`；`title` 1–80；`description` ≤500；`durationMinutes` 0–480 整数（缺省取预设默认）；`expiresInDays` 0–365 整数（0=长期，缺省 7）；无活动题库 409 `NO_BANK` |
| PATCH | `/api/admin/shares/:id` | `{active:boolean}`；启用/停用；返回 `{share}` |
| DELETE | `/api/admin/shares/:id` | 永久删除链接及其答卷（级联）；返回 `{ok:true, deletedAttempts}`（以实际响应为准） |
| GET | `/api/admin/attempts?limit=1..500` | `{attempts:[AttemptSummary…], total: 已提交总数}`；摘要含 `id,name,shareId,shareLabel,startedAt,submittedAt,durationSeconds,totalScore,maxScore,percent,objectiveScore,objectiveMax,objectiveCorrect,objectiveCount,shortScore,shortMax,answeredCount,unansweredCount,questionCount`；`limit` 缺省 100 |
| GET | `/api/admin/attempts/export.csv` | 附件 `test-bank-attempts.csv`，UTF-8 BOM；14 列；最多 10000 条；防公式注入 |
| GET | `/api/admin/attempts/:id` | `{attempt:{id,name,shareId,shareLabel,startedAt,submittedAt,durationSeconds}, summary, result:{...完整review}}`；不存在或未提交 404 |

管理员写操作（POST/PATCH/DELETE）需要正确的同源 `Origin`；缺少 `Origin` 的脚本客户端可通过（此时依赖 SameSite Cookie 防护），但浏览器跨站请求会被拒绝。返回 401 `ADMIN_UNAUTHORIZED` 时前端应回到登录页并提示会话过期。

## 5. 导出文件

- **Excel 导入模板**：`GET /api/admin/bank/template` → `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`；`Content-Disposition` 同时给出 `filename*=UTF-8''…`（`测试题库_Excel导入模板.xlsx`）与 ASCII 回退 `test-bank-import-template.xlsx`。模板文件固定在 `templates/test-bank-import-template.xlsx`。
- **题库 JSON**：`Content-Disposition: attachment; filename="test-bank.json"`，可直接作为导入模板修改。
- **成绩 CSV**：`Content-Disposition: attachment; filename="test-bank-attempts.csv"`，列：
  1. 答卷编号
  2. 姓名
  3. 答题链接
  4. 提交时间
  5. 用时（秒）
  6. 总分
  7. 满分
  8. 得分率（%）
  9. 单选得分
  10. 单选满分
  11. 单选正确数
  12. 单选总数
  13. 简答参考分
  14. 简答满分

## 6. 限流与错误码

| 作用域 | 默认窗口/上限 | 分桶 |
|---|---|---|
| 登录 `POST /api/admin/login` | 15 分钟 / 20 次 | `req.ip`（受 `TRUST_PROXY` 影响） |
| 开始答题 `POST /api/share/:token/attempts` | 10 分钟 / 300 次 | `req.ip` + 分享 token 哈希 |
| `/api/*` 全局 | 60 秒 / 600 次 | 有答题 Bearer → `attempt:<ha256>`；有管理员 Cookie → `admin:<sha256>`；否则 `ip:<req.ip>` |

限流响应：429 `{code:"TOO_MANY_REQUESTS", message:"…"}`，头含 `Retry-After`、`X-RateLimit-Limit/Remaining`；进程重启计数清零；内存桶上限约 5000，会清理过期桶。可通过 `createApp({config:{rateLimits:{apiMax,startMax}}})` 在测试中覆写（生产不暴露环境变量）。

常见错误码：`ORIGIN_NOT_ALLOWED`、`INVALID_CREDENTIALS`、`ADMIN_UNAUTHORIZED`、`NO_BANK`、`INVALID_PRESET`、`INVALID_TITLE`、`INVALID_DESCRIPTION`、`INVALID_DURATION`、`INVALID_EXPIRY`、`INVALID_LINK_NAME`（具体以服务端代码为准）、`SHARE_NOT_FOUND`、`SHARE_DISABLED`、`SHARE_EXPIRED`、`INVALID_NAME`、`ATTEMPT_UNAUTHORIZED`、`ALREADY_SUBMITTED`、`ATTEMPT_EXPIRED`、`INVALID_ANSWERS`、`BANK_INVALID`、`API_NOT_FOUND`。
