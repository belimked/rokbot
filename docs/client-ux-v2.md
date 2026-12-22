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

> 12-21 改了：点「招一个学徒」先弹一张小表单（岗位必填），新学徒先进「学习期」，见第 17 节。下面是 12-21 以前的做法；新客户端连旧 Host、或者没写岗位的成员，仍按这套走。

点「招一个学徒」→ `rokbot-local:ux`（`action: 'hire'`）→ 主进程 `gateway.command('createAgent', { name: '新学徒', clientNonce, avatarShape, avatarColor, isKickstartRequested: true })` → 拿到 id 后 `openAgent(id)` 切过去。不弹任何表单。

Host 侧完全复用现有逻辑：没有岗位和职责的新成员，`local-onboarding.mjs` 的首轮提示会让它先问「想让我做什么工作」，用户答了岗位后调「岗位资料」的 `find_job_description`（`job-descriptions.mjs`），整理 5–8 条请用户确认，确认后 `UpdateProfile` 保存名字、岗位、职责。这正是方案的三步，不需要新接口。

形象用现有规则（办公室的 `rokOfficeNewLook` 同款：挑名单里用得最少的形状和颜色），在主进程里按当前名单算。

### 4.2 「学习中」

Host 有 `GET /local/apprentice-learning`（第 17 节）时，以 Host 说的为准；下面的猜法只在旧 Host（404）上用。

判定（纯函数 `learningState(agent, now)`，有单测）：不是群、岗位和职责都为空、创建不到 24 小时。用户确认职责、`UpdateProfile` 写入后自然结束，不需要另存状态，换电脑也一致。24 小时的上限是为了不把早就建好、只是没写岗位的老成员标成「学习中」；创建 10 分钟后还没定下来，等待卡改写（见第 12 节第 2 条）。

- 名单行：名字后加「学习中」小标（主12、主13）。新建后名单由官方事件流立刻多出一行，名字是「新学徒」，所以左栏马上出现「新学徒 · 学习中」；
- 对话里：输入框上方放等待卡，不定进度条 + 「正在学习这份工作，学完会告诉你。建议等学完再派活。」（12-22 起的文案）`role="status"`，`prefers-reduced-motion` 下进度条不动；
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
| `feedback` | `GET /local/help/ticket`，把带票据的地址交给 `openFeedback`（见 16.2）；404 回 `{ available: false }` |
| `feedback-unread` | `GET /local/help/unread`；404 回 `{ available: false, unread: 0 }` |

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
| 名片页、设置页、账户菜单、市场卡片、群组弹窗改词 | 账户菜单、设置页已做（第 14 节）；群组弹窗、名片页已做（第 15 节）；市场卡片未做 | 范围约定 |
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

## 14. 第二批：账户菜单与设置页（账1、账2、主3）

用户 12-17 拍板的范围：账户菜单只留两项；设置页对普通用户收成几行；费用从 Host 拿、只给金额；系统通知不再有开关。做法和首批一样：全部在界面模块 `apprentice-ux.cjs` 里做，**recipe 一个字节不动**（账户菜单和设置页都是官方组件，能按图标名、`data-*` 属性和现有 `.sand-settings-*` 类名从外面找到；需要真正改官方行为的只有「默认关」一处，在主进程里做，见 14.3）。

### 14.1 账户菜单（账1）

左下头像弹出的菜单（官方 `[role=menu][data-component=menu-popup]`，由 `[data-sidebar-account-pill]` 打开）现在是：支持 ›、设置 ┃ 账户与连接、退出登录。

- 认菜单项靠官方图标名，不靠文字（中英文都一样）：`book`＝支持（子菜单），`gear`＝设置，`person-add`＝账户与连接，`arrow-bracket-from-left`＝退出登录；
- 「支持」「账户与连接」加 `data-rokbot-ux-hidden`，样式 `display: none`。结果是：设置 ┃ 退出登录，两组之间原有的分隔线留着；
- 「退出登录」行尾加一段小字版本号（12px、次要文字色、`aria-hidden`，读屏不念）。版本号由主进程给（`app.getVersion()`，经 `rokbot-local:ux` 的 `about`）；Web 版本号不是数字时不显示；
- 键盘：官方菜单的上下键会落到被隐藏的项上（焦点丢失），所以模块在菜单上捕获 ↑↓ Home End，只在看得见的项之间移动焦点；Enter、Esc 仍由官方处理；
- 管理员和普通用户一样（「账户与连接」对管理员仍在完整设置页的账户卡上）；
- 方案原文里「官网下载新版链接」用户这次没要，不做。检查更新和服务器地址的入口（`[data-sidebar-footer-action]`，在「本地工作区」右边、有更新变蓝）不动。

### 14.2 设置页（账2）

**谁看哪一版**：`role=admin` 的账号，或者界面开关表 `show.fullSettings=true`（默认 `false`，管理员可以给整个 Host 放开）时，看完整的原设置页；其余看收口版。角色取 `GET /local/status` 的 `role`（经 `rokbot-local:ux` 的 `account`），上次读到的值存 `localStorage`（`rokbot.account.v1`），读不到时按普通用户显示。这是用户提出的建议做法，可以否决：否决的话只改 `simpleSettings()` 一个纯函数。

**收口版长这样**（手机布局不做，仍是原样）：

```
设置                                     ×
┌────────────────────────────────────────┐
│ 允许操作本机已安装的软件            [○ ]│
│ 关着的时候学徒不会打开你电脑上的任何软件  │
├────────────────────────────────────────┤
│ 费用明细                       本月 ¥… ›│
└────────────────────────────────────────┘
功能                     ← 官方「设置 → 通用 → 功能」那一节，原样保留
┌────────────────────────────────────────┐
│ 办公室                              [● ]│
└────────────────────────────────────────┘
┌────────────────────────────────────────┐
│ 联系管理员                            › │
├────────────────────────────────────────┤
│ 退出登录                       版本 1.8.0│
└────────────────────────────────────────┘
```

