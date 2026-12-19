# FeedLearn 项目报告

> 文档版本：2.0

---

## 1 项目概述

### 1.1 项目名称

FeedLearn

### 1.2 项目定位

跨平台碎片化信息流学习工具。短视频式无限下滑浏览，面向运维、安全、技术自学人群。统一三类数据源：自建知识点卡片、RSS 订阅源、本地笔记文档；支持卡片详情查看、标记收藏；WebDAV 用于跨设备同步知识库与配置。

核心产品主张：**以轻松浏览为主，不强制刷题；轻复习作为可选附加功能，不作为主流程。**

### 1.3 目标平台路线（分阶段）

- 第一阶段：Windows（优先交付、验证产品体验）
- 后续阶段：macOS、Linux；再之后 Android
- 技术底座不变：`feedlearn-core`（纯 Rust，无 UI） + Native Shell（NSH）UI 层。

### 1.4 差异化

- 对比 Anki：不以间隔重复打分复习为主，主打低压力信息流浏览；
- 对比 RSS 阅读器：增加自建知识点、本地笔记导入、学习标记、权重调度；
- 对比笔记软件：无需复杂配置，原生滑动 Feed 流；
- 统一一套内核逻辑，未来多端复用。

### 1.5 非目标边界

1. 不做 OCR；扫描版 PDF 无法提取文本，直接提示跳过；PDF 仅提取文本，不还原版式、表格、图片；
2. 不搭建官方云端、不做社区分发；全部内容默认本地优先；
3. 不爬虫破解无官方 RSS 的平台；RSSHub 仅标记为远期实验扩展；
4. 不强制打卡、学习排名；
5. v1 MVP 不自动同步原始 md / txt / pdf 文件；文档源配置同步后提供路径映射界面；原始文件同步放到后期高级功能；
6. 不提供内置 WebDAV 服务，由用户自备；
7. RSS 全文缓存默认关闭，默认仅保存摘要 + 链接，全文缓存由用户手动开启，附带版权提示；
8. 不采集、不上报任何使用数据；统计面板只在本地计算与展示。

---

## 2 技术选型

### 2.1 架构原则

内核与 UI 严格解耦：

- `feedlearn-core`：独立 Rust crate，无 UI 依赖，可以单独 CLI 跑测试；所有业务、存储、数据源、调度、同步逻辑；
- UI：Native Shell（TSX + Rust 组件），依靠虚拟列表 + 吸附分页实现信息流；
- 桥：NSH 内置 `nshm` 桥调用内核，无额外 JNI / JS 桥。

> 前置约定：M0 必须先验证 NSH 能力；验证不通过，则切换备选 UI 方案，不硬扛风险。M0 的验证要一次覆盖「一卡一屏吸附滚动」与「TSX / 纯 Rust 两种形态对比」，避免只验证普通长列表就下结论。

### 2.2 内核依赖

| 用途 | Crate | 说明 |
| :--- | :--- | :--- |
| 异步运行 | `tokio` | — |
| 数据库 | `rusqlite`（bundled）+ `rusqlite_migration` | 单机桌面无连接池收益，且不需要编译期连库；FTS5 随 bundled 可用 |
| 单实例 / 文件锁 | `fs4` | 双开写同一 SQLite 是数据损坏的典型来源 |
| 序列化 | `serde`、`serde_json` | — |
| RSS / Atom / JSON Feed | `feed-rs` | 一个库覆盖 RSS 0.9x / 1.0(RDF) / 2.0 / Atom / JSON Feed，避免多套模型归一化 |
| OPML | `quick-xml` + `serde` | — |
| Markdown | `pulldown-cmark` | — |
| HTML 净化 | `ammonia` | RSS 摘要、全文与导入文档中的 HTML 必须白名单净化 |
| PDF 文本提取 | `pdf-extract`（M4） | 纯文本型 PDF 尽力提取；备选 `pdfium-render` |
| 文件遍历 | `walkdir` | 不跟随符号链接，设深度/数量/大小上限 |
| 编码探测 | `chardetng`、`encoding_rs` | — |
| WebDAV 客户端 | `reqwest_dav` 0.4 | 条件请求、409/412 处理自行封装 |
| 时间、哈希 | `chrono`、`sha2`、`blake3` | `blake3` 用于大文件与全文内容哈希 |
| 标识 | `uuid`（v7） | 时间有序，索引局部性好，可作排序辅助键 |
| 全文搜索 | SQLite FTS5 | 随 `rusqlite` bundled 可用 |
| 日志 | `tracing`、`tracing-subscriber`、`tracing-appender` | 落盘 + 滚动，供同步日志与诊断包复用 |
| 跨平台目录 | `directories` | — |
| 密钥存储 | `keyring` 3 + 加密文件降级 | Windows/macOS 走系统密钥环；无 keyring 的平台用口令派生加密 |
| 许可合规 | `cargo-deny` | CI 检查依赖许可证与安全公告 |

