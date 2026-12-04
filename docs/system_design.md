# 剧集聚合（drama_hub）系统架构设计与任务分解

> 本文档只覆盖 **P0（MVP，2–4 周可演示）**，面向编程基础有限的新手，原则是「先能跑、再好看」。不重复 PRD 中的产品分析，不展开 P1/P2 的详细设计。
>
> 配套文件：类图 `docs/class-diagram.mermaid`、时序图 `docs/sequence-diagram.mermaid`（本文内也内联了同一份图，便于直接在 Markdown 预览中查看）。

---

# Part A：系统设计

## 1. 实现方案与框架选型

### 1.1 四个必须想清楚的技术难点

| 难点 | 说明 | 对选型的约束 |
|---|---|---|
| **① 浏览器跨域（CORS）** | 规则搜索要去「用户自己填的站点」抓 HTML。纯前端 `fetch` 会被浏览器 CORS 策略拦截，**这是致命问题**。 | 必须有一个「本地后端」代替浏览器去抓取，否则核心搜索根本跑不通。 |
| **② 规则解析要新手能写** | Kazumi 用 XPath，但 XPath 语法对新手偏难、中文资料少。 | 用 **CSS 选择器 + `@属性`** 的简化语法（如 `h3 a@href`），配 `cheerio` 解析，学习成本最低。 |
| **③ 播放能力** | 首版只需直链 mp4 能播 + 记住进度；m3u8/字幕/弹幕都放 P1。 | 原生 `<video>` 标签即可，零依赖先跑通。 |
| **④ 环境搭建要轻** | 大一新生、英语弱，复杂 SDK（Android Studio / Flutter SDK）会卡在第一步。 | 优先「一条命令启动、浏览器打开」的方案。 |

### 1.2 候选方案对比

| 方案 | 学习曲线 | 中文资料 | 2–4 周可行性 | 后续跨平台 | 播放器能力 | 新手友好 |
|---|---|---|---|---|---|---|
| **A. Flutter + Dart**（Kazumi 同款） | 陡：新语言 Dart + Widget 树 | 中，偏少、多英文 | 中偏低：SDK/模拟器搭建重 | **强**：一套码多端 | **强**：media_kit / video_player | ★★ |
| **B. 纯前端 Web + 本地存储（无后端）** | 平缓 | **非常多** | 高 | 中：可做 PWA | 中：HTML5 video | ★★★★ 但**有致命缺陷**：CORS 拦截抓取，搜索无法真实工作，只能演示假数据 |
| **C. Python 桌面（PyQt / Tkinter）** | Python 易、GUI 代码繁琐 | 多 | 中：GUI 繁琐、打包 exe 痛苦 | 弱 | 弱：需外接 VLC | ★★☆ |
| **D. Web 前端 + Node 极简本地后端**（**推荐**） | **平缓**：全程 JavaScript 一门语言 | **非常多** | **高**：`npm run dev` 一条命令 | 中→强：后期 Tauri/Electron 打包桌面、Capacitor 上 Android | 中→强：HTML5 video，P1 加 hls.js | **★★★★★** |

### 1.3 推荐方案：D（Vite + React + Node/Express + cheerio + localStorage）

**为什么最适合新手（逐条对应约束）：**

1. **一门语言走到底**：前端、后端、规则解析全是 JavaScript，不用同时学 Dart/Python + JS。
2. **本地后端解决 CORS**：Node/Express 在用户电脑本地跑，由它去抓页面、解析、把 JSON 吐给前端——这是「规则驱动搜索」能真实跑起来的关键，纯前端方案做不到。
3. **一条命令演示**：`npm install && npm run dev` 同时起前后端，浏览器打开即见成品，符合「先能跑」。
4. **中文资料海量**：React 中文文档、Express 中文网、阮一峰 ES6、掘金/哔哩哔哩教程，英语弱也不怕。
5. **扩展路径清晰**：桌面端用 Tauri/Electron 复用 React 代码（低成本）；Android 用 Capacitor 或日后换 Flutter（较高成本，MVP 不做）。

