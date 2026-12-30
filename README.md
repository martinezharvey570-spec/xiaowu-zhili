# 校务智理 · 校园事务服务平台

> 面向高校师生的全栈式校园事务与智能办事工作台（[https://messageweb.xyz](https://messageweb.xyz)），集**通知公告、个人待办、117 份官方校规制度库、超级课表、智慧工具箱、校务指南 AI、治理数据洞察**与**原生 Android 伴侣应用**于一体。

前端采用零构建原生静态架构（HTML + CSS + Vanilla JS + PWA），后端运行于 Cloudflare Workers + D1，修改后可直接部署，无任何前端打包依赖。

---

## 一、核心功能全景

全站包含 **12 大功能页面**、**13 个模态交互浮层**、全局 `Ctrl + K` 聚合搜索（Spotlight），并全面适配桌面端、移动端与浅色 / 暗黑双主题：

| 模块 | 核心能力 |
|---|---|
| **总览工作台** | 个人欢迎卡片、今日课程实时状态条、通知/待办/已完成/制度库 4 维概览、最新通知流、快捷服务与 2×2 校园效率工具直达 |
| **通知公告** | 按类别（办事提醒 / 教学事务 / 学生工作 / 校园通知）筛选、实时检索、详情查看、收藏与一键转待办；管理员可发布/编辑/删除通知并自动分发学生待办 |
| **我的待办** | 个人待办快速录入与日期选择、AI 对话/群通知一键批量导入、状态筛选、全部完成与已完成清理 |
| **校务指南 AI** | 流式输出、内置制度库优先检索 + DeepSeek 官方联网溯源（`site:xawl.edu.cn`）、多模态图片/附件理解、模型（Flash / Pro）与思考深度切换、来源引用折叠抽屉、写操作确认卡片与追问建议 |
| **校规制度库** | 收录 **117 份** 西安文理学院官方规章制度（涵盖教务处、学生工作部、考试缓补考、成绩与学分绩点换算、毕业论文、奖助资助、宿舍公寓等），支持部门与主题双筛选、公文式阅读器（章节目录、字号调节、阅读进度、复制全文、官网原文直达、AI 解读）及管理员自定义补充校规 |
| **学业自习室** | 站内原生入口（Pearl L2 卡片 + 原生工具条，非整页嵌套）：**15 门学科 / 3,599 题 / 280 节讲义**，按学科提供知识点讲义、分章练习、综合练习卷、错题本与答题卡；支持按账号把做题进度云同步到 `/api/study/sync`（无登录时自动本地模式）。内容已完成脱敏与文风统一（无校名 / 真卷字样，保留教材版本信息），源数据由 `tools/split-studydesk.mjs` + `tools/normalize-study-data.mjs` 生成 |
| **超级课表** | 桌面端 18 周完整课程矩阵 + 移动端按日/按周流畅切换、AI 文本/截图智能导入与交互核对、手动增删改课、JSON 备份与 `.ics` 日历导出 |
| **智慧工具箱（4 大独立页）** | ① **群通知拆解**：粘贴辅导员/教务群消息或上传截图，一键拆解时间/地点/材料并批量转待办；<br>② **学业与奖助**：官方标准 GPA 绩点计算 + 奖助评优与学位红线自检体检仪；<br>③ **校园办事向导**：高频事务分步核对清单与申请文书一键生成；<br>④ **超级课表助手**：考试倒计时、空闲时间段分析与 `.ics` 导出 |
| **全局聚合搜索** | 顶栏搜索栏（桌面端 `Ctrl + K` / 移动端放大镜圆钮），毫秒级跨模块检索校规制度、通知公告、个人课表、待办，并支持一键直达 AI 提问 |
| **用户管理与数据统计** | 管理员查看用户与角色调整、平台运行概览（圆环完成率与任务构成）、AI 校务治理热点与盲区洞察 |
| **Android 伴侣 App** | 同源 WebView 原生壳工程（`xiaowu-zhili.apk`），内置 3D 翻书液态玻璃启动动画、3 款桌面 4×2 液态玻璃「今日课表」小组件（冰川透光 / 极光蓝靛 / 珍珠胶囊）、免占状态栏闹钟图标的课前提醒引擎、系统日历直写与同源玻璃「提醒与小组件中心」 |

---

## 二、视觉设计语言规范（White Luminous Glass · 白色流光玻璃四级光学体系）

为保证全站 12 大页面、13 个弹窗以及桌面端 / 移动端 / 浅色 / 暗黑模式 / Android 端浮层的长期视觉一致性，任何后续界面开发均须严格遵守本设计宪章。

### 1. 底层物理光学模型与「淡灰衬纯白 · 材质去色铁律」

- **材质去色铁律（Achromatic Glass Law）**：所有物理玻璃载体（淡灰画布、下挖毛玻璃孔、白色流光卡片、纯白流光按钮、高空浮层）**永远保持纯粹无色中性调**，严禁叠加蓝/紫/黄/青杂色底偏；**色彩严格克制**，仅用于主操作按钮（CTA）、危险操作、状态标签与模块图标。
- **淡灰衬纯白 · 流光纵深**：以经典清透淡银灰作为工作室画布（Layer 0），将全站所有卡片（Layer 2）与次级按钮（Layer 3）全面提亮为**高白度半透明白色流光玻璃**（叠加 `128°~132°` 白色流光斜向光泽带 + `2px` 纯白内折光顶边 + 极细外白晶环），使卡片与按钮在淡灰基底上呈现晶莹洁白的立体通透感：
  - **纯中性深磨砂灰下挖毛玻璃孔（Layer 1）** = 向内凹陷的承载容器、轨道与**侧边栏预选中（Hover）状态**；
  - **白色流光玻璃卡片（Layer 2）** = 全站所有一级内容卡片与面板，统一 `22px` 圆角（紧凑行卡 `20px`）与同一套高白流光材质；
  - **纯白流光上凸按钮/胶囊（Layer 3）** = 具有实体按压感的纯白流光按钮、筛选胶囊、常见事务芯片与状态徽章；
  - **高空纯白流光浮层（Layer 4）** = 脱离文档流、临时接管焦点的弹窗、悬浮底栏与输入舱。

### 2. 四级光学深度体系与核心 Token

| 层级 | 名称与物理高度 | 交互逻辑支撑 | 核心 CSS 变量 | 光学特征 |
|---|---|---|---|---|
| **Layer 0** | 经典轻盈淡灰毛玻璃基底（最底层） | 回归早期版本清透淡银灰雾面画布，绝不沉闷发灰、零杂色光斑 | `--pearl-canvas` | 日间：清透淡银灰雾面微渐变（`#eff2f6 → #f4f6fa → #ebeef4`）+ 顶部柔和纯白天光；<br>夜间：纯净深烟灰黑微渐变（`#10131a → #07090e`） |
| **Layer 1** | **纯中性深磨砂灰下挖毛玻璃孔**<br>（深度 `-3px`） | 输入框、宽搜索栏、分段滑槽与**侧边栏预选中 Hover** 均明显凹进母玻璃，与侧边栏**用户专属蓝色折光玻璃选中态**形成清晰纵深 | `--pearl-l1-bg`<br>`--pearl-l1-shadow`<br>`--pearl-l1-focus-bg`<br>`--pearl-l1-focus-shadow`<br>`--pearl-l1-disabled-bg` | **日间**：纯净中性磨砂灰 + `blur(16px)` + 两段顶壁内阴影（`inset 0 3px 7px` + `inset 0 1px 2px`）+ **内下唇与外底沿双纯白反光**；<br>**夜间**：深墨暗槽 + 强顶内影 + 下沿白微光；<br>**只读禁用态**：降饱和柔化凹槽并配「不可修改」徽章 |
| **Layer 2** | **安卓卡级半透明白色流光玻璃卡片**<br>（基准平面 `0px`） | 复刻安卓 4×2 冰川透光卡光学基因，真正半透明（不发死白、不发暗灰），全站 12 大页面所有一级卡片 100% 统一 | `--pearl-l2-bg`<br>`--pearl-l2-shadow`<br>`--pearl-l2-inner-bg`<br>`--pearl-l2-shadow-hover` | 单层半透明白流光（`135°` 斜向 `0.88 → 0.62 → 0.84 → 0.60` 丝带光泽）+ `blur(26px) saturate(165%)` + `1.5px` 顶/左纯白内折光 + 外白晶环 + 轻盈中性贴地影；悬停微抬 `-2px` |
| **Layer 3** | **纯白流光上凸交互件**<br>（高度 `+2.5px`） | 更白更润的实体凸起按键，收编全站次级按钮、筛选胶囊、常见事务芯片、日期与课表状态胶囊 | `--pearl-l3-bg`<br>`--pearl-l3-shadow`<br>`--pearl-l3-shadow-hover` | 高白度 `132°` 流光白玻璃 + 双层纯白切边 + 中性轻浮投影；仅主操作 CTA 用品牌冰蓝、危险操作用绯红 |
| **Layer 4** | **高空纯白流光浮层**<br>（高度 `+12px`） | 覆盖主内容之上临时接管焦点，兼具高白通透感与清晰海拔纵深 | `--pearl-l4-bg`<br>`--pearl-l4-shadow` | 高纯度透光白流光玻璃（`0.99 → 0.88 → 0.97`）+ `blur(32px) saturate(165%)` + 纯中性长距离弥散影 + 毛玻璃 `::backdrop` |

### 3. 全站几何圆角宪章

| 元素类型 | 规范圆角 | CSS 变量 | 硬性约束 |
|---|---|---|---|
| 纯图标按钮（菜单、关闭 `×`、移动端搜索、附件 `+`、卡片图标操作） | `50%` | `--r-circle` | 强制 `1:1` 等宽高（`aspect-ratio: 1 / 1`、`padding: 0`），严禁出现扁椭圆 |
| 单行按钮、筛选胶囊、标签徽章、全站搜索栏、**所有单行表单输入框**、分段滑槽 | `999px` | `--r-pill` / `--r-field` | 回归经典饱满胶囊语言；搜索容器内部 `<input>` 必须零边框零背景，杜绝“框中框” |
| 多行文本域（`textarea`，如通知正文、群通知拆解、新增校规） | `18px` | `--r-textarea` | 统一 Layer 1 强下挖毛玻璃孔 |
| 内容主卡与面板（Layer 2） | `22px` | `--r-card` | 独立卡片列表外容器（如 `#knowledgeGrid`）必须透明无底板，防止圆角间隙露白角 |
| 悬浮弹窗与弹层（Layer 4） | `26px` | `--r-modal` | 移动端底部抽屉顶部圆角 `26px` |

### 4. 按钮语义材质规范（Layer 3 细分）

1. **主操作 CTA（冰海蓝宝石玻璃）**：页面唯一或首要推进动作（保存、提交、发送、发布、当前选中筛选胶囊、分段选中滑块）。采用柔焦漫射冰蓝渐变，严禁出现生硬顶部白线。
2. **次级操作与功能图标（珍珠白上凸玻璃）**：取消、导出、刷新、查看原文、工具栏筛选下拉、全部正圆图标钮、首页快捷服务与 2×2 效率工具磁贴。
3. **危险 / 停止操作（绯红晶透玻璃）**：删除、停止生成、退出等不可逆或中断动作。

### 5. 关键边界裁决铁律

1. **形态决定层级——顶栏全局搜索**：
   - 桌面端（宽条 `搜索校务… Ctrl K`）→ **Layer 1 强下挖磨砂灰胶囊**（内部 `Ctrl K` 为微型 Layer 3 珍珠键帽）；
   - 移动端（`<=760px` 折叠为 `38×38` 放大镜圆钮）→ **Layer 3 上凸正圆珍珠玻璃**，与左侧 `#menu` 三条杠 100% 镜像一致。
2. **场景决定协调性——下拉与日期选择器**：
   - 表单录入上下文（弹窗表单、待办录入行、GPA/奖助表单、考试倒计时行）→ 与同排输入框统一为 **Layer 1 强下挖胶囊槽**；
   - 页面工具栏筛选上下文（通知分类、制度库部门、用户角色）→ 保持 **Layer 3 上凸珍珠胶囊**，与左侧 Layer 1 搜索栏形成“一凹一凸”清晰主次。
3. **轨道与滑块分离——分段控制器**：
   - 外轨道（`.doc-font-group` / `.ai-seg` / `.sched-d-seg` / `#schedToolsTabs` / `#academicTabs` / `.authbox .tabs`）永远为 **Layer 1 下挖槽**；内部激活项永远为 **Layer 3 上凸滑块**。
4. **可点击入口禁用凹陷阴影**：
   - 首页快捷入口 `.quick`、2×2 工具磁贴 `.home-tool-tile`、AI 欢迎项 `.welcome-item` 均使用 **Layer 3 轻凸珍珠玻璃**。

### 6. 共享材质源与维护约定（玻璃重构 T01–T06）

- **单一材质源**：`frontend/pearl.css`（L0–L4 变量与 `data-glass="1..4"` 组件 API）、`frontend/controls.css`（搜索/输入域/分段/滑块/胶囊/下拉/弹窗配方，零 `!important`）、`frontend/slider.js`（分段滑块引擎）。主站与自习室两份 HTML 引用**同一版本**的三件套，改动时三处版本号 + `sw.js` 缓存名一起递增。
- **性能守则**：`backdrop-filter` 只允许出现在悬浮于滚动内容之上的表面（吸顶 header、固定侧栏/底栏、弹层、toast）。静态控件与长内容面（讲义/题卡/列表）一律不逐面模糊 —— 实测整卷滚动 17→60fps。
- **嵌入自习室**：`sd-theme-bridge.css` 只做主题别名、材质映射（引用 `--pearl-*`）与嵌入布局/滚动协调，不自创色号、不重复定义 token。
- **静态校验**：`node docs/glass/check.mjs gate out.json`（要求：共享样式零 `!important`、`!important` 总数 < 4971、双入口三件套同版本、`data-glass` 标记存在、缓存名已更新、无 `kb-mini-seg` / `#studyPage .search-box` 旧覆盖）。
- **第二轮 CSS 规则检查**：`node docs/glass/css-rules-check.mjs`（默认输出 JSON 报告；`--strict` 有违规退出 1；`--baseline <json>` / `--max-important N` 可覆盖预算；检查逐文件 `!important`、共享文件零强制、未定义 `--pearl-*` / 旧 `--pearl-l2-inner-*`、宽泛 `.toolbar input`、新 `@layer`、页面/弹窗专属材质覆盖与 `data-glass` 字面量）。组件归属与运行时待采集项见 `docs/glass/css-component-inventory.md`（静态清单，不等于运行时覆盖）。
- **第二轮清理结果**：10 份 CSS `!important` 4944 → 2609（≤3000 目标达成；`pearl.css`/`controls.css` 0，`legacyInner` 0）；`css-rules-check --strict` errors 0 / warnings 0（宽泛 `.toolbar input[type]` 迁为 `.xz-field` / `.xz-search-input` 结构类，页面/弹窗专属材质收回到共享 pearl/controls 规则）。移动端 AI 顶栏（≤760px）在 `page-ai.css` 末尾统一为贴紧全局顶栏的整宽轻量吸顶、去内部多余分割线并对齐内容边距，**不改动任何胶囊按钮的材质、圆角、阴影、尺寸与交互**。
- **第三轮重构（基线 2da1772，归档 `docs/glass/baseline-2da1772.json`）**：
  - 自习室：恢复讲义时**目录与预测目标章同 tick 并发**（按最终哈希 URL 去重；230ms 模拟下起点差 P75 0ms、恢复可读 P75 487→247ms）；fetch 统一对响应头+正文读取超时/Abort；新增 `sd-content-ready` 匿名遥测（page/attempt/timings/result，无用户内容，不阻塞渲染与同步）；搜索索引拆为 `data/search/<id>.kb.<hash>.json` 与 `.q.<hash>.json`（讲义/题库只取所需，跨类型并行）；状态模板统一 `.study-state`，视觉表面显式 `data-glass`。
  - 主站：入场预热不再请求固定 `catalog/index.json`，改由 `sync-web-assets` 从自习室内联清单生成 `__XZ_STUDY_CATALOGS` 映射直接暖当前科哈希目录（跳过弱网/save-data/离线，学生跳过管理员 CSS 预取）；SW 可选预缓存 4 并发 + 单项 3.5s 超时/总预算 6.5s；课表只渲染当前 960px 断点可见视图、跨断点补渲染；待办清单改为外层单一 L2 + 平面行；13 个原生弹窗显式 `.dialog-close`；手机 AI 欢迎 4 卡片恢复 2×2；待办搜索为统一胶囊 L1；弹窗胶囊控件内边距统一 16px、空态/占位同色；`ui_confirm/ui_prompt` 统一紧凑布局。
  - 公共控件：`pearl.css` 统一焦点（L1 focus-within 保留内影 + 蓝环，其余 outline）、无模糊/暗色/减弱动画回退、L4 紧凑菜单；`controls.css` 重写为搜索外壳 L1、独立 `xz-field` L1、首页 AI L1/L3、分段轨道 L1 + slider 唯一 L3、下拉触发 L1(表单)/L3(筛选) + L4 菜单；`slider.js` 重绑先销毁旧实例、每容器最多一枚滑块、destroy 回收。
  - 后端/同步：`/sync/home` 通知与待办统计并行（60ms 模拟约 123→63ms，口径与 partial 不变）；`sd-host` 合并并行 pull 并 2s 安全复用已验证状态（切号/刷新/离线/dirty/前台恢复强制重验，无修改零 PUT）；本地预览样例 JWT `sub` 与 `/api/status user_id` 统一并校验 Bearer 身份（修复演示登录「无法确认登录账号」），旧无效 token 返回 401。
  - 指标：10 份 CSS `!important` 2609→2443（≤2609 不允许增长；第三轮建议目标 1505 尚差 938，剩余集中在 style 1743 / page-ai 456 等旧材质桥接，未凑数）；`css-rules-check --strict --baseline docs/glass/baseline-2da1772.json` errors 0 / warnings 0；`measure-v3.cjs` 可重算体积/深比较题块；`gate` errors 0；SW `xiaowu-zhili-v1237`。
- **第四轮重构（基线 495ef81，归档 `docs/glass/baseline-495ef81.json`；台账 `fourth-round-migration.tsv` / `fourth-round-pageart.tsv`）**：
  - 移动 P0：登录主题开关统一为 `top: calc(var(--safe-top) + var(--auth-toggle-gap))`（≤900 14px / ≥901 24px，`--safe-top` 取 `env(safe-area-inset-top)` 与原生注入较大值），4 组安全区模拟 14/46/46/58px，聚焦/切换密码/注册/键盘开合不漂移（真机待验）。**手机端（≤900px）登录蓝底完整保留原 124% 居中满幅平铺设计，仅改开关位置**；`#sidebar` 抽屉保留半透明磨砂（浅 `rgba(248,250,253,.72)` / 深 `rgba(12,17,27,.80)` + 高光，`blur(22px) saturate(165%)`），删 `100vmax` 阴影遮罩只留 `#sidebarBackdrop` 一层，桌面 >1000 仍为原 L3。
  - 桌面登录：≥901 左卡 `#auth .hero` 统一为公共 L2（去蓝底/蓝边/蓝影/内卡，三行功能图文平面化；`data-glass="2"` 断点同步），右卡 `#authForm` 原 L4 与 ≤900 手机登录不变。
  - 全站统一：`#userProfileBtn` 冷雕迁入 `pearl.css` 共享 `[data-glass="3"][data-finish="identity"]`（28 状态与基线 0 材质差异，1120/1121 收缩与暗色保留）；制度/通知卡 hover 不跨级，AI 气泡工具/用户操作/欢迎快捷/会话按钮 L3、会话菜单与筛选菜单 L4、筛选下拉 L3/录入 L1，统计环标签去内卡，课表去类型专属阴影并保留语义色，目录按用途拆分；自习室弹层统一公共 L4 圆角/边框/材质（嵌入态 `html.study-lock` 下 `#studyFrame` 固定铺满视口，弹窗底部不再被裁）。
  - 自习室保护：白 L3 非吸顶工具条 `.study-bar`、`.study-sync-pill`、单层 L2 阅读/题卡/整卷、暖纸、`.study-state` 均保留；15 科 `pageArt` 彩色 SVG 动画逐科验收 15/15（浅/暗/390 无横滚/切换返回/减少动态，证据见 `fourth-round-pageart.tsv`）。
  - 指标：10 份 CSS `!important` 2443→2233（净降 210；`pearl.css`/`controls.css` 仍 0、无 `@layer`），其中 `style.css` 1743→1610、`page-ai` 456→421、`page-knowledge` 90→79、`page-schedule` 98→80、`page-admin` 26→24、`page-misc` 19→8，自习室 `sd-core.css` 10、`sd-theme-bridge.css` 1；`css-rules-check --strict --baseline docs/glass/baseline-495ef81.json --max-important 2443` errors 0 / warnings 0；`gate` errors 0。
- **拆分脚本**：`tools/split-studydesk.mjs` 的入口模板已同步共享三件套与版本号；禁止对拆分后的源码直接重拆。

---

## 三、项目文件清单

```text
xiaowu-zhili/
├── frontend/             # 前端静态站点（部署于站点根目录）
│   ├── index.html        # 全站页面结构、SVG 图标 Sprite 与 3D 液态玻璃翻书启动页
│   ├── style.css         # 基础/共享/跨页样式（页面专属规则已保序拆出到 page-*.css）
│   ├── page-*.css        # 按页样式：page-misc（入口加载）、page-ai / page-knowledge / page-schedule / page-admin（按需加载）
│   ├── app.js            # 全站前端交互、超级课表、智慧工具箱与 AI 流式问答逻辑（含按需分包加载器）
│   ├── app-tools.js / app-sched-ui.js / app-schools.js  # 按需加载分包（校园工具 / 课表导入 / 高校名录）
│   ├── config.js         # 后端 API 地址配置（window.XZ_CONFIG）
│   ├── android-bridge.js # Android WebView 桥接、安全区适配、课表与小组件数据同步
│   ├── sw.js             # PWA Service Worker 离线与静态资源版本缓存
│   ├── manifest.json     # PWA 应用清单
│   ├── _headers          # Cloudflare Pages 静态资源长缓存与安全响应头规则
│   ├── version.json      # Android 客户端在线检查更新清单
│   ├── icon-192.png      # PWA / 桌面图标（192×192）
│   ├── icon-512.png      # PWA / 桌面图标（512×512）
│   ├── studydesk/        # 学业自习室（同源 iframe 应用：外壳 + 核心样式 + 业务 JS + 脱敏题库 data/subjects.js；sd-host.js 负责主题 / 云同步 / 原生工具条桥接）
│   └── xiaowu-zhili.apk  # Android 伴侣应用安装包（托管于站点根目录，供 App 在线更新与官网下载）
├── tools/                # 维护脚本：split-studydesk.mjs（单文件拆分）、normalize-study-data.mjs（题库脱敏 / 合并 / 统一命名）、
│                         #   split-subjects.mjs（自习室按学科拆分）、sync-web-assets.mjs + web-assets.manifest.json（Web 资源内容哈希版本与预缓存清单生成）
├── backend/
│   ├── workers.js        # Cloudflare Worker 后端（含 117 份内置校规库、AI 代理与 D1 接口）
│   ├── migrations/       # D1 部署迁移（0001_init.sql 与 ensureSchema 一致、可重复执行，写入 schema_meta.version）
│   ├── scripts/          # build-chunks.mjs（知识库分块）、seed-initial.mjs（生成幂等管理员/演示数据 SQL）
│   ├── wrangler.json     # 生产环境 Worker 配置（D1 绑定与运行变量）
│   └── staging/          # 预发布环境（X-Staging-Key 网关包装层 + 独立 wrangler 配置）
├── android/              # 原生 Android 伴侣 App 工程（签名密钥与 keystore.properties 仅本地保留）
└── README.md             # 本文档
```

---

## 四、AI 校务指南工作流

发起提问后，`worker.js` 按以下管线处理：

1. **意图路由**：自动识别校内事务、学业奖助、课表查询、通知拆解或通用闲聊。
2. **校规制度库优先检索**：对内置 117 份官方制度与管理员自定义补充制度做关键词与语义加权检索，精准定位条款并回标文件编号与原文链接。
3. **官网联网溯源（可选）**：当联网开关开启且库内信息不足时，调用 DeepSeek 官方 Search / Fetch 通道优先检索 `site:xawl.edu.cn` 官网一手正文，并进行 6 小时搜索缓存 / 24 小时正文缓存以控制成本。
4. **流式生成与防幻觉校验**：SSE 流式返回思考过程与结构化回答，支持随时停止、重新生成与续写；仅保留真实存在于检索结果中的链接，防止模型编造 URL。
5. **可执行闭环**：自动提取关键办理步骤与课表/待办写操作确认卡片，用户确认后即可一键写入个人待办或超级课表。

---

## 五、部署指南（已接入仓库自动部署）

本项目前后端均由本仓库自动部署，域名沿用 `messageweb.xyz` 与 `api.messageweb.xyz`：

| 组件 | 目录 | 部署方式 | 触发条件 |
|---|---|---|---|
| 前端静态站点 | `frontend/` | Cloudflare Pages（Git 集成，构建输出目录 `/frontend`，无需构建命令） | push 到 `main` |
| 后端 Worker | `backend/` | GitHub Actions 运行 `wrangler deploy` | push 涉及 `backend/**` |
| 预发布 staging | `backend/staging/` | GitHub Actions 手动触发（`Deploy Staging Worker`）：`X-Staging-Key` 网关 + 独立 D1 库 `xiaowu-staging` + 复用 R2 知识库；需在 Actions Secrets 外由 Cloudflare 侧配置 `STAGING_ACCESS_KEY` / `JWT_SECRET` / `DEEPSEEK_API_KEY` | `workflow_dispatch` |

### 1. 前端（Cloudflare Pages）

- Pages 项目 `frontend-code-for-the-school-administration` 已绑定本仓库，生产分支 `main`，构建输出目录 `/frontend`，自定义域名 `messageweb.xyz`
- 发版提醒（T4 内容哈希版本化）：改完前端资源后运行 `node tools/sync-web-assets.mjs`（CI/自检可用 `--check` 仅校验）。脚本以 `tools/web-assets.manifest.json` 为单一清单，按每个文件内容 sha256 前 8 位写入 `?v=<hash>`（未改文件 URL 不变，复用旧缓存），并回写两个入口 HTML、`index.html` 内联懒加载映射（`window.__XZ_LAZY_ASSETS`，`app.js` 不内嵌分包哈希，只改懒加载文件时 `app.js` URL 不变）与 `sw.js` 的 `CACHE_NAME` / `CORE_ASSETS` / `OPTIONAL_ASSETS`；发布摘要同时覆盖入口 HTML 回写后的最终字节、无版本清单与 `manifest.watch` 文件，任一变化缓存序号自动 +1（重复运行幂等）
- 按需加载分包：JS `app-tools.js` / `app-sched-ui.js` / `app-schools.js`（首次进入对应功能时加载）；CSS `page-ai.css` / `page-knowledge.css` / `page-schedule.css` / `page-admin.css`（进入对应页面时加载，未就绪先隐藏页面再揭示）；`page-misc.css`（首页/通知/待办/自习室/工具页共用）随主入口加载。`style.css` 仅保留基础/共享/跨页规则
- 首页摘要（T2c，默认开启）：首屏只请求 `POST /api/sync/home`，通知/待办完整列表在进入对应页面、搜索或 AI 操作时按需加载；`/?home_summary=0` 或 `localStorage.setItem("xz_home_summary","0")` 可关闭回退旧 `/api/sync/boot`；旧后端 404/405/501 时本会话自动回退一次。若 `partial` 标明部分区块失败：首次失败显示占位与重试（不把未知写成 0/暂无），有上次有效值时保留旧值并提示「待更新」
- 页面样式按需加载失败或 2.5s 超时会移除失效 `<link>`、重置状态并提示，再次进入可重试；打开制度原文弹窗会显式准备 `page-knowledge.css`
- 自习室启动与数据（任务 1～3）：
  - `studydesk/index.html` 内联启动清单 `#sd-boot-manifest`（约 2.3KB gzip，正常路径不请求 `data/subjects/index.json`），每科含 `path/hash/catalog/kb/search/papers/hasKb/questions` 等元数据（`tools/split-subjects.mjs` 生成，幂等；保留上一代文件供旧标签页过渡）。
  - **总览只取目录**：`data/catalog/assets/<id>.<hash>.json`（独立 `assets/` 只放哈希文件，整目录长缓存；含章节/讲义小节/整卷映射、题目 `id/chapter/type/a` 最小判题信息与 `topicCounts`，不含题干/选项/解析/正文）；新用户进入只加载当前科目录并直接渲染总览与统计（缺判题信息显示「待计算」，不写 0）；宿主工具条 `hasKb/paperCount/totalQuestions/searchKind` 来自清单元数据，不依赖整科；总览切科只取目录。点击章节/开始刷题/整卷/错题在**同一次点击**内按需加载后续数据后到达目标，失败保留原画面可重试。
  - **讲义按章分包**：`data/kb/<id>.<chapterId>.<hash8>.json`（物理 6 / Java 14 / 数据库 11 = 31 章）；直接恢复讲义只请求「清单 + 当前科目录 + 目标章」，不请求题库/其他章/搜索索引；跨章导航按需加载缺失章并缓存，迟到响应不覆盖新选择；讲义页不加载题库也可阅读/记笔记/标学完，自测题点击后再懒加载题库，练习计数取自目录。
  - **题库按章/题块按需**：`data/subjects/<id>.<hash>.js` 仅保留轻量筛选索引与元信息（`questions:[]` + `questionIndex`，不含题干/选项/解析/讲义正文）；真实题目拆为 `data/questions/<id>.<blockId>.<hash8>.json`（159 块，单块最大约 38.8KB gzip）：分章练习只加载当前页 20 题所需块，整卷只加载本卷块且完整后计时，错题/收藏按记录 id 定位涉及块，搜索/讲义自测题/导出打印按需补块；切页/切章/切筛选/失败清理在途 Promise 可重试，迟到响应不覆盖新状态。
  - **搜索索引按需**：`data/search/<id>.<hash8>.json`（15 科，含完整原搜索字段）；首次在讲义/题库输入搜索词时加载当前科索引，未就绪显示加载中、不误报 0 结果；命中结果与原全文检索一致，点击讲义命中按需加载目标章。索引体积较大（物理/Java/数据库约 414/494/488KB gzip），仅在搜索时获取。
  - 加载占位 2s 后更新具体阶段、8s 后给出重试/回到总览；致命失败经 `sd-fatal` 展示错误页（不进入正常 ready）；目标脚本/KB 章/搜索索引 404 时每页面至多拉取一次 `subjects/index.json`，版本不同则替换清单重试一次。
  - `sw.js` 对 `?v=` 与内容哈希文件（分科 JS、目录、KB 章、搜索索引）缓存优先，对无版本清单/外壳先用缓存并后台刷新；所有缓存写入纳入生命周期且吞掉配额错误，核心预缓存失败保留旧版接管；`frontend/_headers` 仅对 `/studydesk/data/{catalog/assets,kb,search}/*` 与哈希分科 JS 设一年 immutable，固定名 `index.json`/入口保持可重新验证；主站自习室入口悬停/聚焦/触摸时仅预热入口 HTML 与 `catalog/index.json`（跳过 save-data/离线，不预取整科）
- 自习室同步保护（任务 0）：`sd-host.js` 在读取本地进度前校验归属 / rev / 校验和；无有效本地副本强制完整 GET（不依赖 304），恢复失败保留原记录与 verified 并阻止默认 PUT / 退出 flush；仅真实用户修改才置脏并防抖上传；离线修改按账号保存 pending，恢复后与远端合并；冲突保留本地与远端两份、有限次重试后冻结自动推送；切账号 / 登出使迟到响应失效。`PUT /api/study/sync` 改为按 `user_id + base_rev` 原子条件更新 / 首次仅 `INSERT ... ON CONFLICT DO NOTHING`，受影响行数为 0 时返回 `{conflict:true, rev, records, updated_at}`
- `config.js` 中 `API_BASE` 指向后端：`https://api.messageweb.xyz/api`

### 2. 后端（Cloudflare Workers + D1）

- Worker：`backend-code-for-the-schoold-aministration`（沿用线上既有实例，勿随意改名，否则需重新绑定自定义域名）
- 生产配置集中在 `backend/wrangler.json`：D1 绑定 `DB`、AI 绑定 `AI` 与运行变量；`keep_vars` 已开启
- **密钥（JWT_SECRET / DEEPSEEK_API_KEY / ADMIN_PASSWORD）只存在 Cloudflare 后台，仓库中永远不出现**；修改密钥请到 Worker 的 Settings → Variables and Secrets
- 明文变量以 `backend/wrangler.json` 为单一真相源：在 dashboard 直接修改的值会在下次自动部署时被仓库配置覆盖
- GitHub 仓库需配置 Actions Secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`

Worker 运行变量说明：

| 变量名 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `DB` | D1 绑定 | 是 | 主数据库绑定，名称固定为 `DB` |
| `KNOWLEDGE_R2` | R2 绑定 | 是 | 校规知识库存储桶 `xiaowu-knowledge`；CI 自动将 `backend/knowledge/base.txt` 同步为 R2 对象 `knowledge/base.txt`（原文兜底）与 `knowledge/base.txt.gz`（gzip 压缩，主读取对象）。Worker 在请求入口加载：Single-flight 去重 + 隔离实例内存缓存 + 边缘 Cache API 5 分钟缓存 |
| `JWT_SECRET` | Secret | 是 | 登录态 JWT 签名密钥（建议 32 位以上随机串） |
| `DEEPSEEK_API_KEY` | Secret | 是 | DeepSeek AI 对话、多模态与联网搜索密钥 |
| `ALLOWED_ORIGINS` | 变量 | 否 | 允许跨域的前端域名列表，逗号分隔 |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_DISPLAY_NAME` | 变量 / Secret | 否 | 初始管理员账号（默认 `admin` / `系统管理员`） |
| `AI_BASE_URL` / `AI_MODEL` / `AI_API_KEY` | 变量 / Secret | 否 | 自定义模型网关地址、默认模型及备用 Key |
| `DEMO_SEED` / `DEMO_USERNAME` / `DEMO_PASSWORD` | 变量 / Secret | 否 | 演示数据开关与演示学生账号 |
| `SCHEMA_MIGRATED` | 变量 | 否 | 设为 `1` 时请求路径不再建表/补写管理员与演示数据，仅读取 `schema_meta.version` 做诊断（未设置时行为与旧版一致）。**生产 `backend/wrangler.json` 已设为 `1`**：启用前已在生产 D1 执行 `backend/migrations/0001_init.sql`（新增 `schema_meta`，version=1，其余表结构不变）并完成 D1 备份（R2 `xiaowu-backups/backups/`）；迁移可用 `wrangler d1 execute DB --remote --file backend/migrations/0001_init.sql` 重复执行，初始数据用 `node backend/scripts/seed-initial.mjs …` 生成幂等 SQL |

### 3. 部署自检

访问 `https://api.messageweb.xyz/api/health`，确认返回：
```json
{ "ok": true, "database_configured": true, "jwt_configured": true, "ai_configured": true, "platform": "Cloudflare Workers + D1" }
```

---

## 六、核心 API 与数据表

### 常用接口

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| `GET` | `/api/health` | 公开 | 部署健康检查（完整诊断，首次会加载知识库） |
| `GET` | `/api/status` | 公开 | 轻量运行状态（`ai_configured` / `ai_name` / `database_configured` / `jwt_configured`；不初始化知识库、不查 D1） |
| `POST` | `/api/sync/boot` | 登录 | 旧版首屏聚合（一次鉴权并行读 me / notices / tasks / schedule；旧客户端继续使用） |
| `POST` | `/api/sync/home` | 登录 | 首页摘要（`me` / `stats` / `recentNotices` 最新 3 条短摘要 / `schedule` / `partial`；统计口径与旧列表一致：通知 LIMIT 200、待办 LIMIT 500） |
| `POST` | `/api/auth/register` / `/api/auth/login` | 公开 | 注册 / 登录并签发 JWT |
| `GET` / `PATCH` | `/api/me` | 登录 | 获取个人信息 / 修改显示姓名与密码 |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/notices` | 登录 / 管理员 | 通知公告查询、发布、编辑与删除；`GET /api/notices/:id` 按 id 取通知原文（首页摘要 AI 解读前按需补取） |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/tasks`（含 `/batch`、`/complete-all`、`/completed`） | 登录 | 个人待办增删改、批量导入与状态清理 |
| `GET` / `POST` / `DELETE` | `/api/knowledge` | 登录 / 管理员 | 校规制度库检索与自定义补充制度管理 |
| `GET` / `PUT` | `/api/schedule` | 登录 | 个人超级课表同步读写 |
| `GET` / `PUT` | `/api/study/sync` | 登录 | 学业自习室做题进度整包同步（`rev` 单调递增；`base_rev` 落后返回 `{conflict:true, rev, records}`；上限 480KB；GET 返回 `ETag: "sd-<rev>"`，客户端确认本地有该账号该 rev 完整副本时带 `If-None-Match` 可得 304 且不读取 records） |
| `POST` | `/api/ai/ask` | 登录 | AI 校务指南 SSE 流式问答（支持图片/联网/续写） |
| `GET` / `PATCH` | `/api/users` | 管理员 | 用户列表与角色权限管理 |
| `GET` | `/api/stats` | 管理员 | 平台运行概览与校务治理统计洞察 |

### 核心数据表（D1）

- `users`：`id`、`username`、`display_name`、`password_salt`、`password_hash`、`role`、`created_at`（密码采用 PBKDF2 加盐哈希存储）
- `notices`：`id`、`title`、`category`、`audience`、`body`、`deadline`、`publisher_id`、`created_at`
- `tasks`：`id`、`user_id`、`notice_id`、`title`、`due_date`、`status`、`created_at`
- `schedules` / `custom_docs`：个人课表云端持久化与管理员自定义补充校规存储
- `study_sync`：`user_id`、`records`（脱敏后的做题进度 JSON）、`rev`、`bytes`、`updated_at`（学业自习室按账号同步）

---

## 七、隐私安全与常见问题排查

- **隐私边界**：聊天历史、收藏记录、课表本地缓存均按登录账号隔离存于浏览器 `localStorage`，退出账号即自动清理；AI 提问不落库至非必要第三方。
- **前端改完没生效**：请同时检查 `index.html` 的 `?v=` 版本号与 `sw.js` 的 `CACHE_NAME` 是否已递增，并在浏览器中刷新激活新 Service Worker。
- **接口报跨域错误**：检查 Worker 变量 `ALLOWED_ORIGINS` 是否包含当前访问域名（不带末尾斜杠）。
- **AI 请求一直转圈或失败**：先检查 `/api/health` 中 `ai_configured` 是否为 `true`，再确认 `DEEPSEEK_API_KEY` 余额与配额正常。