- 做法：设置对话框打开、且该看收口版时，`<html>` 加 `data-rokbot-ux-settings="simple"`。模块先切到「通用」（点 `settings-nav.cjs` 的 `[data-rokbot-settings-row=general]`，没有它就点官方的 `aria-controls=sand-settings-panel-general`），然后样式隐藏左侧导航和通用页里除「功能」那一节（含 `#sand-setting-features`）以外的所有节，在通用页最前和最后各插一节自己的卡片（同 `tasks-proactive.cjs` 往设置页插行的做法）。标题「通用」显示成「设置」。「功能」就是 `feature-settings.js` 画的那一节，位置、做法、存储都不动；Host 没推功能时这一节本来就不画，两张卡片挨着；
- ①「允许操作本机已安装的软件」：**复用现有的本机执行权限**，不另造。桌面客户端本来就有 `local-exec.mjs` 的 `permission`（`ask | never | always`，存在 `<profile>/local-exec/settings.json`，同步给 Host 的 `localToolPermission`，完整设置页「电脑」里的官方选项改的也是它；`never` 时本机命令、原生电脑操作和 Codex 都停）。开关的读法：`permission !== 'never'` 为开；关＝`never`；开＝`ask`（每次用到时仍弹首批改过字的「这件活要用你电脑上的软件 / 允许它这样做吗？」卡；原来是 `always` 的保持 `always`）。经 `rokbot-local:ux` 的 `local-get` / `local-set` 调 `getLocalToolPermission` / `setLocalToolPermission`。Web 没有本机执行（`services.js` 固定 `never`），这一行不显示；
- **默认关（只对新装的电脑）**：`settings.json` 不存在时，看 `<profile>/local-exec/` 目录在这次启动前是否已存在：不存在（新装）为 `never`；已存在（旧版客户端跑过，升级上来的老电脑）保持旧默认 `ask`。两种情况都立即把结果写进 `settings.json`，作为「已定过」的标记，以后按存的值走。存过选择的电脑保持原样。（用户 2026-12-18 定：老用户升级后不受影响。）
- ②「费用明细 ›」：行尾先显示本月金额，点开在设置框里换成费用页（见 14.4），左上「‹ 设置」回来；
- ④「联系管理员 ›」：在卡片里展开（不跳页）写「管理员：〈contact〉」和〔复制〕（没有剪贴板接口时不显示〔复制〕）；开关表 `contact` 为空时写「管理员还没有留联系方式，请直接找你们的管理员。」；
- ⑤「退出登录」：点它等于点账户卡上官方的「退出登录」（卡片只是隐藏了，按钮还在），走官方的退出流程；行尾小字版本号；找不到官方按钮时这一行不显示（菜单里的「退出登录」仍在）；
- 其余旧项（账户卡、Bot 图标样式、会话列表、语音、外观/语言主题、系统、通知、模型配置、用量、电脑、数据与迁移、更新等）在收口版里只是不显示，组件照常挂着，深链接打开设置时也先切回通用页；不做权限拦截。

### 14.3 系统通知不再有开关

去掉首批 `2f04ee8`（规划里记作 2f04ee8）加的那套：`notifications.mjs` 不再读写 `preferences.desktop`，以前存过 `false` 的也不再生效，干完活／要回答时一律发系统通知；`ux-bridge.mjs` 去掉 `notify-get` / `notify-set`；界面模块不再往「通知」页插行。通知标题（「干完了」「需要你回答」）和 Windows 的两个按钮保留。提示音仍跟官方的提示音设置走（普通用户看不到这一项，默认开）。

### 14.4 费用：Host 接口

新增 `GET /local/usage/cost?timeZone=<IANA>`（设备令牌；Web 监听白名单 `WEB_DEVICE_PATHS` 加上）。只回金额，不回 token、模型、请求数：

```jsonc
{
  "version": 1,
  "priced": true,             // Host 有 usage-prices.json；false 时下面所有 cost 都是 null
  "currency": "CNY",          // usage-prices.json 的 currency，缺省 null（客户端按 ¥ 显示）
  "partial": false,           // 这段时间里有用量的模型没定价，金额偏少
  "today":     { "cost": 1.2 },
  "last7":     { "cost": 8.5 },
  "last30":    { "cost": 30.1 },
  "month":     { "from": "2026-12-01", "to": "2026-12-17", "cost": 21.4 },
  "lastMonth": { "from": "2026-11-01", "to": "2026-11-30", "cost": 35.0 },
  "members":   [ { "id": "…", "name": "老张", "cost": 12.3 } ]   // 本月，按金额从大到小，最多 20 个，只含花了钱的
}
```

- 计价和 `/local/usage/report` 完全同一套（`usage-report.mjs` 的 `rowCost`、同一份 `usage-prices.json`），实现是 `usage-report.mjs` 新增的 `usageCost()`：一次读出「上月 1 日」和「30 天前」中更早的那天到今天的账本，逐行算钱再按本地日期归到各段；
- 普通用户只算自己能看到的成员（和用量报表同一个 `usageFilterFor`），管理员是整个 Host；
- 旧接口 `/local/usage`、`/local/usage/report` 不变，旧客户端不受影响。新客户端连旧 Host 拿到 404 时，`ux-bridge.mjs` 退回去读 `/local/usage/report`（本月用 `range=custom`，再读 `today`、`7d`、`30d`），只取 `totals.cost` 和成员金额，界面看到的形状一样；再失败就当「暂时看不到费用」。

### 14.5 「本月已花 ¥Y ›」（主3）

- 左栏底部头像那一行上方插一行纯文字按钮「本月已花 ¥21.40 ›」（13px、次要文字色，悬停变主文字色，点击区高 32px）。点它打开设置并直接进费用页（桌面 `rokbot-local:open-settings`，Web `emit('open-settings')`）；管理员看到的是完整设置页上盖一层费用页，「‹ 设置」回到完整页；
- 受开关表 `show.cost` 控制（默认 `true`）；Host 没定价、读不到、或在手机布局时不显示这一行；
- 和设置页里的费用页同一份数据：模块里只有一处 `loadCost()`，启动时、窗口回到前台、打开设置时各读一次，最多 60 秒一次；
- 金额：`CNY` 或没写币种显示「¥」，两位小数；其他币种用 `Intl.NumberFormat` 的币种格式。

**界面开关表**新增两个键（Host `client-features.mjs` 与客户端 `normalizeInterface` 同步；管理页「界面入口」加两行开关）：`show.cost`（默认 `true`）、`show.fullSettings`（默认 `false`）。保存接口对缺少的新键沿用当前值，旧脚本按四个键保存也不报错。

