# pi-robot 桌面客户端

pi-robot 的 Windows 外壳：窗口、托盘常驻、系统通知、开机启动，以及在你允许的范围内让 Bot 使用这台电脑。界面由你自己的 pi-robot Host 提供，所以客户端里没有任何地址、账号和密钥，第一次打开时填 Host 地址。

这个分支是独立的项目，和本仓库主分支的代码没有关系，也不包含主分支的任何内容。

## 让 Bot 使用这台电脑

默认关着，在托盘图标的菜单里打开。请求由你的 Host 发来，但能不能做只由客户端判断：文件夹在这里选，确认窗口由客户端自己弹，Host 的网页打不开、答不了、也改不了这些设置。代码在 `src-tauri/src/rules.rs`（规则）和 `computer.rs`（执行）。

- 只接受 https 的 Host 地址；客户端主动去问有没有事做，不开任何端口。
- 看文件、改文件、执行脚本可以分别选“以后都允许”；删除（进回收站），以及带有删除、联网、改系统设置、结束程序的脚本，最多允许到一个任务结束。后者靠关键词识别，防误操作，不防有意隐藏。
- 脚本以当前 Windows 账号的权限运行，不受文件夹限制，所以询问时把全文给你看。
- 设置和记录在 `%APPDATA%\\app.pirobot.desktop` 的 `computer.json`、`computer.log`。

## 构建

推送到这个分支后，GitHub Actions 会在 Windows 上编译、安装并试用一遍（`test/run.mjs`），产物在 Actions 的 Artifacts 里。本地：

```sh
npm ci
npx tauri build
```

安装包没有代码签名，第一次运行时 Windows 会提示“未知发布者”。