### 2.3 UI 层 Native Shell

已验证的能力边界（依据 NSH 官方文档，M0 仍需实测）：

- 平台要求：Windows 10 1809+ / macOS 14+ / Android 8+ / Linux GTK 4.14+；
- 虚拟列表：`List`（TSX）/ `virtual_list()`（Rust），原生滚动视图，只创建屏幕附近的 cell 并回收；
- 开发闭环：`nsh run` 热更新、`nsh test` 无头跑测试、`nsh package` 打包签名；
- 两种应用形态：**TSX 应用**（UI 跑在 QuickJS，Rust 通过 `nshm` 扩展）或**纯 Rust 应用**（无 JS 引擎）。

重点验证项（M0）：

1. 一卡一屏吸附滚动 + 下一张预加载（产品核心交互，不是普通长列表）；
2. 虚拟列表大量卡片流畅懒加载，以及每页数据跨桥的成本；
3. 文件选择对话框；
4. 本地 SQLite 读写（经 `nshm` 调用内核）；
5. 基础暗色模式、字体缩放；
6. Android 侧基础 View 嵌入、SAF 文件访问（仅 spike，不做完整 App）；
7. TSX 应用与纯 Rust 应用的同屏对照（决定 §2.3 的最终形态）。

### 2.4 存储形态

单文件 SQLite（`app.db`），WAL 模式，`synchronous=NORMAL`。启动时：

1. 抢单实例锁（`fs4`）失败则聚焦已有窗口并退出；
2. 迁移前自动复制一份 `app.db.bak-<schema_version>`（保留最近 3 份）；
3. 执行迁移；失败则回滚文件并提示，不进入半迁移状态。

---

## 3 架构设计

```
┌──────────────────── NSH UI（TSX，QuickJS）────────────────────┐
│ 信息流（一卡一屏吸附） 卡片详情 数据源管理 导入向导 同步面板 统计  │
└────────────────────────── nshm 桥 ────────────────────────────┘
┌────────────────────── feedlearn-core（Rust）──────────────────┐
│ domain：FeedCard / CardState（四独立标记）/ UUIDv7              │
│ data：SQLite + 迁移 + card_index + FTS5 + outbox               │
│ sources：Source trait（候选集 / 详情 两段式）                   │
│ feed：候选池 → 配额调度 → 稳定随机序 → 游标分页 → 部分失败降级   │
│ rss：feed-rs 解析、ETag/Last-Modified、刷新策略、全文缓存开关     │
│ ingest：md/txt 解析、切分、校验（引用模式 M4）                  │
│ sync：outbox + 条件 PUT + 记录级 LWW 合并 + 快照回滚             │
│ export：JSON / Markdown（M1）                                  │
│ utils：编码、哈希、时间、HTML 净化、路径安全                     │
└───────────────────────────────────────────────────────────────┘
```

### 3.1 数据源抽象

数据源采用**两段式**契约：候选集只含调度需要的轻量字段，正文按需单独取。