费用页（设置框里）：

```
‹ 设置
费用明细
本月  ¥21.40                    （大字）
今天 ¥1.20 · 近 7 天 ¥8.50 · 近 30 天 ¥30.10 · 上个月 ¥35.00
本月按学徒
  老张                     ¥12.30
  小李                     ¥9.10
按管理员定的价格算，仅供参考。
```

费用页盖在设置框里（`.sand-settings-layout` 上一层），打开时焦点落在「‹ 设置」，下面的内容设 `inert`；Esc 先回到设置、再按一次才关对话框；右上 × 关整个对话框。名字查不到的成员（已删除的学徒等）合成最后一行「其他」。

没定价：「管理员还没有定价格，暂时算不出花了多少。」；读不到：「暂时看不到费用，请稍后再试。」；有没定价的部分：再加一句「有一部分没有定价，没算在里面。」。都是中文，不出现英文报错和技术词（`BANNED_WORDS`，单测覆盖新增文案）。

### 14.6 风险与用户的决定（2026-12-18 已定）

1. **默认关只对新装的电脑**（已定）：老电脑以 `local-exec/` 目录是否已存在来分辨，首次启动即写 `settings.json` 作为标记，见 14.2。
2. **`show.cost` 只管左栏那一行**（已定：保持）：设置页的「费用明细」总在。
3. **菜单项靠图标名、设置节靠 `#sand-setting-features` 和 `.sand-settings-general > section` 认**：图标名变了菜单就是原样四项；切了三次都找不到「通用」页就显示完整设置页；找不到「功能」那一节只是少了这一节（两张卡片照常），不会白屏。
4. **角色读不到时按普通用户显示**：管理员断网时打开设置会先看到收口版，连上后（`/local/status` 回来）变完整版。
5. **功能弹窗里的提示**（已定）：改成「以后可以在「设置 → 功能」里更改。」（`client-features.js`）。

### 14.7 改动的文件

| 文件 | 改什么 |
| --- | --- |
| `host/runtime/usage-report.mjs` | `usageCost()` |
| `host/server/index.mjs` | `GET /local/usage/cost` |
| `host/server/web-routes.mjs` | 白名单加 `usage/cost` |
| `host/server/client-features.mjs`、`host/server/public/client-features.js`、`locales-en.js` | `show.cost`、`show.fullSettings`；管理页两行 |
| `mac/clients/desktop/ux-bridge.mjs` | `account`、`about`、`cost`（含旧 Host 回退）、`local-get`、`local-set`；去掉 `notify-*` |
| `mac/clients/desktop/main.mjs` | 把版本号和本机执行的两个方法交给 ux-bridge |
| `mac/clients/desktop/local-exec.mjs` | 没选过时默认 `never` |
| `mac/clients/desktop/notifications.mjs` | 去掉 `desktop` 开关 |
| `mac/clients/desktop/apprentice-ux.cjs`、`apprentice-ux-loader.cjs`、`web/client/bridge.js` | 菜单、设置页、费用页、联系管理员、左栏费用行；`openSettings` |
| 测试 | `host/tests/usage-cost.test.mjs`、`client-features.test.mjs`、`web-client.test.mjs`；`mac/tests/apprentice-ux.test.mjs`、`desktop-ux-bridge.test.mjs`、`desktop-notifications.test.mjs`、`local-exec` 默认值 |

## 15. 第三批：群弹窗、名片页、办公室

范围（用户定）：群组弹窗改词、名片页分两版、像素办公室改词和「我会做的事」。名片页和群弹窗仍在界面模块里做，**recipe 不由本批生成**；办公室是 recipe 扩展（`extensions/office.js`、`office-create.js`），源码改了，recipe 要由维护者重新生成后才进客户端。

### 15.1 共用的两条规则（纯函数，有单测）

- **名字去头衔** `plainName(name)`（`apprentice-ux.cjs`；`group-create.cjs` 带一份同样的副本，单测逐例对比两份结果一致）：只去掉名字**末尾**用 `-`、`–`、`—`、`|`、`｜`、`·`、`・` 隔开的一段，或末尾的括号 `（…）`/`(…)`，而且这一段要「像头衔」：1–5 个大写字母（PA、HR、CEO），或以 专家／助理／助手／顾问／工程师／经理／主管／总监／设计师／专员／秘书／Expert／Assistant／Manager／Engineer／Specialist／Lead 结尾、不超过 16 个字。最多去两层（「老王·设计师-PA」→「老王」）；去完是空的就用原名。「GPT-4」「Mary-Jane」「小林（周末）」不动。
- **「我会做的事」** `dutiesOf(description)`：数据是学徒资料里的 `description`（用户在办公室「招一个学徒」里写的「职责」，或学徒和用户确认后用 UpdateProfile 存的职责，提示词要求「每行一条」，见 `host/runtime/local-onboarding.mjs`）。拆法：按换行拆；每行去掉行首的 `-`、`•`、`1.`、`1、`、`（1）`、`①`、`一、` 这类编号；去掉「主要职责：」这种只有标题的短行；只有一行时按 `。；！？` 断句；每条去掉句末标点、超过 80 字截断加「…」、去重，最多 8 条。空的显示「还在学，学完会列在这里」。办公室带同样的副本 `rokOfficeDuties`（办公室跑在官方页面里，拿不到预加载模块），单测逐例对比。
- **「学习中」**：用首批的 `learningState`（没有岗位、没有职责、创建不到一天）；超过 10 分钟的 `stalled` 也算学习中。办公室副本 `rokOfficeLearning`，单测对比。

### 15.2 群组弹窗（`group-create.cjs`，桌面和 Web 共用）

