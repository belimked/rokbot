# 客户端界面优化 v2（首批）设计说明

基线：`feat/bot-office`（b9862ef，桌面 1.7.x recipe，已发布为 1.8.0）。分支：`feat/client-ux-v2`。

目标：普通用户只看到「招学徒、交代活」，看不到技术概念。本文说明首批每一条怎么落地、动哪些文件、Host 下发什么、有什么风险。

## 1. 总体做法

三层，各管各的：

| 层 | 文件 | 做什么 |
| --- | --- | --- |
| Host | `host/server/client-features.mjs`（界面开关表）、`host/server/experts.mjs`（专家）、`host/runtime/expert-recipe.mjs`（读出可克隆的部分）、`host/server/run-limit.mjs`（空位） | 下发开关与文案；管理页配置；从已有的克隆出新的；告诉客户端「有空位／要排队」 |
| 客户端主进程 | `mac/clients/desktop/ux-bridge.mjs`、`main.mjs`、`preload.cjs`、`notifications.mjs` | 把上面几个接口转给界面；系统通知的开关 |
| 客户端界面 | `mac/clients/desktop/apprentice-ux.cjs`（桌面由 `apprentice-ux-loader.cjs` 装入，Web 由 `web/client/bridge.js` 装入；样式也在这个模块里） | 「＋」菜单、名单状态、顶栏、空状态、等待卡、正式按钮、专家列表、入口显隐、换词 |

**界面层不改 recipe。** 仓库里已有两种改界面的方式：recipe 锚点补丁（办公室、画布）和预加载层的界面模块（`group-create.cjs`、`tasks-proactive.cjs`、`composer-assist.cjs`、`bot-profile.cjs`）。首批全部用后一种，理由：

- 一份代码同时用于 Windows、macOS、Linux 和 Web，行为一致；
- 办公室的 22 个 recipe 一个字节不动，`build.mjs --check` 继续通过，1.7.x 办公室不会被带坏，`supported.json` 与 Web 的 `renderer-patches.mjs` 也不用重新固定 sha；
- 这些改动本质是「遮住、换词、加一层」，不需要进到官方组件内部。

代价：依赖官方界面的类名（`.sand-agents-sidebar`、`.sand-agent-item`、`.sand-chat-header`、`.sand-prompt-form` 等，现有模块已在用）。找不到锚点时一律不动原界面，不报错。

## 2. 界面开关表（公1、公6、连1–连3、群1）

### 2.1 下发

`GET /local/features` 的回复在原有 `features` 旁边加一个 `interface` 对象。旧客户端只读 `features`，不受影响；新客户端连旧 Host 时拿不到 `interface`，用内置默认值。

```jsonc
{
  "features": [ /* 原样 */ ],
  "interface": {
    "version": 1,
    "show": {
      "apps": false,          // 左栏底部「连接应用」及其面板（连1、连3）
      "manageApps": false,    // 「管理插件和技能」入口与页（连2）
      "groups": false,        // 左栏顶部双人图标（群1）
      "experts": true         // 「＋」菜单里的「请一个专家」
    },
    "jobs": ["平面设计师", "文员", "跟单", "出图"],   // 岗位示例（新3）
    "contact": "",            // 管理员联系方式（主8），空则只写「请联系管理员」
    "text": { }               // 文案覆盖：键见 2.3，缺的键用内置默认
  }
}
```

读取规则（客户端 `normalizeInterface`，纯函数，有单测）：

- 整个对象缺失、不是对象、网络失败、JSON 坏了 → 全部用内置默认；
- 单个字段类型不对 → 只有这个字段用默认，其余照常；
- `jobs` 只取字符串，去空、截到 12 个字、最多 6 个，一个都不剩就用默认；
- `text` 只认已知的键，值截到 120 字；
- 上一次成功读到的表存在 `localStorage`（`rokbot.interface.v1`），下次启动先用它，Host 回了再换，所以启动不等网络、不白屏。

### 2.2 管理页

`GET /admin/api/client-features` 的回复加 `interface`（当前值）和 `interfaceDefaults`；`PUT /admin/api/client-features/interface` 保存。存在 `client-features.json` 的 `interface` 键里。管理页「功能推送」下加一节「界面入口」：四个开关、岗位示例（一行一个）、管理员联系方式。文案覆盖首版不做表单（方案原话「首版不做管理页」），要改直接改 `client-features.json`。