```rust
/// 候选集：只含调度需要的轻量字段，不含正文
pub struct Candidate {
    pub id: Uuid,
    pub kind: SourceKind,
    pub sort_ts: i64,   // 发布时间 / 创建时间（unix 秒）
    pub weight: f32,    // 源内基础权重（仅加权流使用）
}

#[async_trait::async_trait]
pub trait Source: Send + Sync {
    fn kind(&self) -> SourceKind;
    fn name(&self) -> &str;

    /// 取候选窗口：按时间倒序返回最近 window 条，或按游标续取
    async fn fetch_candidates(&self, window: CandidateWindow)
        -> Result<Vec<Candidate>, SourceError>;

    /// 取详情（含正文），列表渲染不调用
    async fn fetch_detail(&self, id: Uuid) -> Result<Option<CardDetail>, SourceError>;

    /// 刷新（RSS 拉取 / 文档扫描），默认无操作
    async fn refresh(&self) -> Result<RefreshStats, SourceError> { Ok(RefreshStats::default()) }
}
```

约束：

- 错误通过 `Result` + `SourceError { retryable: bool, kind, msg }` 逐层返回，单个源超时降级为「本条流缺这路内容」，不让整页失败；
- 正文不进入候选集，详情按需取，控制 UI 侧的数据拷贝与内存；
- dyn 兼容：使用 `async_trait`（或统一返回 `Pin<Box<dyn Future>>`）；若不引入宏，内置三源用 enum 分发 `AnySource`，扩展点再走 trait object。

### 3.2 混流调度器

调度器负责全局顺序与分页游标，源不承担排序：

| 流模式 | 顺序算法 | 游标 |
| :--- | :--- | :--- |
| 仅某一路 | 该源时间倒序 | `(sort_ts, id)` |
| 混合（时间序） | 多路候选归并排序（`sort_ts DESC, id DESC`） | `(sort_ts, id)` |
| 混合（配比 + 加权） | 先按配比分**配额**（如 10 张 = 知识点 5 / RSS 4 / 文档 1），每路内部按各自顺序取，再按配额交织 | 每路独立游标 `Vec<Cursor>`，随 `Page` 一起返回 |

两条固定规则：

1. **随机流用「稳定随机序」**：对每张卡算 `hash(session_seed || card_id)` 排序，等价于一次固定洗牌。随机流因此天然支持游标分页——不重复、不漏、翻页结果可复现，插入新卡也不会打乱已翻页的部分。
2. **游标随页返回，不使用页码**：`Page { limit, cursors }` → `PageResult { items, next_cursors, exhausted, degraded: Vec<SourceHealth> }`。

候选窗口大小取每路 `limit * 3`（上限 200），保证配比在页边界也成立；`degraded` 非空时 UI 顶部给一条不打断浏览的提示（如「BBC 源暂时不可用」）。

### 3.3 统一 FeedCard 模型

```rust
pub struct FeedCard {
    pub id: Uuid,                    // UUIDv7
    pub source_kind: SourceKind,
    pub source_ref: Option<Uuid>,    // 所属 rss_source / document_source
    pub title: String,
    pub summary: String,             // 列表用，截断后入库
    // full_content 不进列表结构，走 CardDetail
    pub category_id: Option<Uuid>,
    pub tags: Vec<String>,
    pub extra_meta: HashMap<String, String>,
    pub created_at: DateTime,
    pub updated_at: DateTime,
    pub deleted_at: Option<DateTime>,   // 软删除 + tombstone
    pub content_hash: String,          // blake3，二道去重
    pub sync_revision: u64,
    pub device_id: String,
    pub archived: bool,
    pub syncable: bool,                // 引用模式卡片置 false
}

/// 四个正交标记，各自带时间戳
pub struct CardState {
    pub is_read: bool,      pub read_at: Option<i64>,
    pub is_favorite: bool,  pub favorite_at: Option<i64>,
    pub is_mastered: bool,  pub mastered_at: Option<i64>,
    pub is_dismissed: bool, pub dismissed_at: Option<i64>,
}
```

已读、收藏、已掌握、不感兴趣是相互独立的维度（一张卡可以同时已读 + 收藏 + 已掌握），因此拆成四个字段并各自记录时间，同步时可按字段独立合并。

### 3.4 数据表清单

**源表**