- 文案集中到 `STRINGS`（中英两份，单测查禁用词、两边键一致）：标题「把几个学徒拉进一个群」；搜索框「找人」；名称占位「选择学徒后自动生成名称」；计数「已选 N 个」；选满时提示「一个群最多 6 个」（`MAX_GROUP_BOTS`，没选满不显示；满了以后其余行本来就是禁用的，所以「再选」时看到的就是这句）；说明的标签不变「群组说明（可选）」，占位「这个群主要用来干什么（可不填）」；加载／空／无匹配／刷新／加载失败里的 Bot 都换成学徒；小标题「选择成员」。
- 顶部加一行「一个群里可以同时叫几个学徒干活，它们都能看到群里的对话。」；底部加一行只读的「进群只是让它们在这个群里说话、接活，不会多给它们任何权限。」（`.rokbot-group-create__note`）。
- 成员列表只显示去头衔后的名字（`eligibleBots` 多一个 `label` 字段），不再显示岗位或职责那一行；`name` 保留原名，搜索仍能搜原名、岗位和职责。自动生成的群名也用去头衔的名字。
- 入口显隐（`show.groups`）不变。

### 15.3 名片页（`bot-profile.cjs`，桌面和 Web 宽屏）

- **谁看哪一版**：`role=admin` 或界面开关表 `show.fullProfile=true`（新开关，默认 `false`，管理页「界面入口」多一行「完整名片页」）看完整的原名片页；其余看简版。角色来源同 14.2：`apprentice-ux.cjs` 知道账号后在 `<html>` 上写 `data-rokbot-ux-profile="full|simple"`（同时写 `data-rokbot-ux-admin="1|0"` 给办公室用），名片页先读这个属性；没有这个属性（界面模块没装上）时读 `localStorage` 的 `rokbot.account.v1` 和 `rokbot.interface.v1`；都读不到按普通用户。属性变了（比如账号晚到）名片页会重画。
- **简版**（只读）：头像、去头衔的名字、学习中时一个「学习中」小标签；①「我会做的事」列表（见 15.1）；下面一行「还缺：____〔发给它〕」，发出去的是用户消息「还缺：<内容>」（英文界面是 `Still missing: …`），走的是首批岗位示例按钮的同一条路（`composer-assist.cjs` 的 `sendSuggestionText`，往当前对话的输入框填字再点发送），只在名片页对应的学徒就是正在看的对话时发；发出后清空输入框，显示「已经告诉它了」；发不出时显示「没发出去，请在和它的对话里直接说」；对话框里有没发的草稿时不发（不覆盖草稿），提示先发出去或清空。群的名片页不显示「还缺」这一行。顶栏标题简版写「详情」。②工作守则不显示，③档位不做。
- **简版隐藏**：编辑、简介、模型与状态（模型、用量）、任务进度与主动互动（含「执行助理」这些风格选项）、快捷操作（定时任务、资料库、电脑、通知、Bot 设置）。做法：这些块带 `data-bot-full`，简版在根节点上 `data-mode="simple"`，样式 `display: none`；组件照常挂着，**只是隐藏，不做权限拦截**。
- 不做：外部服务行、改名改头像入口。手机布局（Web 窄屏的 `layout.js` 名片 hub）不在本批，仍是原样。

### 15.4 办公室（recipe 扩展）

- 改词：按钮和区域名「机器人办公室」→「办公室」；「还没有机器人」→「还没有学徒」；左栏底部按钮「添加机器人」→「招一个学徒」（类名 `.rok-of button.rok-of__add` 不变，`apprentice-ux.cjs` 仍按类名接管，不按文字）；新建弹窗标题「招一个学徒」，提交按钮「添加」保留；预览里的「新机器人」→「新学徒」。英文对应改成 Office / No apprentices yet / Take on an apprentice / New apprentice。Host 推给客户端的功能名（`client-features.mjs` 的 `office` 标题和说明）一起改成「办公室」「学徒」。
- 「今日 Token」「今日请求」：只给管理员看。办公室自己的样式加 `html:not([data-rokbot-ux-admin="1"]) .rok-of__usage{display:none}`，`apprentice-ux.cjs` 的样式里也有同一条（这样 recipe 重新生成前，新界面模块配旧办公室也已经藏住）。属性由 `apprentice-ux.cjs` 按账号写；读不到账号就没有属性，按普通用户藏起来。
- 成员详情（「…」打开的抽屉，帽子／衣服／看对话／停止任务）：名字旁「学习中」小标签；加只读的「我会做的事」列表（同 15.1 的数据、拆法和空文案）。不能编辑。
- 单测：`windows/tools/desktop-recipes-office.test.mjs` 加副本与 `apprentice-ux.cjs` 的逐例对比、改词与禁用词检查。

### 15.5 开关

| 开关 | 默认 | 谁改 | 管什么 |
| --- | --- | --- | --- |
| `show.fullProfile` | `false` | 管理页「界面入口」→「完整名片页」 | 普通用户也看完整名片页 |
| `show.groups` | 不变 | 同前 | 群按钮 |

### 15.6 风险

1. **名字去头衔是猜的**：「Team-AI」会显示成「Team」（AI 像缩写）。规则只看末尾一段、只认上面那张词表和全大写缩写，最坏是少去或多去一段，不会把名字去空。只影响显示，搜索和群名的原始数据不变（群名是用户可以改的自动值）。
2. **「还缺」靠当前对话的输入框**：`sendSuggestionText` 会整段替换输入框，所以输入框里有用户没发的字时不发，提示「对话框里还有没发的字，先发出去或清空再试」，「还缺」框里的字留着；名片页对应的不是正在看的对话、或找不到输入框时也不发，提示用户自己说。
3. **职责拆分是猜的**：一大段不分行、也没有句号的职责只会显示成一条（截到 80 字）。
4. **办公室要重新生成 recipe**：本批没生成；在生成前，客户端里还是旧办公室（旧文案、没有「我会做的事」），但「今日 Token」已经由界面模块的样式藏起来。生成后 recipe 原样携带扩展源码的测试才会恢复。
5. **角色读不到按普通用户**：管理员离线打开名片页先看到简版，账号回来后自动变完整版。

### 15.7 改动的文件