全 Host 一份，不分用户。

### 2.3 文案键与禁用词

内置默认文案集中在 `apprentice-ux.cjs` 的 `TEXT` 表（中英各一份），键如 `hire.title`、`hire.subtitle`、`expert.title`、`expert.subtitle`、`empty.title`、`empty.action`、`learning.badge`、`learning.card`、`room.free`、`room.queue`、`status.working`、`status.down`、`down.card`。

本批新增和改到的界面文字里不出现：Bot、Agent、MCP、Skill、技能、Token、并发、镜像、画像、连接器、插件、Host、模板、试用期、转正、额度。单测对 `TEXT` 中文表逐条检查。

官方界面里原有的这些词只在本批改到的地方换（「＋」的提示「新建 Bot」→「添加」、输入框占位）；名片页、设置页、市场整页属于第二批，不动。

### 2.4 入口显隐怎么做

`apprentice-ux.cjs` 把开关写成 `<html>` 上的属性（`data-rokbot-ux-apps="0"` 等），模块自带的样式按属性隐藏：

- `apps=0`：左栏的连接应用胶囊（`.sand-agents-sidebar [data-sidebar-marketplace]`）；
- `manageApps=0`：市场页上通往「管理插件和技能」页的入口卡（`.sand-plugins__installed-preview`；1.7.0 里那一页只从这里进）；
- `groups=0`：`[data-rokbot-group-create]`（我们自己加的双人按钮）。

只是不显示，不是权限拦截（方案原话）。

## 3. 「＋」两项菜单（主2、新2）

点「＋」（`button[aria-label="新建 Bot" | "New Bot"]`）时，界面模块在捕获阶段接住点击、Enter、空格，不让官方流程和办公室的创建弹窗打开，改为弹出自己的菜单：

```
┌──────────────────────────────────────┐
│ [学] 招一个学徒                        │
│      自己招一个，从头教它做你的活        │
│ [专] 请一个专家                        │
│      请一个已经会干活的来帮忙           │
└──────────────────────────────────────┘
```

- `role="menu"`，两项 `role="menuitem"`；↑↓ 移动，Enter／空格选中，Esc 关闭并把焦点还给「＋」，点外面关闭；
- 每项高 56px（点击区 ≥ 44px），标题 14px/600，副标题 12px、次要文字色（对比度 ≥ 4.5:1）；
- 颜色全部取官方变量（`--sand-bg-*`、`--sand-text-*`、`--sand-border-*`），深浅色跟随；
- `show.experts=false` 时只剩一项，点「＋」直接招学徒；`show.experts=true`（默认）时「＋」总是弹两项菜单，即使管理员还没勾选专家——这时「请一个专家」弹窗里说「还没有可以请的专家，请联系管理员」（用户 12-17 要求：＋ 必须能选学徒还是专家）；
- 办公室里自己的「添加机器人」按钮（`.rok-of button.rok-of__add`）同样接管：字改成「招一个学徒」，点它和点「＋」一样按 `show.experts` 弹两项菜单；在办公室里选「招一个学徒」（或没有菜单时）**接着打开办公室原来的「添加机器人」弹窗**（名字、岗位、职责、形象），由它创建，不再自动建「新学徒」（用户 12-17 要求）。实现：模块放行一次对办公室按钮的点击，让 office.js 的 `store.create()` 处理。recipe 不动：办公室的按钮由 `office.js` 画，单测盯住它的类名，类名一变就报错。办公室的添加弹窗本身还在代码里，只是没有入口了。

## 4. 招一个学徒（主1、主13、新1、新3、主12）

### 4.1 流程

点「招一个学徒」→ `rokbot-local:ux`（`action: 'hire'`）→ 主进程 `gateway.command('createAgent', { name: '新学徒', clientNonce, avatarShape, avatarColor, isKickstartRequested: true })` → 拿到 id 后 `openAgent(id)` 切过去。不弹任何表单。