**架构模式**：前端 MVC 轻量分层（页面 = View，services = Controller/Model，storage = Model）；后端极简三层（路由 → Parser → Fetcher）。不引入 Redux 等重状态库，用 React 自带 `useState/useEffect` 即可。

**与 Kazumi 的关系（合规）**：只借鉴「规则驱动、不内置片源、剧→季→集导航、进度记忆」等**设计思路**，不复制其 Dart/Flutter 源码，因此不继承 GPL-3.0 传染。若日后直接引用 Kazumi 代码，须遵守 GPL-3.0 并保持开源。

### 1.4 首发平台选择：请用户拍板（默认建议：Windows 桌面浏览器）

| 首发目标 | 做法 | 切换成本 | 对后续扩展的影响 |
|---|---|---|---|
| **Windows 桌面浏览器（Chrome/Edge）← 默认建议** | 无需安装，浏览器直接打开 `localhost` | — | 最易演示、调试最直观；后续打包桌面最便宜 |
| Windows 桌面原生 App | 在现有 React 外套件 **Tauri**（推荐）或 Electron | **低**：复用全部前端代码，仅加壳 | 完全复用 MVP 成果，P1/P2 再做即可 |
| Android App | Web+Node 方案里 Node 后端跑不到 Android 上 | **高**：需 Capacitor 改造（+ 解析服务上云），或换 Flutter 重做 | 若首版就定 Android，建议直接改选方案 A（Flutter），但 2–4 周风险明显上升 |

**结论**：MVP 阶段在 **Windows 浏览器** 跑通；桌面原生与 Android 都留到 P1/P2，且桌面原生切换成本很低。

---

## 2. 文件列表与相对路径

推荐方案从零开始的完整文件树（共 23 个关键文件 + 3 个文档）：

```
drama_hub/
├── README.md                        # 中文：一键运行步骤、免责声明、如何写自己的规则
├── package.json                     # 依赖声明与 dev/build/start 脚本（前后端一起起）
├── index.html                       # Vite 前端入口 HTML
├── vite.config.js                   # Vite 配置 + /api 代理到本地后端
├── server/
│   ├── index.js                     # Express 入口：/api/health、/api/search、/api/detail、/api/play
│   ├── fetcher.js                   # HTTP 抓取：设置 UA、超时、失败重试一次
│   └── parser.js                    # cheerio 解析：按规则选择器提取剧/季/集/播放直链
├── src/
│   ├── main.jsx                     # React 挂载入口
│   ├── App.jsx                      # 路由与整体布局（底部导航 + 页面容器）
│   ├── styles.css                   # 全局样式，简单响应式，优先「能看」
│   ├── api/
│   │   └── client.js                # 封装 fetch 调用后端，统一解析 {code,data,message}
│   ├── services/
│   │   ├── storage.js               # localStorage 读写封装（JSON 序列化/容错）
│   │   ├── ruleService.js           # 规则导入、校验、启用/停用、删除、列表
│   │   ├── contentService.js        # 搜索、详情、播放源解析（组合 ApiClient + 规则）
│   │   └── progressService.js       # 观看进度、观看历史、追剧标记的存取
│   ├── models/
│   │   └── schemas.js               # 各实体默认字段、常量、简单校验函数
│   ├── data/
│   │   └── sampleRule.json          # 内置示例规则（占位域名，不含任何真实站点）
│   ├── components/
│   │   ├── DramaCard.jsx            # 剧集卡片：封面/标题/更新状态/进度条
│   │   └── BottomNav.jsx            # 底部导航：首页、规则、设置
│   └── pages/
│       ├── HomePage.jsx             # 首页：搜索框、剧集卡片、空状态引导
│       ├── DetailPage.jsx           # 详情页：季 Tab、分集列表、「我在追」
│       ├── PlayerPage.jsx           # 播放器页：<video>、进度条、上一集/下一集
│       ├── RulesPage.jsx            # 规则管理：导入/开关/删除/合规提示
│       └── SettingsPage.jsx         # 设置：播放记忆开关、免责声明
└── docs/
    ├── system_design.md             # 本文档
    ├── class-diagram.mermaid        # 类图源文件
    └── sequence-diagram.mermaid     # 时序图源文件
```