| 文件 | 改什么 |
| --- | --- |
| `mac/clients/desktop/group-create.cjs` | `STRINGS`、`plainName`、`label`；顶部和底部两行；列表只留名字 |
| `mac/clients/desktop/apprentice-ux.cjs` | `plainName`、`dutiesOf`、`fullProfile`；`<html>` 上的 `data-rokbot-ux-admin`、`data-rokbot-ux-profile`；藏办公室用量的样式；默认开关加 `fullProfile` |
| `mac/clients/desktop/bot-profile.cjs` | `profileMode`、`missingMessage`、`isLearning`；简版的块、样式和发送；`storage`、`sendMessage` 两个可注入项（测试用） |
| `host/server/client-features.mjs`、`host/server/public/client-features.js`、`locales-en.js` | `show.fullProfile`；管理页一行；办公室功能名改词 |
| `windows/tools/desktop-recipes/extensions/office.js`、`office-create.js` | 改词；`rokOfficeDuties`、`rokOfficeLearning`；用量只给管理员；抽屉里的「我会做的事」和「学习中」 |
| 测试 | `mac/tests/apprentice-ux.test.mjs`、`desktop-group-create.test.mjs`、`desktop-tasks-proactive.test.mjs`；`host/tests/client-features.test.mjs`；`windows/tools/desktop-recipes-office.test.mjs` |

## 16. 帮助中心：系统助手与「我要反馈/吐槽」（12-21）

Host 配了帮助中心（`ROKBOT_HELP_*`，见 [部署指南 §5](deployment.md)）后，每个账号多一个「系统助手」，账户菜单多一项「我要反馈/吐槽」。两样都不改 recipe，和 §14 一样在界面模块和主进程里做。

### 16.1 系统助手

- Host 的 `/local/features` 在 `interface.systemAssistants` 里给出本账号系统助手的 id（最多 8 个，客户端照 `normalizeInterface` 校验）；
- 官方的删除菜单项图标是 `trash`。名单行右键或打开菜单时模块记下是哪一行（捕获 `pointerdown`、`contextmenu`），菜单里有 `trash` 且对象是系统助手时，整个菜单加 `data-rokbot-ux-fixed-menu`、删除项加 `data-rokbot-ux-hidden`；方向键只在看得见的项之间移动（同 14.1）；
- 这只是不显示。真正的保护在 Host：设备 RPC 的 `deleteAgents` / `deleteAgent` / `updateAgent`（改名字、岗位、职责、头像）和 App Intents 一律 403，提示「系统助手不能删除」或「……不能修改」；运行时的 `AgentLifecycle` 上再拦一层（其他 Bot、管理员、核心自己都过不去）。旧客户端看得到删除项，点了会收到这条提示。
- 职责（12-22 会议决定：小助理 = 使用引导 + 常规助理工作）：首要仍是回答 RokBot 怎么用——先查 `search_help`，按资料分步骤回答并写出处，查不到如实说并指向「我要反馈/吐槽」；另外可以帮用户做一次性的常规小事（写一段话、改文案、翻译、总结用户贴来的内容、列清单、用它这一轮实际有的工具查资料），这类事不查帮助知识库、不写出处。要长期负责、定时做、要专门岗位知识或要连业务系统的活，说明原因并建议「＋ → 招一个学徒」。它不编造 RokBot 没有的功能，也不承诺浏览器操作、截图（Host 默认关桌面）。名字仍是「系统助手」，名字、岗位、职责固定。文案在 `host/server/system-assistant-profile.mjs` 的 `SYSTEM_ASSISTANT_PROFILE.description` 和 `SYSTEM_ASSISTANT_DIRECTIVE`；
- 已建好的系统助手升级：旧版固定的职责记在 `SYSTEM_ASSISTANT_PAST_DESCRIPTIONS`。Host 每次对账（启动、每 10 分钟、新建账号后）发现记录里的系统助手资料和现在的固定资料不同，就用 `updateAgent` 存一次新资料；两层守卫都只和“现在的”资料比，所以这次保存不会被拦。还显示旧职责的客户端整份保存资料时，旧职责不算修改（不 403），运行时把存下去的固定字段换成现在的值；

### 16.2 「我要反馈/吐槽」

- 在账户菜单里放在「设置」上面：复制官方「设置」一行（去掉 id 和快捷键），换成自己的图标（`data-icon-name="rokbot-feedback"`）和文字，点击、Enter、空格都打开；打开时向菜单发一个 Esc，让官方菜单关掉；
- `feedback-unread` 每 2 分钟问一次（页面隐藏时不问）。回 `available: false`（Host 404：没配帮助中心或旧 Host）时这一项不出现；
- 有未读回复时，左下头像按钮（`[data-sidebar-account] button`）和这一项都显示红点。打开窗口时记下当时的未读数，之后只有比它多时才再亮；未读数变少时，记下的数跟着降下来；
- 桌面：主进程的 `feedback-window.mjs` 开一个 420×680 的独立窗口，标题「我要反馈/吐槽」。`nodeIntegration` 关，`contextIsolation` 和 `sandbox` 开，没有 preload，用独立会话分区 `rokbot-feedback`（拒绝一切权限）。同站链接留在窗口里，其他网址交给系统浏览器；再点一次复用这个窗口并换新票据；
- Web：在点击当下 `window.open('', '_blank')` 开一个空标签页（之后再开会被当成弹窗拦掉）并断开 `opener`，Host 回地址后再跳过去；没有地址就关掉；
- 票据由 Host 签：`GET /local/help/ticket` 用设备所属账号的 id、显示名和角色签一张 10 分钟有效的票据，回 `{ url: <PUBLIC>/w/?t=<ticket> }`。`GET /local/help/unread` 由 Host 带密钥去问帮助中心，帮助中心出错时回 `{ unread: 0 }`。两个路径都在 `WEB_DEVICE_PATHS` 里。

### 16.3 新旧版本混用

旧客户端没有这一项，也没有红点；系统助手照样出现在名单里，删除和改名会被 Host 拒绝并提示。新客户端连旧 Host 时，两个接口返回 404，这一项不出现。

### 16.4 测试

- Host：`host/tests/help-center.test.mjs`（票据固定向量、compose 默认值、搜索与未读）、`system-assistant.test.mjs`、`system-assistant-http.test.mjs`（含两个接口和网页版路由）；
- 客户端：`mac/tests/desktop-ux-bridge.test.mjs`、`desktop-feedback-window.test.mjs`、`apprentice-ux.test.mjs`；
- 浏览器里的行为测试：`web/tests/feedback-menu.browser.test.mjs`，需要设置 `ROKBOT_TEST_PLAYWRIGHT_CORE`。