Host 侧完全复用现有逻辑：没有岗位和职责的新成员，`local-onboarding.mjs` 的首轮提示会让它先问「想让我做什么工作」，用户答了岗位后调「岗位资料」的 `find_job_description`（`job-descriptions.mjs`），整理 5–8 条请用户确认，确认后 `UpdateProfile` 保存名字、岗位、职责。这正是方案的三步，不需要新接口。

形象用现有规则（办公室的 `rokOfficeNewLook` 同款：挑名单里用得最少的形状和颜色），在主进程里按当前名单算。

### 4.2 「学习中」

判定（纯函数 `learningState(agent, now)`，有单测）：不是群、岗位和职责都为空、创建不到 24 小时。用户确认职责、`UpdateProfile` 写入后自然结束，不需要另存状态，换电脑也一致。24 小时的上限是为了不把早就建好、只是没写岗位的老成员标成「学习中」；创建 10 分钟后还没定下来，等待卡改写（见第 12 节第 2 条）。

- 名单行：名字后加「学习中」小标（主12、主13）。新建后名单由官方事件流立刻多出一行，名字是「新学徒」，所以左栏马上出现「新学徒 · 学习中」；
- 对话里：输入框上方放等待卡，不定进度条 + 「正在了解这份工作，学完会告诉你。你可以先把第一件活写下来。」`role="status"`，`prefers-reduced-motion` 下进度条不动；
- 输入框一直可用。先写的话走官方的发送：现有运行时会让新消息排在当前一轮之后（`sendPrompt` 包装），不丢。

### 4.3 岗位示例

学习中且对话里还没有用户说过话时，等待卡下面放岗位示例（开关表 `jobs`，默认四个）。它们是建议回复，用小胶囊；点一下等于发出这句话。

### 4.4 首屏空状态（主1）

名单里一个成员都没有、且主区没有打开对话时，主区盖一张大卡：

> **先招一个学徒**
> 它学会你交代的活，就能开始干。比如：做一张新品海报。
> 〔招一个学徒〕（主按钮，高 44px）
> 已经有会干活的？请一个专家（文字链接，`show.experts` 开且有专家时才出现）

名单一有成员就撤掉。

## 5. 请一个专家 = 经验克隆

### 5.1 Host：哪些可以被请

`host/server/experts.mjs`，数据在 `experts.json`：

```jsonc
{ "version": 1, "items": [ { "agentId": "…", "name": "平面设计师", "summary": "帮你做海报、主图和详情页", "enabled": true } ] }
```

管理接口（管理员）：

- `GET /admin/api/experts` → `{ items, agents }`，`agents` 是本 Host 上可选的成员（id、名字、岗位）；
- `PUT /admin/api/experts` → 保存整表。校验：`agentId` 必须存在且不是群；`name` 1–20 字；`summary` 1–60 字；最多 50 个。

管理页「功能推送」下加一节「可以请的专家」：每个成员一行——勾选、展示名、一句「它能帮你做什么」。不显示参数、技能名。

### 5.2 Host：客户端接口

- `GET /local/experts` → `{ items: [{ id, name, summary, avatarShape, avatarColor }] }`。`id` 是不透明的专家 id，不是源成员的 id；只回已勾选且源成员还在的；
- `POST /local/experts/<id>/use`，body `{ requestId }`（UUID，重试不重复建）→ `{ agentId, name }`。

### 5.3 克隆带什么、不带什么

运行时新增 `rokbot.experts.recipe`（`host/runtime/expert-recipe.mjs`），在 Host 进程里直接从源成员读出 recipe：

| 带 | 来源 |
| --- | --- |
| 名字（用专家展示名）、岗位、职责、头像形状和颜色 | 成员资料 |
| 记忆（最多 500 条） | 成员自己的记忆库 `listMemories` |
| 技能 | `getAgentWorkflows`（只取成员自己的，不取应用自带的） |
| 例程 | `getAgentAutomations`，一律以停用状态带过去 |
| 应用 | 源成员启用的应用 id 列表 |

| 不带 | 怎么保证 |
| --- | --- |
| 对话记录 | recipe 里根本没有这个字段 |
| 凭据 | 走 `sharing-package.mjs` 的 `normalizeRecipe` 白名单；它的 `assertShareableText` 发现私钥、`sk-…`、`ghp_…` 等会整个拒绝（400） |
| 执行配置、数据库、文件 | 白名单之外，不序列化 |