1. `knowledge_card`：自建知识点（正文、Markdown 原文）
2. `category`：分类/分区
3. `rss_source`：RSS 订阅源配置（URL、etag、last_modified、刷新间隔、失败计数）
4. `rss_item`：RSS 条目（`UNIQUE(source_id, guid)`，无 guid 时退回 `link`）
5. `document_source`：文档源配置（单文件/文件夹、切分策略、最后扫描时间、根路径）
6. `document_card`：文档切分生成卡片（`source_id + file_path + chunk_ord` 定位）

**统一索引**

7. `card_index`：列表与调度的唯一入口

```sql
CREATE TABLE card_index (
  id           TEXT PRIMARY KEY,
  source_kind  INTEGER NOT NULL,
  source_ref   TEXT,
  sort_ts      INTEGER NOT NULL,
  weight       REAL NOT NULL DEFAULT 1.0,
  title        TEXT NOT NULL,
  summary      TEXT NOT NULL,
  is_read      INTEGER NOT NULL DEFAULT 0,
  is_favorite  INTEGER NOT NULL DEFAULT 0,
  is_mastered  INTEGER NOT NULL DEFAULT 0,
  is_dismissed INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL,
  deleted_at   INTEGER,
  updated_at   INTEGER NOT NULL,
  dirty        INTEGER NOT NULL DEFAULT 0,
  device_id    TEXT NOT NULL
);
CREATE INDEX ix_feed_time ON card_index(deleted_at, sort_ts DESC, id DESC);
CREATE INDEX ix_feed_kind ON card_index(source_kind, deleted_at, sort_ts DESC);
CREATE UNIQUE INDEX ux_dedupe
  ON card_index(source_kind, source_ref, content_hash) WHERE deleted_at IS NULL;
CREATE INDEX ix_dirty ON card_index(dirty) WHERE dirty = 1;
```

源表是正文的唯一事实来源；`card_index` 是可重建的派生索引，提供 `rebuild_index` 命令，索引损坏不影响内容安全。写路径在同一事务内双写，失败整体回滚。

**支撑表**

8. `card_fts`：FTS5 虚表（title / summary / 正文分词）
9. `tag` + `card_tag`：标签独立成表，支撑标签筛选与统计
10. `sync_outbox`：待同步变更集
11. `sync_log`：同步记录、错误、快照版本、回滚信息
12. `app_config`：全局配置（键值 + 作用域）

**去重键**：RSS 的主键是 `(source_id, guid|link)`，`content_hash` 只做二道去重——摘要改动或链接带跟踪参数都会改变 hash。

---

## 4 功能详细说明

### 4.1 信息流浏览

流模式：仅知识点 / 仅 RSS / 仅文档 / 混合流，支持自定义配比。调度规则：

- 自建知识点：配额内加权随机（未掌握权重更高）；
- RSS：按发布时间倒序；
- 文档卡片：顺序 / 随机可选；
- 分页懒加载，避免一次性加载海量卡片，使用游标；
- 交互形态为一卡一屏 + 吸附翻页，预加载下一张。

### 4.2 卡片详情交互

列表只渲染摘要；点击打开详情：

- 自建知识点：完整 Markdown 渲染、编辑、标记掌握/收藏/不感兴趣；
- RSS：内置摘要渲染，跳转浏览器打开原文；全文缓存为手动开关；
- 文档卡片（md/txt 先行）：完整文本；PDF 功能后置。

**渲染安全**：RSS 摘要/全文与导入文档中的 HTML 一律先过 `ammonia` 白名单净化；默认拦截远程图片与 iframe（跟踪像素、隐私泄露、慢网卡顿），用户可在设置里为单源放行。

### 4.3 文档导入（阶段拆分）

- M1：单文件 md、txt 导入；按标题/段落切分；只有「提取入库」一种模式；
- M4：文件夹批量扫描、PDF 文本提取、引用模式（mtime + hash 缓存变更）；
- 跨设备同步文档源配置后，UI 提供**根目录路径映射**，而不是只标红缺失。