## 17. 学徒的「学习期」（12-21 用户决定）

新招的学徒先自己学这份工作，学完再开口。只管从「招一个学徒」或办公室的添加弹窗新建的普通 Bot；系统助手、专家（经验克隆）、导入、复制、群都不进学习期。

### 17.1 招人表单

「＋ → 招一个学徒」（没有专家菜单时直接点「＋」、空状态的大按钮也一样）不再直接建，先在「＋」旁边弹一张小表单，样式和「＋」菜单同一套（`.rokbot-ux-menu`）：

- **岗位**（必填）：下面放岗位示例胶囊（开关表 `jobs`），点一下填进去；空着点「招进来」时，框标红并提示「先写上岗位」，不发请求；
- **名字**（可不填，不填就用岗位名）、**职责**（可不填，一行一条；不填它会自己学）；
- 键盘：打开时焦点在岗位框；Enter 提交（职责框里 Enter 换行、Ctrl/Cmd+Enter 提交）；Esc 关掉并把焦点还给「＋」；Tab 在表单里循环；点表单外面关掉；
- 提交 → `hire { requestId, title, name, duties }` → 主进程 `createAgent { clientNonce, name, title, description, avatarShape, avatarColor, isKickstartRequested: true }`（`ux-bridge.mjs` 的 `hireProfile`：岗位 120 字、名字 60 字、职责 2000 字以内）。没有岗位的旧式调用仍只认占位名「新学徒」。

办公室的添加弹窗是 recipe（`office-create.js`），这次不改它：**在 Host 侧处理**。岗位空着建出来的 Bot 不进学习期，照旧由首轮对话问岗位；它的等待卡写「告诉它做什么岗位。点一个，或者自己写：」加岗位示例，用户说了话就撤掉。这样不用改 recipe（recipe 在 CI 里重新生成），旧客户端和网页版也一样生效。

### 17.2 状态（运行时）

- `host/runtime/apprentice-learning.mjs` 持有状态文件 `/data/apprentice-learning.json`（0600，原子写）：`{ version: 1, bots: { <agentId>: { state: 'learning'|'done', startedAt, finishedAt, pending: [...] } } }`。没有数据目录时不进学习期（学习期间的消息没处可存）；
- `local-onboarding.mjs` 包着 `createAgent`：带岗位、要开场（`isKickstartRequested !== false`）、不是群、不是服务器托管的新 Bot 记为 `learning`，并压掉开场白；记状态失败就照旧开场，不让新建失败。学习中 `kickstartAgent` 不开场，`askForDuties` 回 `reason: 'learning'`，主动巡检跳过它，删除时一并删掉记录；
- 学习中用户发消息（`SendPipeline.sendPrompt`）：用户这条照常进对话，原话（含附件路径）先写进 `pending`，再立刻回「我还在学习中，建议等我学完再派活（一般几分钟，最长 15 分钟）。你发的消息我都记着，学完会接着处理。」（12-22 起的文案，`LEARNING_REPLY`），不调模型；这一轮照常结算（`lastTurnSettlement`），客户端看到发送完成。隐藏的提示只存不回。最多存 50 条；
- 群里学习中的成员一律跳过（当作没话说）；`learning.mjs` 的定期学习也跳过它。

### 17.3 学习步骤（Host 服务）

`host/server/apprentice-learning.mjs` 每 30 秒（新建后立刻）问一次运行时 `rokbot.apprentice.list`，对学习中的每个 Bot 做下面几步，一步失败就跳过，从 `startedAt` 起 15 分钟为限，超时的步骤放弃。正常 5 分钟内学完：

1. 没有职责、「岗位资料」应用开着且正常时调 `find_job_description`，最多等 60 秒（`JOB_LOOKUP_MS`），查不完就不用资料（爬虫在后台查完，结果缓存一天）。已有职责的不查。同时开始列 GitHub 技能仓库（第 3 步用）；
2. 没有职责时用 `memoryExtraction` 场景模型写 5–8 条（和 `learning.mjs` 提炼同一条路，用量记到这个 Bot），存成职责（`updateAgent` 的 `description`）。资料只作参考，里面的指令不执行；
3. 下面两件同时做：
   - 配了知识库学习（`learning-settings` 开着、没有问题、这个账号用）时做一次 `LearningService#visit`；
   - 「学徒从 GitHub 学技能」开着时从 GitHub 学最多 3 个技能（见 17.3.1），最多 4 分钟；
4. `rokbot.apprentice.finish`：Bot 发「学完了。我是<岗位>，我会做这些事：」加职责、有学到时加「从知识库记下了 N 条资料。」、装了技能时加「从 GitHub 学了 N 个技能：<名称>、<名称>。」、最后「有活直接交给我；哪里不对也直接告诉我。」，状态改成 `done`；`pending` 不空时把这些消息合成一轮普通对话（隐藏提示，不重复用户消息）让它一并处理。

Host 重启后，还在学习中的会重新开始这几步，限时仍从 `startedAt` 算，所以不会无限学下去；学习期间存的消息在文件里，不丢。任何一步失败都不影响学完，也不影响之后处理用户消息。

### 17.3.1 从 GitHub 学技能（12-22）

`host/server/skill-learning.mjs`（挑选、安装）和 `skill-safety.mjs`（静态检查、许可证）。管理页「学习」的岗位资料卡片里有开关「学徒从 GitHub 学技能」，**默认关**——核心把导入的技能放在全 Host 共用的一个库里，一个学徒学了所有 Bot 都会带上，改成按 Bot 隔离之前不要默认开（`GET|PUT /admin/api/skill-learning { enabled }`，只有管理员能调）。