读出的 recipe 经 `normalizeRecipe` 后，交给现有的 `importLocalSharedBot`（`sharing-import.mjs` 的 `perform`）建新成员：同一 `requestId` 重试会续上而不是再建一个；例程停用；不发首轮问候。建好后 `tenants.assignAgentOwner` 记到发起请求的账号名下。

记忆里若有个人信息会被一起带走——这由管理员在勾选时负责，管理页在这一节写明这句话。

### 5.4 客户端

「请一个专家」打开一个列表对话框（`role="dialog"`，焦点圈在内，Esc 关闭）：每行头像 + 名字 + 一句说明 +〔用它〕。点〔用它〕后按钮变「正在请…」并禁用，成功即关闭对话框、切到新成员的对话；失败在行内写「没请成，请稍后再试」。列表为空时写「还没有可以请的专家，请联系管理员」。

## 6. 名单状态（主4、主8）

每行（`.sand-agent-item[data-agent-id]`）加三样，数据来自已有的两处：官方名单本身（是否在跑）和任务进度概览 `GET /local/tasks/overview`（当前活名、阻塞／失败，`task-progress.mjs`）加事件 `rokbot-local:task-progress`。

| 状态 | 判定 | 状态点（头像右下，12px，2px 白描边） | 预览行 |
| --- | --- | --- | --- |
| 在干活 | 概览里有进行中的任务，或官方行上有工作标记 | 绿底 + 白色小三角 | 「正在做：〈活名〉」；没有活名时不改预览 |
| 出问题 | 概览里最近一条是失败／无法继续（`turn-failure-notice.mjs` 写入的错误详情） | 红底 + 白色「!」 | 「暂时用不了」 |
| 空闲 | 其余 | 灰色空心圈 | 不改 |

状态点三种形状各不相同，不只靠颜色；每个点带 `aria-label`（在干活／空闲／暂时用不了）。行尾未读蓝点不动。

「出问题」时，对话顶部另放一条提示：「〈名字〉暂时用不了，请联系管理员：〈联系人〉」（联系人取开关表 `contact`，空则省略冒号后半句），`role="alert"`。

## 7. 顶栏「还有空位／要排队」（主5、并发）

### 7.1 Host

- 管理页「同时执行的任务数」：加三档快捷选项 4／8／12（单选按钮组），旁边保留数字框；点快捷项就是把数字框填成那个数，数字框里是别的数时三档都不选中。保存接口不变（`PUT /admin/api/run-limit`）；
- 新增 `GET /local/run-limit` → `{ room: 'free' | 'queue' | 'unknown' }`。算法：限制没开 → `free`；`running < limit` 且没有排队 → `free`；否则 `queue`；读不到 → `unknown`。**不回数字**，客户端拿不到上限和在跑的数量。

### 7.2 客户端

主区顶栏（`.sand-chat-header`）右侧加一段纯文字，次要文字色、13px、无边框无底色无箭头、不可点、不进 Tab 序：`free` →「还有空位」，`queue` →「要排队」，`unknown` 或接口没有 → 不显示。30 秒刷新一次，窗口回到前台时刷新一次，任务进度事件到来时顺带刷新（最多 5 秒一次）。`aria-live="polite"`。

「当前：普通」（档位）属于收费／档位，按决定 5 不做。

## 8. 决定按钮（主6、主10）

官方对话里需要用户拍板的卡（授权、选项确认）本来就有自己的按钮，只是做成了和建议回复一样的小胶囊。首批只改样式，不改行为：