引用模式的卡片正文存放在源文件中，配置同步到另一台设备后文件不存在，卡片无法渲染。因此引用模式与原始文件同步一并放到 M4；在其实施前，这类卡片的 `syncable = false`，不进入同步载荷。

### 4.4 RSS 管理

添加/编辑/删除 RSS、Atom、JSON Feed；OPML 导入导出；手动/定时刷新；关键词过滤；源异常标记。默认仅缓存摘要，全文缓存显式开关。

- 刷新带 `ETag` / `If-Modified-Since`，避免全量拉取与限流；
- 单源失败进指数退避（1h → 2h → 4h … 上限 24h），连续失败在源列表标记，不打断混流；
- 条件 304 时只更新「上次刷新时间」，不写库。

### 4.5 快照、备份与导出

- M1：一键导出全库为 `feedlearn-export-<date>.json`（含分类、标签、四个标记）；知识点另导出为 `.md` 目录树；
- M2：导入上述 JSON，往返一致性有测试覆盖；
- M3：同步前自动本地快照，保留最近 3 份；
- M5：Anki / CSV 插件式导出。

### 4.6 WebDAV 同步范围

| 同步 | 不同步 |
| :--- | :--- |
| 自建知识点、分类、标签 | RSS 全文缓存 |
| RSS 订阅源列表、条目的已读/收藏标记 | 原始笔记文件 |
| 文档源配置（仅提取入库的卡片） | 引用模式卡片（`syncable = false`） |
| 应用全局配置（不含凭证） | WebDAV 凭证（只进本地密钥环） |

触发方式：手动同步为主，后台定时同步后置。机制见 §5。

### 4.7 可选轻复习（不做主线）

提供单独入口，按「未掌握」权重取出卡片复习，不强制流程，不完整实现 FSRS（FSRS 作为可选扩展）。

### 4.8 产品指标

全部指标只在本地计算、写入本地 `stats` 表、只在统计面板展示，不上报、不出网。

| 指标 | 定义 |
| :--- | :--- |
| 有效浏览卡片数 | 该卡在详情态停留 ≥ 3s，或滚动超过卡片高度 50% 后离开 |
| 掌握占比 | `is_mastered = 1` 的卡 / 未删除卡总数，按周统计 |
| 收藏二次回看率 | 收藏后被再次打开的卡 / 收藏过的卡（7 日内） |
| 流健康度（内部用） | 每路源的成功率与平均延迟，用于发现坏源 |

---

## 5 同步设计

### 5.1 远端布局

```
<webdav-root>/feedlearn/
├── manifest.json                 # 结构版本、各分片哈希、revision
├── records/
│   ├── knowledge_card.jsonl      # 每条记录一行 JSON
│   ├── category.jsonl
│   ├── card_index_state.jsonl    # 状态字段与正文，不含派生摘要
│   └── rss_source.jsonl
└── snapshots/
    ├── 000042.jsonl.gz           # 每次成功同步后的远端快照
    └── 000043.jsonl.gz
```

```json
{
  "schema_version": 1,
  "revision": 43,
  "device_id": "9f3c…",
  "updated_at": 1765000000,
  "base_revision": 42,
  "shards": [{ "name": "knowledge_card.jsonl", "sha256": "…", "bytes": 18342 }]
}
```

同步载荷只包含数据，不包含索引：索引在本地由数据重建，`card_index` 不作为同步对象。

### 5.2 同步原子单元与流程

原子单元是**一条记录**（`primary key + 字段集合`），不是文件、不是整库。

1. 本地有变更 → `sync_outbox` 记一条 `(table, record_id, changed_at, hlc)`，`card_index.dirty = 1`；
2. 手动触发同步：
   1. `GET manifest.json`，与本地 `base_revision` 比较；
   2. 若远端更新：下载变更分片，先合并进内存副本，与本地落库分离；
   3. 本地合并结果 + 本地未上传变更 → 重新生成分片；
   4. `PUT` 分片带条件：`If-Match: <远端 etag>`；服务端不支持时退化为 `If-None-Match: *`，再退化为「GET 后 PUT + 回读校验 sha256」；
   5. `PUT manifest.json` 提升 revision；
   6. 成功后清 `dirty`、写 `sync_log`、生成远端快照。