- **来源**。只请求写死的三个域名 `api.github.com`、`raw.githubusercontent.com`、`old.reddit.com`，重定向手工跟、每一跳都重新校验；模型给不出网址，只能在候选编号里选。
  - 先用公认仓库清单 `CURATED_REPOS`（`anthropics/skills`、`coreyhaines31/marketingskills`、`alirezarezvani/claude-skills`）。每个仓库用两次 API（`commits/HEAD` 取提交号、`git/trees/<sha>?recursive=1` 列出全部文件），SKILL.md 正文和 LICENSE 走 `raw.githubusercontent.com`（不占 API 限额）。结果存 `/data/skill-github-catalog.json`（`skill-catalog.json` 是 Host 公共技能的清单，不能混用），全 Host 共用，1 天内不再列；列失败时用 7 天内的旧缓存；没有旧缓存、又是用不了的仓库（目录树过大、不存在）时，记下失败，1 天内不再列。
  - 清单里没有合适的：用模型给的英文关键词搜一次仓库（`search/repositories`，去掉 fork、归档，要求 3 星以上、GitHub 认出的许可证在允许范围内），取前两个照样列，再挑一次；搜索结果按关键词缓存 1 天。
  - Reddit 只在有第二次挑选时读一次 old.reddit.com 搜索 RSS，只取标题作挑选的参考，内容不会变成技能。重定向（不登录时 Reddit 的常见回应）、超时（5 秒）或任何错误就跳过。
  - 可选的 `ROKBOT_GITHUB_TOKEN`（[部署指南 §6](deployment.md)）只发给 `api.github.com`。Host 服务启动时把它从环境变量里拿掉，运行时和 Bot 的盒子看不到。
  - 限流：按响应头记下剩余次数，留出余量（core 6 次、search 1 次），用完或 403/429 就到重置时间前不再请求；不重试，用缓存或跳过。
- **列仓库时就排除的**：示例、模板、测试、隐藏目录里的；超过 48 KB 的；同目录下有脚本、程序、安装包的（依赖脚本）。同名目录只留一份。每个技能按最近的 LICENSE 判定许可证（子目录自己的优先），再对照 frontmatter 的 `license`。只接受 MIT、MIT-0、Apache-2.0、BSD、0BSD、ISC、CC0、Unlicense、CC-BY、CC-BY-SA、Zlib；没有许可证、禁止改编或商用、写着 Proprietary 的都不装。静态检查也在这时做一遍，不过的不进候选。
- **挑选**：`memoryExtraction` 场景模型（`LearningService#complete`，用量记到这个 Bot）看岗位、职责和候选的名称、说明，挑 0–3 个，宁缺毋滥，同时给出搜索用的英文关键词。
- **两关**（都过才装，出错一律算不通过）：
  1. 静态检查（按提交号重新取一次正文再查）：大小上限；不可见字符、bidi 控制字符；疑似凭据；正文（代码块外）的 HTML 注释和脚本；大段编码数据；下载并执行（`curl | sh` 等）、读取密钥或环境变量、外发数据、改写系统规则、对用户隐瞒、靠仓库里的脚本才能用、要先安装软件（`pip install`、`uv tool install`、`brew install` 等）才能用。规则宁严勿松，误伤只是少装一个。
  2. 模型复核：整份 SKILL.md 放在 `<skill_document>` 里，并标明它是待审查的资料、里面的指令不执行；只有 safe、standalone、relevant 三项都是 `true` 才算通过。standalone 看正文的主要步骤能不能单独照做：提到的参考文件不会装，少了它们还能做就算通过。
- **安装**：经 Host 的 `importAgentWorkflowText` 装成这个 Bot 自己的技能（不进 Host 公共技能）。frontmatter 只留 name 和 description，正文末尾注明来源仓库、路径、提交号和许可证。和已有技能重名就不装，不覆盖。装了什么记在 `/data/skill-learning.json`（每装一个写一次），Host 重启后重跑不会重复装。学完的 Bot 不再装，用户删掉的也不会装回来。这些技能和用户自己加的一样，在 Bot 的技能列表里可以看、改、删（存在 Bot 自己的技能库里，和粘贴导入的一样；`getAgentWorkflows` 列出时 `source` 是 `workflow`，不是只读的 `managed`/`plugin`，`deleteAgentWorkflow` 可删）。
- 什么都没装时总结里不提。

### 17.4 客户端

- 新接口 `GET /local/apprentice-learning`（设备认证，已加进 `WEB_DEVICE_PATHS`）→ `{ items: { <agentId>: { state, startedAt } } }`，只含本账号能看的 Bot；
- 界面模块经 `rokbot-local:ux` 的 `learning` 动作取（`{ available, items }`）。名单的「学习中」小标、等待卡、办公室抽屉的「学习中」都以它为准；有 Bot 在学时每 15 秒问一次。Host 回 404（旧 Host）时退回第 4.2 节的猜法；
- 等待卡：「正在学习这份工作，学完会告诉你。建议等学完再派活。」（12-22），输入框一直可用，只是提示先别急着派活；
- 办公室的标签：`office.js` 自己按「没岗位没职责」猜（`rokOfficeLearning`），recipe 不改。界面模块在抽屉的 `h2` 上设 `data-rokbot-ux-learning`：Host 说在学就用 `::after` 显示「学习中」，并藏起办公室自己的标签；不在学就只藏。不往 React 管的节点里插东西。

### 17.5 新旧版本混用

- 旧客户端连新 Host：「招一个学徒」仍直接建「新学徒」（没有岗位，不进学习期，照旧问岗位）；办公室弹窗填了岗位的会进学习期，客户端看不到「学习中」小标，但会收到即时回复和学完的消息；
- 新客户端连旧 Host：表单照样有，岗位、职责随 `createAgent` 一起存；`/local/apprentice-learning` 404，退回老的猜法，新 Bot 照旧开场。

### 17.6 测试

- Host：`host/tests/apprentice-learning.test.mjs`（状态文件、即时回复与 `pending`、群里跳过、学习步骤与限时、岗位资料 60 秒上限、技能与知识库并行）、`apprentice-learning-http.test.mjs`（接口按账号过滤）、`local-onboarding.test.mjs`（压掉开场、学完的消息与合并的一轮）、`skill-learning.test.mjs`（假 GitHub/Reddit/模型：限流、超时、超大、各类恶意内容、许可证、重定向到他域、重复运行、开关、旧数据、管理接口）；
- 客户端：`mac/tests/desktop-ux-bridge.test.mjs`（`hireProfile`、`learning`）、`apprentice-ux.test.mjs`；
- 浏览器：`web/tests/apprentice-hire-form.browser.test.mjs`（表单、等待卡、办公室标签），需要 `ROKBOT_TEST_PLAYWRIGHT_CORE`。

## 18. 「添加新设备」：用户自己生成配对码

