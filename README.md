# pi-robot 桌面客户端

pi-robot 的 Windows 外壳：窗口、托盘常驻、系统通知、开机启动。界面由你自己的 pi-robot Host 提供，所以客户端里没有任何地址、账号和密钥，第一次打开时填 Host 地址。

这个分支是独立的项目，和本仓库主分支的代码没有关系，也不包含主分支的任何内容。

## 构建

推送到这个分支后，GitHub Actions 会在 Windows 上编译、安装并试用一遍（`test/run.mjs`），产物在 Actions 的 Artifacts 里。本地：

```sh
npm ci
npx tauri build
```

安装包没有代码签名，第一次运行时 Windows 会提示“未知发布者”。