3. 失败：不写库、不提升 revision，`sync_log` 记错误与阶段，UI 显示可重试。

### 5.3 冲突判定

- **逐字段 LWW**，比较元组 `(hlc, device_id)`，`device_id` 字典序做平局裁决，两台设备同时改同一字段也有确定且可复现的结果；
- 使用 HLC（Hybrid Logical Clock）：`hlc = max(local_wall, last_hlc + 1)`，单调递增且贴近物理时间，不受跨设备时钟漂移与用户改系统时间影响；`updated_at` 仅用于展示；
- 删除：软删除 + tombstone 保留 90 天，期间参与合并，两设备都确认过该 revision 后才 GC；
- 不使用 WebDAV 锁（`LOCK` 实现差异大），只用条件请求；冲突时按 5.2 重跑一轮，最多 3 次，指数退避。

### 5.4 回滚

- 每次同步前本地快照（§2.4 迁移/备份机制）+ 每次成功远端快照；
- 回滚 = 选择某个 revision → 下载 `snapshots/<rev>.jsonl.gz` → 覆盖本地 → 全表标记 `dirty = 1` → 下一次同步把回滚结果推送上去；
- 回滚前提示「这会覆盖本地 N 条更新的内容」，要求二次确认。

### 5.5 凭证与降级

- 优先 `keyring`（Windows Credential Manager / macOS Keychain / Linux Secret Service）；
- Linux 无 DBus 会话、Android 无 keyring → 降级为口令派生的加密本地文件（argon2 + chacha20poly1305），口令不落盘，首次配置时提示「忘记口令无法恢复」；
- 凭证不写入 `manifest.json`、不进同步载荷、不进日志（日志中 URL 的 userinfo 打码）。

---

## 6 里程碑（含验收标准）

### M0｜技术验证（约 1 周，仅 Windows；Android 只做 spike）

| # | 验证项 | 通过标准 |
| :- | :--- | :--- |
| 1 | 一卡一屏吸附滚动 + 预加载 | 1 万条假数据，Windows 上 ≥ 55fps（目标 60），首屏 < 300ms |
| 2 | 虚拟列表 + 跨桥数据量 | 单页 20 条，连滑 500 张内存 < 200MB 且无持续增长 |
| 3 | 文件选择对话框 | 能取到绝对路径，中文路径正常 |
| 4 | SQLite 读写 | 1 万条写入 < 1s；`card_index` 分页查询 < 10ms |
| 5 | TSX 与纯 Rust 同屏对照 | 给出帧率/内存/热更新体验三项数据，确定 UI 形态 |
| 6 | WebDAV 端到端 | 对真实服务跑通 PROPFIND / GET / 条件 PUT / 409 处理 |
| 7 | Android SAF（spike） | 能列目录并读一个文件即可 |

产出：`nsh test` 可复跑的用例 + 一页选型结论。验证不通过则评估备选 UI 栈（Tauri / GPUI / Slint），决策留档。

### M1｜桌面单机 MVP（核心交付）

- 知识点 CRUD、分类、标签、加权随机分发；
- md、txt 单文件导入（提取入库）、基础切分；
- RSS 订阅（含 ETag 缓存）、OPML、摘要缓存；
- 信息流混流 + 游标分页、卡片详情、四标记交互；
- 一键导出 JSON / Markdown；
- 内置示例知识包 + 示例 OPML（冷启动）；
- 无 PDF、无 WebDAV、无 Android。

**验收**：全新安装 → 导入 1 个 md + 订阅 1 个 RSS → 混流滑 100 张不掉帧 → 四类标记全部持久化 → 重启后状态不丢 → 导出 JSON 可在另一台机器还原。

### M2｜桌面信息流完善版

- Markdown 渲染优化、虚拟列表性能调优；
- 过滤面板（源/分类/标签/未读）、暗色模式、字体设置；
- 导入向导优化、重复内容去重（`ux_dedupe` 生效）；
- 全文搜索（FTS5）；
- 导入导出往返一致性测试。

