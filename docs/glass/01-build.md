# 执行手册 · 从基线到可复验候选版

## 约束和优先顺序

目标是重写全站网页中重复、嵌套、相互覆盖的材质与交互样式。按照用户明确要求、仓库 README 第二节、[组件规范](02-components.md)、本手册的顺序裁决。旧版截图只用于定位缺陷和保护有效功能。指导值与既有偏好冲突时保住用户偏好，差异写进决策记录。参考提交为 `4c1c32ffa40284b225c7cb8352260d853c84bfb2`。文件路径相对仓库根目录。行号会漂移，用函数名和类名定位。

**边界**　保留原生 HTML、CSS、JavaScript、同源 iframe 和无构建部署。允许为去壳、无障碍、状态同步、组件复用、页面尺寸和资源缓存修改相关模板与 JS。保留题库、题目顺序、讲义内容、考点、公式、成绩计算、账号与同步逻辑、现有 API、存储键和 Android 桥协议。不得以删除功能、隐藏出错界面、清空本地数据、降低测试断言、引入另一套组件框架来达标。不改 backend、凭据、APK、原生应用或生产配置，不推送部署。已有用户改动原样保留。与本次无关的旧缺陷另列，不扩大修复范围。

## T00 取得基线

1. 从仓库根运行以下命令。使用独立工作分支或工作副本，记录已有未提交变更。不要覆盖现场。下文的 `$out` 每轮使用不同路径，验证过程中保持不变。
   
   ```powershell
   git rev-parse HEAD
   git status --short -uall
   node --version
   $out = Join-Path (Split-Path -Parent (Get-Location).Path) ("glass-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
   New-Item -ItemType Directory -Path $out
   node docs/glass/check.mjs audit "$out/before.json"
   node docs/glass/check.mjs init "$out/build.json"
   ```
2. 按 [入口说明](README.md) 启动本机预览。用同一设备、字体、缩放、主题、内容和侧栏状态建立 before 图组。必留 B01–B10，另留每个页面、弹窗、动态浮层和独立自习室的正常态。记录原有失败，不把旧图当目标。
3. 同时查静态标记、动态模板、脚本写入和 CSS。做一份组件台账，每行列出入口、模板定位、绘制元素、层级、变体、状态、响应式、旧规则位置、目标文件、对应测试、是否迁完。列表内嵌卡、通用输入覆盖、固定宽度、隐藏逻辑、暗色覆盖、伪元素与内联样式分开统计。
   
   ```powershell
   rg -n --max-columns 200 --max-columns-preview 'pearl-|backdrop-filter|box-shadow|!important|@media|@supports' frontend -g '*.css'
   rg -n --max-columns 200 --max-columns-preview 'style=|cssText|setProperty|createElement|innerHTML|insertAdjacentHTML|<style' frontend -g '*.html' -g '*.js' -g '!subjects.js'
   rg -n --max-columns 200 --max-columns-preview 'sd-embedded|data-kbwidth|data-kblayout|kb-mini-seg|lg-slide-|studyPage|studyFrame' frontend -g '!subjects.js'
   ```
4. 参考基线为 3 份 CSS、4,971 处非注释 important、13 个页面区块与 13 个静态 dialog。基线不同要说明差异，用当前工作树实际值继续。audit 里 errors 是迁移待办。先记录、后修改。

## T01 建立单一材质源

依赖 T00。改 `frontend/pearl.css`、`controls.css`、两个入口和被替换的旧规则。先让主站和自习室同时认识公共样式，按组件移交绘制权。

1. 从 style.css 开头和暗色区迁出画布、L1–L4、语义色、焦点、圆角、动效。查找每个变量全部写入点；滚动条、代码高亮等阅读专用语义可本地保留。主站 html.dark、自习室根 data-theme=dark 指向同一组变量。独立暖纸只改变阅读底与墨色。解除深色光斑。
2. 两个 HTML 均直接加载同一版本的共享文件。以站点根为部署路径，主站与子页解析出的共享 URL 必须相同。推荐顺序为 pearl.css → controls.css → 页面布局 CSS → 仅子页加载嵌入规则。保留启动首屏所需的极小内联部分，检查 index.html 顶部 style 和 android-bridge.js 注入样式。
3. 使用扁平规则和组件局部变量。优先不引入新级联层。切勿把新样式单独塞进低优先级的层，再用 important 补救。每接入一个组件，同批删除原始外观、后追加版本、主题桥重绘、暗色复制和 JS 内联常量，保留几何及必要的动态值。
4. 为 L1、L2、L3、L4 分别做一个最小可视样例，放在站点部署目录外或实际页面内复用现有实例。验证两主题的基底、边缘、文字、禁用与降级。到此只完成材质源，不能声称全站迁完。