**建目录小提示**：新手可先建 `drama_hub` 文件夹，进入后再建 `server/`、`src/` 及其子目录；`docs/` 由本设计文档自动占用。

---

## 3. 数据结构与接口

### 3.1 核心实体字段

| 实体 | 字段（类型） | 说明 |
|---|---|---|
| **Rule**（规则） | `id:string`, `name:string`, `siteUrl:string`, `enabled:boolean`, `selectors:Selectors`, `createdAt:string` | 由用户导入，**应用不内置任何站点** |
| **Selectors** | `search:SearchSelector`, `detail:DetailSelector`, `play:PlaySelector` | 一组 CSS 选择器 |
| **SearchSelector** | `urlTemplate`, `list`, `title`, `link`, `cover`, `year`, `region`, `version` | `urlTemplate` 支持 `{site}`/`{keyword}` 占位符 |
| **DetailSelector** | `seasons`, `seasonTitle`, `episodes`, `episodeTitle`, `episodeLink` | 剧→季→集三级 |
| **PlaySelector** | `videoSrc` | 播放页里真实视频地址 |
| **Drama**（剧） | `id`, `title`, `year:number`, `region`, `version`, `coverUrl`, `detailUrl`, `updateStatus`, `following:boolean`, `seasons:Season[]` | `year/region/version` 用于**同名剧消歧** |
| **Season**（季） | `index:number`, `title`, `episodes:Episode[]` | |
| **Episode**（集） | `index:number`, `title`, `detailUrl`, `playUrl` | `playUrl` 由播放源解析得到 |
| **WatchProgress**（进度） | `key`（`dramaId:季:集`）, `dramaId`, `season`, `episode`, `positionSeconds`, `durationSeconds`, `updatedAt` | **精确到「第几季第几集第几分钟」** |
| **History**（历史） | `dramaId`, `title`, `coverUrl`, `season`, `episode`, `watchedAt` | 由 WatchProgress 汇总的最近观看 |
| **AppSettings** | `rememberProgress:boolean`, `showDisclaimer:boolean`, `theme` | 首版仅本地存储 |

### 3.2 类图（与 `docs/class-diagram.mermaid` 一致）

```mermaid
classDiagram
    class Rule {
        +string id
        +string name
        +string siteUrl
        +boolean enabled
        +Selectors selectors
        +string createdAt
        +validate() Result
    }
    class Selectors {
        +SearchSelector search
        +DetailSelector detail
        +PlaySelector play
    }
    class Drama {
        +string id
        +string title
        +number year
        +string region
        +string version
        +string coverUrl
        +string detailUrl
        +string updateStatus
        +boolean following
        +List~Season~ seasons
    }
    class Season {
        +number index
        +string title
        +List~Episode~ episodes
    }
    class Episode {
        +number index
        +string title
        +string detailUrl
        +string playUrl
    }
    class WatchProgress {
        +string key
        +string dramaId
        +number season
        +number episode
        +number positionSeconds
        +number durationSeconds
        +string updatedAt
    }
    class History {
        +string dramaId
        +string title
        +string coverUrl
        +number season
        +number episode
        +string watchedAt
    }
    class AppSettings {
        +boolean rememberProgress
        +boolean showDisclaimer
        +string theme
    }
    class RuleService {
        +importFromJson(text) Rule
        +list() List~Rule~
        +toggle(id) void
        +remove(id) void
        +validate(rule) Result
    }
    class ContentService {
        +search(keyword, rules) Promise
        +getDetail(drama, rule) Promise~Drama~
        +resolvePlayUrl(episode, rule) Promise~string~
    }
    class ProgressService {
        +save(progress) void
        +get(key) WatchProgress
        +listRecent() List~History~
        +markFollowing(dramaId) void
    }
    class Storage {
        +get(key, fallback) any
        +set(key, value) void
        +remove(key) void
    }
    class ApiClient {
        +get(path, params) Promise~ApiResponse~
    }
    class ServerRoutes {
        +search(q, rule) ApiResponse
        +detail(url, rule) ApiResponse
        +play(url, rule) ApiResponse
        +health() ApiResponse
    }
    class Parser {
        +parseSearch(html, rule) List~Drama~
        +parseDetail(html, rule) List~Season~
        +parsePlay(html, rule) string
    }
    class Fetcher {
        +get(url) Promise~string~
    }
    class ApiResponse {
        +number code
        +any data
        +string message
    }
    Rule "1" *-- "1" Selectors
    Drama "1" *-- "0..*" Season
    Season "1" *-- "0..*" Episode
    WatchProgress ..> Episode : 按 季:集 定位
    History ..> Drama : 指向最近观看
    RuleService ..> Rule : 增删改查
    RuleService ..> Storage
    ProgressService ..> Storage
    ProgressService ..> WatchProgress
    ProgressService ..> History
    ContentService ..> Rule : 读取启用规则
    ContentService ..> ApiClient
    ContentService ..> Drama : 返回结果
    ApiClient ..> ServerRoutes : HTTP
    ServerRoutes ..> Parser
    ServerRoutes ..> ApiResponse
    Parser ..> Fetcher
    Parser ..> Rule : 依据选择器
```