**验收**：5000 张卡库内搜索关键词 < 100ms；导入 → 导出 → 再导入结果一致。

### M3｜WebDAV 基础快照同步

- 同步设置面板、手动同步、进度展示；
- 按 §5 实现 outbox、条件 PUT、记录级合并、快照回滚、同步日志；
- 垂直切片先行：第一版只同步 `knowledge_card + category`，跑通冲突用例后再扩表。

**验收**：两台设备（或两个 Profile 目录）离线各改 5 条 → 同时同步 → 无丢失、无重复、字段级冲突有确定结果；断网中途失败可重试且不脏库。

### M4｜文档增强

- 文件夹批量扫描（不跟随符号链接，限深度/数量）；
- PDF 文本提取（扫描版提示跳过）；
- 引用模式变更检测（mtime + hash）+ 原始文件同步方案。

**验收**：500 个 md 的文件夹首次扫描 < 10s，增量扫描 < 1s；改一个文件只重生成该文件的卡片。

### M5｜扩展与多端

- Android 适配；后台同步；增量同步；导出插件（Anki / CSV）；可选高级同步（原始文件）。

---

## 7 风险清单 & 预案

1. **Native Shell 成熟度风险** → M0 强制验证；不把 NSH 当无条件稳定底座，提前准备备选（Tauri / GPUI / Slint）。
2. **NSH 0.x API 变动** → 锁小版本并保留升级窗口；每季度集中升级一次；UI 层不做过度抽象，跟随官方 API。
3. **Linux 平台约束** → NSH Linux 后端要求 GTK 4.14+（Ubuntu 24.04 起自带）。Linux 版明确只在 24.04+/Fedora 40+ 测试，发行方式考虑 Flatpak / AppImage 自带依赖；M5 前不承诺老发行版。
4. **WebDAV 服务商差异** → 连接测试、分段重试、条件请求、单独记录失败项、不阻塞主程序。
5. **同步冲突丢失数据** → HLC + 逐字段合并 + 双端快照 + 可回滚（§5）。
6. **跨平台文档路径不一致** → 同步文档源配置后提供根目录映射界面，而不是简单报错。
7. **引用模式文件扫描性能** → mtime + hash 缓存，只在文件变更时重生成卡片。
8. **PDF 提取质量** → 双栏乱序、CMap 字体、扫描版均有风险。只承诺「纯文本型 PDF 尽力提取」并在 UI 提示；质量不达标则降级为「PDF 仅建索引 + 外部打开」。
9. **HTML 注入与隐私** → 原生 UI 没有浏览器沙箱兜底。`ammonia` 白名单 + 默认拦截远程图片/iframe + 单源放行需显式授权。
10. **导入路径安全** → 符号链接逃逸、`..` 越界、解析炸弹。`walkdir` 不跟随链接、路径规范化后校验前缀、单文件上限、解析深度上限。
11. **RSS 缓存版权、存储膨胀** → 默认不缓存全文，开关显式提示风险。
12. **信息流「收藏即学会」产品风险** → 不把滑动当学习；提供轻复习入口，跟踪掌握标记率。
13. **凭证不可用** → 无 keyring 的平台降级为口令加密文件（§5.5）。
14. **Android 限制（电池、SAF）** → Android 延后交付；后台同步不作为 v1 目标；文档权限提示用户保留授权。

---

## 8 开源与发布规划

- 协议：Apache-2.0；CI 用 `cargo-deny` 检查依赖许可证与安全公告；
- 发布顺序：先 Windows 二进制（代码签名 + SmartScreen 说明），后续 Linux / macOS，最后 Android APK；
- 更新机制：v1 提供「检查更新 + 跳转下载页」；自动更新后置（NSH 无内置应用更新器，需自建）；
- 崩溃与日志：本地滚动日志 + 一键导出诊断包（脱敏），不做自动上报；
- 配套文档：示例 OPML、知识包样例、WebDAV 配置教程（含 Nextcloud / Alist 差异）、导入预期说明（PDF 限制等）。

---

## 9 远期演进方向