## T02 先迁公共交互，再接讲义

依赖 T01。每批保留可运行的中间版本。

| 任务 | 原始定位与改法 | 复测 |
|---|---|---|
| T02a 搜索 | style.css 中 .search-box、.toolbar input、学校搜索、任务搜索、全局搜索及 #studyPage 控件规则一起查。删除约 16301 行起的透明例外。输入外壳承接焦点，内部输入无材质。检查清空按钮和搜索原生取消按钮不能重复 | A02、B03、P03、P05、F05、F12 |
| T02b 下拉与日期 | app.js 的 enhance_selects、sync_xz_select 和日期增强函数。按表单或工具栏显式选择 L1/L3，将标记写在真实可见 trigger；菜单 L4。保留原 select 的值、change、禁用、可访问名称，避免隐藏副本可 Tab。子页小节筛选复用同一规范 | A03、A10、F14 |
| T02c 控制器 | 从 app.js 的 init_sliding_glass_pills 提取 bindSlider 及同步能力到 frontend/slider.js。主站保留 setupAll、study_bind_sliders 和旧调用入口，子页独立初始化，同步脚本在各自业务脚本前就绪 | A05、A07、B04、B07 |
| T02d 讲义壳 | index.html 的 studyPage、studyBar、studySubbar、studyViews、studyKbSeg、studyModeSeg 和 studyMorePop。工具条改透明排版，取消负边距造成的错位，多余 auto 间距只留一处，菜单及手机入口保留。检查 study_apply_state 的显隐和 ARIA | B10、C05、C13 |
| T02e 正文 | sd-app.js 的 topicCard、reader、chapterText；sd-core.css 的 .reading、.primer、.reading-grid；sd-theme-bridge.css 第 235–275 行。保留 article 和锚点、语义标题、手风琴及练习目标。清掉分节内层边线、阴影、底色、重复限宽、叠加 margin 和纯装饰包裹。检查 ::before / ::after | B01、B02、B09、C04 |

**滑块生命周期**　将初始化、重新测量、销毁分开。每个容器最多绑定一次；激活逻辑只由原业务状态更新。按钮保留文字和焦点环，滑块负责唯一选中底。首次显示、隐藏恢复、字体加载与 resize 后直接落位，真实切换才播放过渡。尺寸未就绪时用静态选中态，滑块可见后下一帧不允许重绘第二层。重建节点时取消旧帧、事件、观察器和数组中持有的引用。resize 只在尺寸变化时写值。不要从 iframe 调用父文档私有 DOM。保留侧栏和底栏专有导航效果。

## T03 统一讲义宽度、模式和滚动

依赖 T02。优先复现 B05–B09 后修改。

1. 宿主 `.wrap` 上限 1240px，子页还有 main-stage、kb-doc 与各子块限制。通过现有 sd-state 的 view 和当前路由仅给活跃讲义页声明布局状态；退出、重载及视图切换时还原。宿主只提供可用空间，子页以 kbContainer 一处限定阅读宽度。学科工具条保持对齐且不随每次改宽度反复跳动。不得全站取消 max-width。
2. 将 reader 中的 kbLayoutBar 与 buildAppearBody 的宽度和栏数选项改为同一生成函数，使用现有 setPref、applyPrefs。保留 sd_kb_width、sd_kb_layout、sd_density、sd_size 及原值。选中态、实际生效栏数、是否可用分开管理。按 iframe 实际 CSS 宽度判断 1060px 阈值；速记等不支持双栏的场景不展示虚假双栏状态。恢复宽屏或精讲后还原偏好。
3. 只改宽度时更新属性与选中项，避免重建整章。布局或内容必须重建时记录最近可见锚点、偏移、焦点和未提交输入；渲染后等高度同步再还原。目录跳转和主动换节仍按目标定位。保留紧凑/均衡/宽松密度，不能让密度再次截断指定阅读宽度。
4. 嵌入态根标记与双栏属性在同一元素。用同根条件或同根布局变量切换，退出独立态不要残留。检查 sd-host.js 的高度上报、遮罩、滚轮转发，宿主 study_set_height、study_set_viewport、study_report_scroll、study_scroll_to 与 study_toggle_fullscreen。正常滚动宿主负责，全屏由全屏容器负责，模态打开时只让其内容滚动。避免高度反馈循环、滚轮加倍和关闭后锁滚。
5. 保留 xz-init、xz-theme、xz-cmd、xz-measure、xz-scroll 与 sd-ready、sd-state、sd-height、sd-overlay、sd-scroll-to、sd-sync-status 的语义、校验与时序。不得把消息体里的令牌写进报告。