### 3.3 规则文件示例（`src/data/sampleRule.json`）

> **占位域名 `example.com`，只是给用户照着改的格式模板；应用内绝不内置真实站点。**

```json
{
  "id": "rule_demo",
  "name": "示例规则（请改成你自己的站点）",
  "siteUrl": "https://example.com",
  "enabled": true,
  "selectors": {
    "search": {
      "urlTemplate": "{site}/search?q={keyword}",
      "list": ".result-item",
      "title": "h3 a",
      "link": "h3 a@href",
      "cover": "img@src",
      "year": ".meta .year",
      "region": ".meta .region",
      "version": ".meta .version"
    },
    "detail": {
      "seasons": ".season-tab",
      "seasonTitle": "text",
      "episodes": ".episode-item",
      "episodeTitle": "a@text",
      "episodeLink": "a@href"
    },
    "play": {
      "videoSrc": "video@src"
    }
  },
  "createdAt": "2026-01-01T00:00:00Z"
}
```

**简化语法约定**：`"CSS选择器"` 取元素文本；`"CSS选择器@属性名"` 取属性值（`@href`/`@src` 常用）；特殊值 `"text"` 表示取当前元素文本。`Parser` 统一解释这套语法，用户不用学 XPath。

### 3.4 核心接口 / 服务方法签名

| 层 | 方法 | 说明 |
|---|---|---|
| RuleService | `importFromJson(text): Rule` | 校验并导入规则，返回带 `id` 的 Rule |
| | `list(): Rule[]` | 读取全部规则 |
| | `toggle(id): void` | 启用/停用 |
| | `remove(id): void` | 删除 |
| | `validate(rule): {ok:boolean, msg:string}` | 必填字段校验 |
| ContentService | `search(keyword, rules): Promise<Drama[]>` | 并发调用每条启用规则，合并结果 |
| | `getDetail(drama, rule): Promise<Drama>` | 解析季/集并回填 |
| | `resolvePlayUrl(episode, rule): Promise<string>` | 解析可播视频直链 |
| ProgressService | `save(p: WatchProgress): void` | 按 `key` 存进度 |
| | `get(key): WatchProgress` | 读某集进度 |
| | `listRecent(): History[]` | 最近观看（按 `watchedAt` 倒序） |
| | `markFollowing(dramaId): void` | 标记「我在追」 |
| ApiClient | `get(path, params): Promise<ApiResponse>` | 统一调用后端 |
| ServerRoutes | `GET /api/health` | 健康检查 |
| | `GET /api/search?q=&rule=<json>` | 抓搜索页并解析 |
| | `GET /api/detail?url=&rule=<json>` | 抓详情页并解析 |
| | `GET /api/play?url=&rule=<json>` | 抓播放页并返回直链 |
| Parser | `parseSearch / parseDetail / parsePlay(html, rule)` | cheerio 解析 |
| Fetcher | `get(url): Promise<string>` | 抓取 HTML（UA、10s 超时、失败重试一次） |

