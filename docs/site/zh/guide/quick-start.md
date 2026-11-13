# 快速开始

保存密码记录，复制单个字段，并通过 WebDAV 在 Windows 和 Android 之间同步。

## 创建保险库

设置至少 8 个字符的主密码并输入两遍。请妥善保管：主密码无法找回。下次进入时，使用这个密码解锁保险库。

## 添加密码记录

解锁后默认进入「密码」页。新增记录包含六个字段：

- 平台：服务名称。
- 账号：账号标识，与用户名分别保存。
- 用户名。
- 密码。
- 邮箱。
- 其他：补充备注。

保存后，可以按平台、账号或用户名搜索。选中记录，使用对应按钮复制用户名、密码或邮箱。密码默认隐藏，需要时再显示。编辑已有记录时，不修改密码会保留已保存的秘密。

## 使用 WebDAV 同步

打开「设置 › 同步」，配置 WebDAV 存储。先在第一台设备创建同步空间，再在另一台设备使用已有空间的凭据加入。两端使用相同的 WebDAV 位置；分别创建两个独立空间不会自动连接。

修改记录后执行同步，再在另一台设备同步以接收改动。连接失败不会替换本地已保存记录；恢复连接后重试。本地加密继续保留。

## 离开时锁定

使用「锁定」立即锁定保险库。在设置中调整无操作自动锁定时间。再次进入时输入主密码。

## 个人版范围

个人版界面只聚焦密码记录和 WebDAV。导航不提供验证码、二维码迁移、浏览器集成、密码生成、导入、导出和备份工具。已有保险库数据保留原格式。

## 从源码运行 Windows Electron 应用

在仓库根目录构建 Rust 宿主和 Electron 应用：

```bash
cargo build -p lockra-desktop --bin lockra-host --features host
corepack pnpm --filter @lockra/desktop electron:build
env -u ELECTRON_RUN_AS_NODE apps/desktop/node_modules/electron/dist/electron.exe apps/desktop
```

以上命令使用 Bash。必须移除 `ELECTRON_RUN_AS_NODE` 环境变量，Electron 才会启动桌面窗口。隔离试用时，在启动前将 `LOCKRA_DATA_DIR` 和 `LOCKRA_CONFIG_DIR` 指向独立测试目录；重启时继续使用相同目录即可重新打开测试保险库。不要将试用指向日常保险库。