**样板门槛**　B01–B10 对应的所有环境通过，附同条件前后图和计算值。失败项先修再扩散。设备或外部服务阻塞时记录 BLOCKED，可继续不受影响的开发，结论保留。

## T04 完成自习室所有分支

- `renderOverview` 的 hero、目录、专题、进度、整卷入口。检查 rows 和 statBox 同节点时只绘一次。列表行、summary 和 details 不画套卡。
- `renderKB` 的普通 reader、数据库 db 独立路径、无讲义分支 renderQuizKbEmpty、检索与空状态。核对宿主在数据库下的展开文案，不让覆盖层吞掉警示、勘误及代码主题。
- `renderBank`、`renderQuestionCard`、分屏、整卷、结算、错题、主观自评、选项、收藏与笔记。表面按语境分配，禁止一条规则把所有题内段落和按钮都变成卡片。
- 打开 `appearPop`、`prefsModal`、`answerSheet`、`kbQuickDrawer`、备份与导出。保留打印专用内容和独立自习室的导航。处理 `sd-core.css` 第 1122 行后的第二套控件定义；逐条判断，后段仍有业务布局和打印逻辑，不能整段截断。主题桥最终只管嵌入模式。复测全部 C 与 B。

## T05 全站迁移批次

每行完成后跑相关 A、P、F 和本次改动影响到的 B。全站共享规则改动后，回看上一批页面。主站模板同时查 index.html、app.js 和运行时注入，单改静态标签不算完成。

| 批次 | 入口 | 必须保留 |
|---|---|---|
| 5a | 启动、登录注册、侧栏、顶栏、底栏、homePage、全局搜索和资料 | 启动书本、账号切换、Ctrl+K、菜单收折、主题与快捷入口 |
| 5b | noticesPage、tasksPage、knowledgePage | 过滤、编辑、收藏、日期、制度正文、字号、移动端阅读与管理员入口 |
| 5c | schedulePage、schedtoolsPage | 桌面矩阵、手机课表、日期条、换周、课表录入、导入导出与作息 |
| 5d | aiPage、parserPage | 高校与模式、聊天历史、流式答复、工具舱、附件、输入、停止、待办拆解 |
| 5e | academicPage、guidePage、toolboxTopbar | 工具切换、绩点课程录入、资格自查、向导文书与复制操作 |
| 5f | usersPage、analyticsPage、其余浮层 | 权限显隐、长表、危险操作、空态和错误反馈。按 F01–F14 逐一销项 |

## T06 清理、版本与交付

1. 查找同语义多份 CSS、深层选择器、主题分叉、写死样式和过期注释。只删有代码引用和运行时证据支持的无效规则。打印、浏览器兼容、强制隐藏等例外需逐条记录选择器、理由、替代尝试和复测用例。补全组件台账及 README。
2. 两份 HTML 的本地 CSS / JS 加版本，变更文件递增版本。保留题库按需缓存。同步 sw.js 的 CACHE_NAME 和 ASSETS，检查 /studydesk/ 与 /studydesk/index.html 两个导航键及更新时旧 HTML 引用。_headers 的缓存规则按资源版本配置。同步 tools/split-studydesk.mjs 的入口模板，禁止在当前源码上直接重拆。缺原始单文件时单独验证模板输出及顺序并注明未做完整重生成。
3. 运行 [验收规程](04-review.md)。打包候选代码差异、完整新文件、截图、计算值、组件台账、缺陷与例外、测试报告。只含本次变更。交付标记清楚候选版本及对应基线。不要为生成补丁而暂存用户的其他修改。
4. 退回某批时用该批独立差异在副本逆向验证，恢复配套 HTML、CSS、JS、脚本模板及缓存清单。发布过的版本回退时使用新的缓存名和资源版本防止命中坏缓存。保留所有用户数据和原有改动。禁止全仓重置。