**统一响应格式**：`{ "code": 0, "data": ..., "message": "正常" }`；`code !== 0` 表示失败，`message` 必须是**中文**提示。

---

## 4. 程序调用流程

**主链路：导入规则 → 搜索 → 详情 → 播放 → 退出记录进度 → 首页续看**（与 `docs/sequence-diagram.mermaid` 一致）

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant RP as 规则管理页
    participant RS as RuleService
    participant ST as Storage
    participant HP as 首页
    participant CS as ContentService
    participant AC as ApiClient
    participant SRV as 后端
    participant PS as Parser
    participant GS as ProgressService
    participant DP as 详情页
    participant PL as 播放器页

    Note over U,RP: 1) 导入规则（不内置站点）
    U->>RP: 粘贴示例规则 JSON
    RP->>RS: importFromJson(text)
    RS->>RS: validate()
    alt 校验失败
        RS-->>RP: {ok:false, msg:中文错误}
        RP-->>U: 显示错误，不保存
    else 校验通过
        RS->>ST: set("drama_hub:rules", rules)
        RP-->>U: 显示「已导入 1 条规则」
    end

    Note over U,HP: 2) 搜索
    U->>HP: 输入剧名搜索
    HP->>CS: search(keyword, enabledRules)
    loop 每条启用规则（最多 5 条）
        CS->>AC: GET /api/search
        AC->>SRV: HTTP
        SRV->>SRV: Fetcher 抓取 + Parser.parseSearch
        SRV-->>AC: {code:0, data:Drama[]}
        AC-->>CS: ApiResponse
    end
    CS-->>HP: 合并后的 Drama[]
    alt 无结果
        HP-->>U: 「没有找到相关剧集，请检查规则」
    else 有结果
        HP-->>U: 剧集卡片（年份/地区/版本）
    end

    Note over U,DP: 3) 详情（剧→季→集）
    U->>HP: 点击某剧
    HP->>DP: /detail/:id
    DP->>CS: getDetail(drama, rule)
    CS->>AC: GET /api/detail
    AC->>SRV: HTTP
    SRV->>SRV: Fetcher 抓取 + Parser.parseDetail
    SRV-->>AC: {code:0, data:Season[]}
    AC-->>CS: ApiResponse
    CS-->>DP: Drama(含 seasons)
    DP-->>U: 季 Tab + 分集列表 +「我在追」

    Note over U,PL: 4) 播放
    U->>DP: 点「我在追」并点某集
    DP->>GS: markFollowing(dramaId)
    DP->>PL: /play/:dramaId/:s/:e
    PL->>CS: resolvePlayUrl(episode, rule)
    CS->>AC: GET /api/play
    AC->>SRV: HTTP
    SRV->>SRV: Fetcher 抓取 + Parser.parsePlay
    SRV-->>AC: {code:0, data:playUrl}
    AC-->>CS: ApiResponse
    CS-->>PL: playUrl
    PL->>PL: video 播放，定时器记录位置

    Note over U,HP: 5) 退出记录进度 → 首页续看
    U->>PL: 返回/关闭
    PL->>GS: save(WatchProgress{key:dramaId:s:e, positionSeconds})
    GS->>ST: set progress / history
    GS-->>PL: 已保存（rememberProgress=false 则跳过）
    U->>HP: 回首页
    HP->>GS: listRecent() + get(key)
    GS-->>HP: History[] + WatchProgress
    HP-->>U: 「继续观看」卡片，点击回到该集该分钟