- 作用范围（1.7.0 核定，选择器写在 `apprentice-ux.cjs` 样式的注释里）：带选项的问题卡 `.sand-widget-wrap form > div > button`，授权卡 `.sand-auto-review-approval-wrap .sand-kit-button[data-size="md"]`。官方原子类带 ID 级优先级（`:not(#\#)`），这几条规则只能用 `!important`；授权卡的「拒绝」改叫「先不要」；
- 规格：高 40px（视觉 ≥ 36px），上下各留 2px 外边距使点击区 ≥ 44px；最小宽 88px；圆角 10px；两选一时第一个选项是主按钮（实底，`--sand-bg-primary` / `--sand-text-inverted`，对比度 ≥ 4.5:1），另一个是次按钮（描边）；焦点圈 2px；
- **主按钮一律在右**，两个按钮靠卡片右边：确认卡是〔不太对〕〔对，就是这样〕，授权卡是〔先不要〕〔允许〕。理由：本客户端现有的卡和弹窗全是这个方向（官方授权卡、办公室添加弹窗、画布、设置页表单都是「取消」在左、动作在右），只有确认卡是反的；Windows 传统对话框是「确定」在左，但在同一个应用里两种方向混用更容易点错，所以跟随客户端自己的多数。官方确认卡里主选项在前，用 `row-reverse` 显示在右，不动它的节点；代价是这张卡上 Tab 先到右边的主按钮。两个按钮放不下时换行，主按钮在上；
- 一行最多一主一次：超过两个选项时全部用次按钮样式竖排（方案的「一主一次」只在两选一时成立，三个以上不硬凑主按钮）；两选一时隐藏 A/B 键帽，键盘快捷键仍由官方处理；
- 没有关闭按钮；
- 输入框上方的建议回复（`composer-assist.cjs` 的 `.rokbot-suggestions`）保持小胶囊不变；
- 输入框占位字颜色加深到 `--sand-text-secondary`（≥ 4.5:1）。

授权卡的字（连4 口径，不改 recipe）：

- 官方授权卡的标题「自动审核」和问句是官方翻译表里的字，问句按操作种类有十几种（「允许 X 保存文件吗？」「允许 X 使用已连接的应用吗？」……），没有对应种类时用「允许 X 执行此操作吗？」。RokBot 自己的审核发出的卡大多落在这一句上；
- 界面模块按字面识别，只换三处：标题「自动审核」→「这一步要你同意」；「允许 X 执行此操作吗？」→「允许它这样做吗？」；「允许 X 在你的电脑上运行命令吗？」→ 标题「这件活要用你电脑上的软件」、问句「允许它这样做吗？」。其余问句已经说清要做什么，保留；卡下面那句具体内容（如「把成品发到公司共享盘」）是 Host 写的，不动；
- 「这件活要用你电脑上的软件」只用在确定是在用户电脑上跑的那一种：审核卡还管外部服务、例行任务等，卡上没有其它地方能分辨，统一套连4 的话会说错。连4 原文里带软件名的卡要运行时先有「第一次用到某个软件」这个事件，首批不做；
- 做法：在原文字后面插一个同样式的兄弟节点写新字，原节点 `display: none`（读屏也只读新字）；卡的可访问名换成新问句。卡答完、字面变了就撤掉，退回官方的字。「拒绝」→「先不要」也改成同样做法。

交付物卡下的〔可以〕〔要改〕：现有运行时没有「交付」这种卡，首批不凭空造卡；等运行时有了交付事件，这套按钮样式直接可用（见第 11 节）。

## 9. 系统通知（主11）

现状（基线已有）：成员需要回答、或者一轮干完，而窗口不在前台时，客户端发系统通知（`notifications.mjs`，Windows 走右下角通知），点通知回到那个对话。通知频率由 Host 统一定（每次回复／只在干完时）。

首批补的是用户自己的总开关：

- `notifications.json` 的 `preferences` 加 `desktop`（默认 `true`）；关掉后不发系统通知，也不响提示音；
- 位置：**设置 → 通用 → 通知**，和现有的提示音开关放在一起，文案「干完活或需要你回答时，在屏幕角落弹出提醒」（同一份代码也用在 macOS，不写「右下角」）。理由：①它是「这台电脑要不要打扰我」，是设备上的偏好，不是某个学徒的属性，所以不放名片页（名片页的通知开关方案里本来就要删）；②通用页已经有提示音，用户找「提醒」会先来这里；③默认开，绝大多数人不需要找到它，所以不占主界面位置；
- 实现：界面模块在通用页的提示音那一节前面插一行开关（同 `tasks-proactive.cjs` 往设置页插行的做法），经 `rokbot-local:ux`（`action: 'notify-get' | 'notify-set'`）读写。

## 10. 客户端与主进程之间

一个通道 `rokbot-local:ux`，`{ action, … }`：