- 统计面板（本地）；
- 更多导出格式；
- 额外同步后端（S3 / 本地文件夹 / Git）；
- 插件系统；
- 可选 FSRS 复习模块；
- 运行时下发学习卡片模板（NSH 签名包能力，`.nshpkg`）。

---

## 附录 A 架构决策记录（ADR）

### ADR-001 数据源采用「候选集 / 详情」两段式

- **背景**：混流要「加权随机 + 时间倒序 + 自定义配比」，属于全局排序。
- **决策**：源只提供轻量候选（id/时间/权重）与按 id 的详情；排序、抽样、分页全部在 `feed` 模块内完成。
- **后果**：每路多一次「取详情」的往返，在本地 SQLite 上是微秒级；列表页跨桥数据量可控。

### ADR-002 引入 `card_index` 派生索引表

- **背景**：统一模型与分表存储之间需要一层可按全局顺序查询的索引。
- **决策**：`card_index` 只存调度与列表需要的轻字段；源表是唯一事实来源；提供 `rebuild_index`。
- **后果**：写路径在事务内双写，失败整体回滚。

### ADR-003 状态拆成四个独立标记

- **背景**：收藏、已掌握、不感兴趣、已读相互正交。
- **决策**：四个 bool + 四个时间戳，同步时逐字段合并。
- **后果**：列数增加，查询用 `WHERE is_favorite = 1` 等条件，由现有索引覆盖。

### ADR-004 同步以记录为原子单元，JSONL 分片

- **背景**：WebDAV 无锁，文件级并发写入会整体覆盖。
- **决策**：manifest + 按表 JSONL 分片 + 记录级合并 + 条件 PUT + 双端快照。
- **后果**：实现量大于整库上传，但保证并发下不丢数据。

### ADR-005 SQLite 驱动选 `rusqlite`

- **背景**：单机桌面、无连接池需求；`sqlx` 编译期宏需要 `DATABASE_URL` 与 `.sqlx/` 缓存。
- **决策**：`rusqlite`（bundled）+ `rusqlite_migration`。
- **后果**：失去编译期 SQL 校验，改用集成测试覆盖关键查询。

### ADR-006 UI 形态在 M0 决定

- **背景**：NSH 支持 TSX 应用（QuickJS）与纯 Rust 应用（无 JS）。
- **决策**：M0 用同一批数据做对照，按帧率、内存、热更新体验三项决定。默认倾向 TSX（UI 迭代快，核心逻辑仍全在 Rust）。
- **后果**：M0 多一项对照工作量，换掉后选错栈的风险。

---

## 附录 B M0 验证清单

```
[ ] nsh init + nsh run 在 Windows 10/11 上跑通
[ ] List 渲染 1 万条假数据，一卡一屏吸附，连滑 500 张
[ ] 帧率采样 ≥ 55fps，内存平台期 < 200MB
[ ] 预加载下一张：翻页无白屏
[ ] 文件选择对话框（含中文路径）
[ ] nshm 调 rusqlite：写入 1 万条 < 1s，分页查询 < 10ms
[ ] 暗色模式 + 字体缩放
[ ] 纯 Rust 版同屏对照，记录帧率/内存/热更新三项数据
[ ] WebDAV：PROPFIND 列目录 / GET / 条件 PUT / 409 冲突分支
[ ] Android spike：nsh.aar + SAF 读一个目录
[ ] 以上写成 nsh test 用例，CI 可复跑
[ ] 输出一页选型结论（含失败时的备选栈倾向）
```

---

## 附录 C 待决问题

| # | 问题 | 决策方式 | 期限 |
| :- | :--- | :--- | :--- |
| C1 | UI 用 TSX 还是纯 Rust | M0 对照数据（ADR-006） | M0 结束 |
| C2 | PDF 用 `pdf-extract` 还是 `pdfium-render` | 用 3 个真实样本实测 | M4 前 |
| C3 | 是否引入 HLC，或先用设备内单调计数 | 若 M3 只做双设备，可先用 `(monotonic_counter, device_id)` | M3 前 |
| C4 | Android 是否仍在路线图内 | 取决于 M1/M2 的留存数据 | M2 后 |