```

---

## 5. 待明确事项（请用户拍板；每项已给默认建议与切换成本）

| 事项 | 默认建议 | 理由 | 切换成本 |
|---|---|---|---|
| **首发平台** | Windows 桌面浏览器（Chrome/Edge） | 零安装、最好演示 | 改 Windows 桌面原生：**低**（Tauri 壳）；改 Android：**高**（Capacitor 改造或 Flutter 重做） |
| **规则语法** | CSS 选择器 + `@属性`（cheerio） | 比 XPath 好学，中文资料多 | 改 XPath：**中**（换解析库 + 规则格式） |
| **规则来源** | 本地 JSON 文件 + 手工导入；无在线仓库 | 简单、合规、无后端依赖 | 加在线仓库：**中**（P1 再做） |
| **视频源形态** | P0 直链 mp4；m3u8 用 hls.js（P1） | 最少依赖先跑通 | 加 m3u8：**低**（加一个库） |
| **存储** | 浏览器 localStorage（JSON） | 零配置、够用 | 换 IndexedDB：**中**（用 `idb`） |
| **播放内核** | 原生 `<video>` | 零依赖 | 换 video.js：**中**（功能更强但更重） |
| **弹幕 / 字幕轨 / 云同步 / 超分 / 下载** | P1/P2 再做 | 控制范围，先保证 P0 可演示 | — |

> 除「首发平台」外，其余项均按默认建议设计即可，不影响 P0 开发；用户若改平台，请尽早告知以便调整第 1、2 节。

---

# Part B：任务分解

## 6. 依赖包清单

**前端（`dependencies` / `devDependencies`）**

| 包 | 用途 | 何时加 |
|---|---|---|
| `react`, `react-dom` | UI 框架 | **P0 必需** |
| `react-router-dom` | 页面路由（首页/详情/播放/规则/设置） | **P0 必需** |
| `vite`, `@vitejs/plugin-react` | 开发服务器与构建，热更新 | **P0 必需** |
| `concurrently` | 一条 `npm run dev` 同时起前后端 | **P0 必需** |
| （原生 CSS，不引 UI 库） | 降低新手负担 | P0 用 `styles.css` 即可 |
| `antd` 或 `@mui/material` | 组件库，界面更好看 | P1 可选 |
| `hls.js` | 播放 m3u8 直播/点播 | P1 加 |
| `video.js` | 播放器增强（倍速/字幕） | P1/P2 可选 |
| `idb` | IndexedDB 封装，存大量历史 | P1 加 |

**后端（`server/` 单独 `dependencies`，或放同一 `package.json`）**

| 包 | 用途 | 何时加 |
|---|---|---|
| `express` | 本地 HTTP 服务与路由 | **P0 必需** |
| `cheerio` | 用 CSS 选择器解析 HTML（核心） | **P0 必需** |
| `axios`（或 Node 内置 `fetch`） | 抓页面，设 UA/超时 | **P0 必需** |
| `cors` | 开发期允许前端跨域访问 | **P0 必需** |
| `nodemon` | 后端改代码自动重启（开发用） | P0 可选 |

> 建议把前后端放在**同一个 `package.json`**，用 `concurrently` 起两个进程，新手只需记一条命令。安装命令示例：`npm i react react-dom react-router-dom express cheerio axios cors && npm i -D vite @vitejs/plugin-react concurrently`。

---

## 7. 任务列表（按依赖顺序，覆盖 M0 / M1 / M2）

> 共 5 个任务（T0–T4）。每个任务都给出「做完能跑/能看到什么」的验收标准，新手一次只做一个任务。

### T0 — 项目基础设施 + 后端骨架 【前置】

- **涉及文件**：`package.json`、`index.html`、`vite.config.js`、`src/main.jsx`、`src/App.jsx`、`src/styles.css`、`server/index.js`、`README.md`
- **依赖任务**：无
- **做法要点**：装依赖；配 `concurrently` 让 `npm run dev` 同时起 Vite(5173) 和 Express(3000)；Vite 把 `/api` 代理到 3000；Express 先只实现 `/api/health` 返回 `{code:0,data:"ok",message:"正常"}`；前端先放 5 个空页面占位 + 底部导航。
- **验收标准（可演示）**：`npm install && npm run dev` 后浏览器打开 `http://localhost:5173` 看到带底部导航的空壳首页；访问 `/api/health` 返回 JSON。✅
- **预估难度**：低

### T1 — 数据模型 + 规则管理 【前置】

- **涉及文件**：`src/models/schemas.js`、`src/services/storage.js`、`src/services/ruleService.js`、`src/pages/RulesPage.jsx`、`src/data/sampleRule.json`
- **依赖任务**：T0
- **做法要点**：定义实体默认字段与常量；`storage.js` 封装 localStorage（加 `drama_hub:` 前缀、JSON 容错）；`ruleService` 实现导入/校验/开关/删除/列表；规则页可「粘贴 JSON 导入」与「载入示例」，显示合规提示。
- **验收标准（可演示）**：在规则页载入示例规则，能看到 1 条规则、可开关/删除；刷新页面后规则仍在；导入非法 JSON 有中文提示且不保存。✅
- **预估难度**：中