| action | 去向 |
| --- | --- |
| `interface` | `GET /local/features`，只取 `interface`；404 或失败回 `null` |
| `room` | `GET /local/run-limit`；404 回 `{ room: 'unknown' }` |
| `experts` | `GET /local/experts`；404 回 `{ items: [] }` |
| `use-expert` | `POST /local/experts/<id>/use`，成功后 `openAgent` |
| `hire` | `createAgent`，成功后 `openAgent` |
| `notify-get` / `notify-set` | `notifications.getPreferences` / `setPreferences` |

`ux-bridge.mjs` 是纯逻辑（注入 `request`、`command`、`openAgent`），有单测。Web 端 `bridge.js` 用同一个 `createUxBridge` 直接走 `gateway`（没有系统通知开关，`notify-get` 回 `supported: false`）；Web 自己的监听只放行白名单里的路径（`host/server/web-routes.mjs` 的 `WEB_DEVICE_PATHS`），`/local/features`、`/local/run-limit`、`/local/experts`、`/local/experts/<id>/use` 已加进去。

菜单、专家对话框和提示条在浏览器支持时以 `popover="manual"` 放进顶层，否则官方自己的顶层提示（如「尚未配置对话模型」）会盖住它们。

## 11. 没做的和要定的

| 项 | 状态 | 原因 |
| --- | --- | --- |
| 「当前：普通」档位、费用 | 不做 | 决定 5 |
| 交付物卡〔可以〕〔要改〕的卡本身 | 只备好按钮样式 | 运行时没有交付事件，不造假卡 |
| 六种卡统一骨架 | 只做按钮分级 | 其余四种卡（我会做的事、守则、任务状态、交付物）运行时还不存在 |
| 手机布局（Web 窄屏、`html.rokbot-phone`） | 不做（已定） | 手机的名单和「＋」是另一套布局；入口显隐仍生效 |
| 带软件名的「本机软件许可」卡（连4） | 只改字 | 见第 8 节；要运行时先有「第一次用到某软件」的事件 |
| 名片页、设置页、账户菜单、市场卡片、群组弹窗改词 | 第二批 | 范围约定 |
| 文案覆盖的管理表单 | 不做 | 方案原话：首版用服务端配置改 |

## 12. 风险

1. **官方类名变了**：界面模块找不到锚点就不动，退回原界面；升级官方版本时要对着新界面过一遍选择器（和现有四个界面模块同一类维护成本）。
2. **「学习中」靠职责为空判断**：用户一直不确认职责就一直是学习中。等待卡不挡输入，不影响干活；超过 10 分钟卡片改写成「还没定下来要做什么，直接告诉它就行」，不再显示进度条。
3. **克隆带走记忆**：记忆可能含个人信息。只有管理员勾选的才能被请；管理页写明。凭据由白名单和密钥特征检查拦截，拦截时整个克隆失败并提示管理员。
4. **「＋」和办公室「招一个学徒」被接管**：若界面模块出错，捕获处理不执行，按钮退回原行为（官方或办公室的创建）。
5. **旧 Host**：没有 `interface`、`/local/experts`、`/local/run-limit` 时，分别用内置默认、不显示「请一个专家」、不显示空位文字。

## 13. 测试

- Host：`host/tests/client-features.test.mjs`（开关表默认、保存、校验、回退）、`experts.test.mjs`（配置校验、列表不泄露源 id、克隆 recipe 不含对话和凭据、同一 requestId 不重复建）、`run-limit` 的 `room` 计算、`web-client.test.mjs`（Web 监听放行这三个接口）；
- 客户端：`mac/tests/apprentice-ux.test.mjs`（`normalizeInterface` 各种坏输入且与 Host 的读法一致、`learningState`、状态判定、禁用词）、`desktop-ux-bridge.test.mjs`、`desktop-notifications.test.mjs`（开关与通知标题）；
- 界面：`web/tests/fixture-host.mjs` + Playwright 走一遍名单状态、「＋」菜单（含键盘）、请专家、招学徒、空状态和决定按钮的尺寸，截图不入库；
- Web：`web/tests/web-apprentice-ux.test.mjs`（模块随包发布并被装入）；
- 回归：`ci/check-inputs.mjs`、`ci/*.test.mjs`、`host/tests`、windows／mac／web 现有测试，与 b9862ef 对比只看新增失败；`build.mjs --check` 确认 recipe 未变。