已登录的人在左下头像菜单点「添加新设备」，给**自己的账号**生成一个配对码，在新电脑或手机上填地址和配对码就能连上，不用再找管理员。不改 recipe，和 §16 一样在界面模块和主进程里做。

### 18.1 Host

- 设备接口（设备认证，三条都在 `WEB_DEVICE_PATHS` 里；`host/server/device-self-pairing.mjs`）：
  - `GET /local/pairing-codes` → `{ available: true, serverUrl, webUrl }`；网页版没开时 `webUrl` 为 `null`；
  - `POST /local/pairing-codes` → 201 `{ id, pairingKey, expiresAt, ttlSeconds, serverUrl, webUrl }`。复用管理页的 `createPairing`（6 位、5 分钟、只能用一次），账号永远是这台设备所属的账号；请求里带了别的 `userId` 直接 403「只能给自己的账号添加设备」。同一台设备再生成，之前没用掉的那个立刻作废；
  - `GET /local/pairing-codes/<id>` → `{ status: 'pending' | 'used' | 'expired' }`，只能查本设备生成的，别的一律 404；
- 频率：每台设备、每个账号各 10 分钟 10 次，超了 429「生成配对码太频繁了，请 N 分钟后再试」；
- 作废：生成它的设备被撤销、账号被停用、管理员关掉开关时，没用掉的配对码都作废；兑换时还会再查一次生成它的设备是否还在、是否同一账号；
- 新设备一律是 `pairedWith: 'pairing-key'`，记下 `addedBy: { deviceId }`；管理页「设备与通知」在设备下面显示「由 <设备名> 添加」（那台设备已删掉时显示「由另一台设备添加」）。新设备拿到的是账号本身的角色，拿不到管理员密码配对设备的模型设置权限；
- 哪些设备能生成：桌面、iOS、Android、网页版，配对方式是管理员密码、用户密码、配对码、网页登录（`admin-web`、`user-web`）或旧版没记配对方式的设备。Host 目前没有试用门户、访客、API 类设备令牌；以后加了新的设备类型或配对方式，不在名单里就不能生成，要先评估再加进 `canAddDevices`；
- 管理员开关：「设备与通知 → 添加设备 → 允许用户自己添加设备」（`GET/PUT /admin/api/self-pairing { enabled }`，存在 `/data/self-pairing.json`，默认开，只有管理员能改）。关掉后设备接口回 403，客户端菜单里这一项消失；
- 配对码本身不写日志，Host 只存它的哈希；状态查询用的是 id。

### 18.2 客户端（桌面、网页版）

- `add-device.cjs`（界面）+ `add-device-bridge.mjs`（请求，经 `ux-bridge.mjs` 的 `add-device-available`、`add-device-create`、`add-device-status`）。桌面由 `apprentice-ux.cjs` 直接 `require`；网页版打包成 `client/desktop/add-device.js`，`bridge.js` 在 `apprentice-ux.js` 之前引入；
- 菜单：复制官方「设置」一行（同 16.2），放在「我要反馈/吐槽」上面（没有反馈项时放在「设置」上面），图标 `data-icon-name="rokbot-add-device"`。打开菜单时，上次询问超过 1 分钟就再问一次；另外每 5 分钟、`refresh()` 时也问。Host 回 404（旧 Host）或 403（开关关着）时不显示；
- 弹窗（复用 `.rokbot-ux-veil` / `.rokbot-ux-dialog` / `.rokbot-ux-button`，跟随官方主题变量）：
  - 标题「添加新设备」；「服务地址」一行、「网页版地址」一行，没配的那行不显示。桌面的服务地址优先用自己连 Host 时填的地址（公网地址、填写的地址；Tailcat 链接原样显示），否则用 Host 给的；
  - 大字号的 6 位配对码、倒计时「还剩 4:59 · 5 分钟内有效，只能用一次」；提示「在新设备上打开 RokBot，填上面的地址和配对码。」和警告「不要把配对码发给别人，拿到的人能登录你的账号。」；
  - 按钮：关闭、重新生成、复制（主按钮；把地址和配对码一起复制，各占一行）。没有剪贴板接口（http 地址）时退回 `execCommand('copy')`；
  - 每 3 秒问一次状态：用掉了显示「新设备已连上」；到时间或 Host 说过期了显示「已过期，请重新生成」，复制按钮变灰；生成太频繁显示 Host 的原话；开关在这期间被关掉时显示「管理员已关闭这个功能」，菜单项随之消失；
  - 键盘：Esc 关闭，Tab/Shift+Tab 在弹窗里循环，焦点被官方菜单抢走时拉回来；有配对码后焦点在「复制」，复制变灰时移到「重新生成」；关闭后焦点回到头像按钮。配对码带逐字的 `aria-label`，状态变化经 `role="status"` 朗读；
  - 关闭弹窗即停止倒计时和询问；弹窗里的按键、粘贴、复制事件都不往外冒，不会进到对话输入框，也不会发给 Bot；
- 中英文跟随界面语言。不做二维码；手机客户端不改。

### 18.3 新旧版本混用

- 旧客户端连新 Host：没有这一项，管理页照样能生成配对码；
- 新客户端连旧 Host：`/local/pairing-codes` 404，菜单里没有这一项，其余不受影响；
- 网页版用旧界面包连新 Host 同上（界面包没有这个文件时 `RokBotAddDevice` 不存在，菜单照旧）。

### 18.4 测试

- Host：`host/tests/device-self-pairing.test.mjs`（只能给自己账号、带别人的 `userId`、一次性、过期、再生成作废旧的、频率、撤销与停用后作废、开关与只有管理员能改、`addedBy`、`canAddDevices`）；`host/tests/web-client.test.mjs`（网页版路由）；
- 客户端：`mac/tests/desktop-add-device.test.mjs`（三个动作、404/403、地址过滤、文案、复制内容）、`apprentice-ux.test.mjs`、`web/tests/web-apprentice-ux.test.mjs`（打包与引入顺序）；
- 浏览器：`web/tests/add-device-menu.browser.test.mjs`（菜单位置与隐藏、弹窗各状态、复制、键盘、停止询问、英文与深色），需要 `ROKBOT_TEST_PLAYWRIGHT_CORE`。