### T2 — M0 最小闭环：规则 → 搜索 → 播放 【里程碑 M0，第 1 周】

- **涉及文件**：`server/fetcher.js`、`server/parser.js`、`server/index.js`（补 3 个路由）、`src/api/client.js`、`src/services/contentService.js`、`src/pages/HomePage.jsx`（搜索）、`src/pages/DetailPage.jsx`、`src/pages/PlayerPage.jsx`、`src/components/DramaCard.jsx`
- **依赖任务**：T0、T1
- **做法要点**：后端三个接口（抓取→cheerio 按选择器解析→统一响应）；前端 `ApiClient` 统一解包；首页搜索框+结果卡片（含年份/地区/版本消歧）；详情页季/集（先用平面列表即可）；播放页 `<video src>` 能播、有上一集/下一集按钮。
- **验收标准（可演示）**：导入示例规则 → 搜到剧 → 进详情看到季和集 → 点某集能播放（至少用一个可播直链验证）；搜索无结果有中文提示；任一环节失败不白屏、有中文提示。✅
- **预估难度**：高

### T3 — M1 追剧三件套 + 三级导航 【里程碑 M1，第 2–3 周】

- **涉及文件**：`src/services/progressService.js`、`src/pages/HomePage.jsx`（追剧/历史）、`src/pages/DetailPage.jsx`（季 Tab/追剧按钮）、`src/pages/PlayerPage.jsx`（记忆进度/上下集）、`src/components/DramaCard.jsx`（进度条）、`src/components/BottomNav.jsx`
- **依赖任务**：T2
- **做法要点**：`WatchProgress` 按 `dramaId:季:集` 存秒数与总时长；播放器定时（每秒）更新、退出/切集时保存；首页显示「我在追」「继续观看」；详情页把平面列表改成 **季 Tab → 分集列表** 三级导航；卡片显示进度百分比。
- **验收标准（可演示）**：标记「我在追」→首页出现该剧；播放到第 3 分钟退出→回到首页点「继续观看」能跳回同一集第 3 分钟；点「下一集」能正确播放下一集且不丢上一集进度。✅
- **预估难度**：中

### T4 — M2 打磨：规则管理 / 错误提示 / 设置 / 免责声明 【里程碑 M2，第 4 周】

- **涉及文件**：`src/pages/SettingsPage.jsx`、`src/styles.css`、`src/pages/RulesPage.jsx`（合规提示）、`src/App.jsx`（全局错误提示/降级）、`README.md`（免责声明）
- **依赖任务**：T3
- **做法要点**：设置页「记住播放进度」开关（关掉则不保存）、免责声明常驻；规则页写明「不托管内容/不内置站点/请遵守当地法律」；统一错误提示组件；规则解析失败时**跳过该规则、其余规则照常返回结果**、并显示中文降级提示；补空状态引导文案；简单美化样式。
- **验收标准（可演示）**：关掉「记住播放进度」后退出不再续看；故意写坏一条规则，搜索仍能用其他规则出结果且给出提示；所有页面无英文报错、免责声明可见。✅
- **预估难度**：低–中

---

## 8. 共享知识 / 跨文件约定

1. **命名**：JS 变量/函数用 `camelCase`；文件名组件用 `PascalCase`（`DramaCard.jsx`），服务/工具用 `camelCase`（`ruleService.js`）；CSS 类名用 `kebab-case`。
2. **存储键**：统一前缀 `drama_hub:`：`drama_hub:rules`、`drama_hub:progress`、`drama_hub:history`、`drama_hub:following`、`drama_hub:settings`。全部为 JSON 字符串；读取用 `storage.get(key, fallback)`，解析失败回退默认值。
3. **时间**：所有时间戳用 ISO 8601 字符串（如 `2026-01-01T00:00:00Z`）；进度用秒数（`positionSeconds`/`durationSeconds`）。
4. **API 契约**：所有响应 `{code, data, message}`；`code=0` 成功，非 0 失败；`message` 一律中文；前端 `ApiClient` 统一解包，非 0 直接抛带中文 message 的错误。
5. **错误处理三层**：后端 `try/catch` 包住抓取与解析 → 返回非 0 响应；前端 `ApiClient` 转成中文错误；页面用 `try/catch` + 友好提示，**任何情况下不许白屏**。
6. **规则解析失败降级**：某规则抓取/解析失败时，**跳过该规则**，继续处理其余启用规则；若全部失败则返回空结果 + 中文提示「没有找到相关剧集，请检查规则」；后端记录一条 `console.warn`（仅本地日志，不上传）。
7. **进度 key 规则**：`${dramaId}:${season}:${episode}`，是续看定位的唯一依据；切集前先保存当前集进度再跳。
8. **播放器行为**：`timeupdate` 每秒更新内存中的位置，**不每秒写 localStorage**（只在退出、切集、暂停时写），避免频繁写入。
9. **合规文案落点**：`RulesPage` 顶部横幅 + `SettingsPage` 免责声明 + `README.md` 首页；统一文案：「本应用不托管、不分发任何内容，仅提供规则解析与本地播放管理；请遵守相关法律法规。」
10. **最多 5 条规则**：`RuleService` 导入时若已有 5 条则拒绝并中文提示；搜索并发上限 5。

---

## 9. 任务依赖图

```mermaid
graph LR
    T0["T0 基础设施+后端骨架<br/>难度 低"] --> T1["T1 数据模型+规则管理<br/>难度 中"]
    T1 --> T2["T2 M0 规则→搜索→播放<br/>难度 高"]
    T2 --> T3["T3 M1 追剧三件套+三级导航<br/>难度 中"]
    T3 --> T4["T4 M2 打磨与合规<br/>难度 低-中"]
    classDef m0 fill:#e1f5fe,stroke:#0288d1
    classDef m1 fill:#e8f5e9,stroke:#388e3c
    classDef m2 fill:#fff3e0,stroke:#f57c00
    class T2 m0
    class T3 m1
    class T4 m2
```

> 依赖为线性主链，但每个任务都以前一任务的「可演示成果」为起点，做完即可运行，不会长时间看不到东西。

---

## 10. 给新手的学习路径（先照抄能跑，再理解）

| 任务 | 需要学的知识点 | 中文资料方向 | 学习建议 |
|---|---|---|---|
| T0 | npm 是什么、Vite 启动、React 组件、Express 路由、代理 | B站「Vite + React 新手入门」、React 中文文档（zh-hans.react.dev）、Express 中文网 | **先照抄**：把命令跑起来看到页面，再逐行看懂 `package.json` 的 scripts |
| T1 | JSON 结构、localStorage、React `useState` | 阮一峰《ECMAScript 6 入门》、MDN Web Storage 中文、React 中文文档「State」 | **先照抄**：`storage.js` 直接抄，理解「键→值、JSON 字符串」即可 |
| T2 | `fetch`/axios、CSS 选择器、`cheerio`、路由参数、`<video>` | cheerio 中文笔记、掘金「React Router 6 教程」、MDN `<video>` 中文 | **先照抄**：`parser.js` 先照着抄，能解析示例页面后再改选择器 |
| T3 | `useEffect`、定时器、对象 map 存取进度 | React 中文文档「useEffect」、B站 React 小项目实战 | **先照抄**：进度保存逻辑照抄，理解「key 决定续看位置」 |
| T4 | `try/catch`、错误边界、基础 CSS、合规文案 | MDN JavaScript 中文、B站 CSS 入门 | **先照抄**：错误提示组件照抄，最后再美化样式 |

**节奏建议**：第 1 周做 T0+T1+T2（M0 最小闭环：能搜能播）；第 2–3 周做 T3（追剧三件套 + 三级导航）；第 4 周做 T4（打磨与合规）。每个任务结束都在浏览器里演示一遍，保留截图，既是自检也是最终交付证据。
