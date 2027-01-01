<p align="center">
  <img src="public/icon.svg" width="82" height="82" alt="共鸣图标">
</p>

<h1 align="center">共鸣 · Resonance</h1>

<p align="center">
  <strong>在 Ubuntu 桌面上听本地音乐，也能接着听网易云歌单。</strong>
</p>

<p align="center">
  <a href="https://github.com/Ajun11/resonance-music/releases/latest"><strong>下载 Ubuntu 安装包</strong></a>　·　
  <a href="#安装与升级">安装指南</a>　·　
  <a href="docs/guide.md">使用手册</a>　·　
  <a href="#许可与版权">非商业许可</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/night.jpg">
    <img src="docs/images/lyrics.jpg" width="100%" alt="共鸣沉浸播放页，左侧是《月海航线》的帆船封面，右侧同步高亮示例歌词，底部显示播放控制">
  </picture>
</p>

共鸣是一款独立开发的 **Ubuntu 桌面音乐播放器**。导入本地曲目后就能播放，无需账号。使用网易云音乐个人歌单和会员功能时，请通过应用内的网易云音乐官方页面登录自己的账号。

**共鸣是非官方客户端。** 在线播放由网易云音乐网页播放器提供，能否播放完整曲目取决于平台授权和当前账号权益。请尊重音乐人及其他权利人的版权。

## 安装与升级

目前提供 **Ubuntu 22.04 LTS · amd64（x86-64）** 的 `.deb` 安装包。安装前可运行 `dpkg --print-architecture` 确认输出为 `amd64`。

1. 打开 [最新发行版](https://github.com/Ajun11/resonance-music/releases/latest)，在 **Assets** 中下载同一版本的 `.deb` 和 `.deb.sha256`，放在同一个目录。
2. 如果共鸣正在运行，请从托盘菜单选择「退出共鸣」。在下载目录打开终端，以 [v0.8.1](https://github.com/Ajun11/resonance-music/releases/tag/v0.8.1) 为例执行以下命令。

   ```bash
   version=0.8.1
   package="resonance-music_${version}_amd64.deb"
   sha256sum -c "${package}.sha256" && sudo apt install "./${package}"
   ```

3. 在 Ubuntu 应用菜单搜索 **共鸣** 或 **Resonance**。首次使用可直接播放「精选试听」中的六段器乐短曲。

升级时将 `version` 改为下载的版本号，按同样步骤安装即可。校验失败时请重新下载两个文件。卸载、备份设置和应用内更新见[使用手册](docs/guide.md#升级与卸载)。

## 听歌时的三种界面

**沉浸歌词**　点击底栏封面，跟随时间轴查看歌词。点击任意一句可以跳到对应位置。在线歌词支持逐字高亮和译文，具体取决于平台返回的数据。本地音乐可导入 LRC 文件。

**迷你播放器**　点击顶部的迷你播放器按钮，把常用控制留在桌面一角。切歌时背景会随封面变色，点小封面即可返回主窗口。

<p align="center">
  <img src="docs/images/mini.png" width="48%" alt="月海航线，深蓝色渐变迷你播放器">
  <img src="docs/images/mini-warm.png" width="48%" alt="灼热回声，橙红色渐变迷你播放器">
</p>

**全屏展示**　在歌词页按 <kbd>F11</kbd>，可切换经典、时钟、黑胶和纯封面四种样式。鼠标静止后控件会自动隐藏，按 <kbd>Esc</kbd> 返回歌词页。

<p align="center">
  <img src="docs/images/vinyl.jpg" width="100%" alt="黑胶展示模式，唱片居中，控制栏已自动隐藏">
</p>

## 音乐库与桌面功能

| 功能 | 如何使用 |
| --- | --- |
| 本地音乐 | 导入音频、创建歌单、管理本地收藏。输入关键词筛选本地曲目，按 <kbd>Enter</kbd> 搜索网易云音乐。 |
| 在线歌单 | 登录后查看「我喜欢的音乐」、创建和收藏的歌单。点击在线曲目的红心会更新当前网易云账号。 |
| 桌面歌词 | 在「设置 → 桌面」开启，左键拖动，右键单独关闭。可调节透明度和鼠标穿透。 |
| 音效与定时 | 在「设置 → 音效」调节十段均衡器、左右声道和睡眠定时。网页音频不支持处理时会使用原声。 |
| 系统集成 | 支持托盘、MPRIS 媒体键、深浅主题和登录后启动。自动清理网页缓存默认每 5 天一次，也可手动清理。 |

[查看快捷键、音效设置与常见问题](docs/guide.md) · [报告问题](https://github.com/Ajun11/resonance-music/issues)

## 从源码运行

开发环境使用 **Node.js 24、npm、Git** 和 Ubuntu 图形桌面。共鸣的桌面窗口由 Electron 提供，界面使用 Vue 3 与 TypeScript。

```bash
git clone https://github.com/Ajun11/resonance-music.git
cd resonance-music
npm ci
node node_modules/electron/install.js
npm run build
npm start
```

关闭开发窗口后，运行 `npm test` 执行隔离测试。构建 `.deb` 使用 `./package-deb.sh`。系统依赖、测试选项和打包步骤见[开发说明](docs/guide.md#开发与测试)。

## 许可与版权

**源码公开，仅限非商业使用。** 共鸣采用 [PolyForm Noncommercial License 1.0.0](LICENSE)（[SPDX 记录](https://spdx.org/licenses/PolyForm-Noncommercial-1.0.0.html)）。在许可允许的范围内，可以学习、修改和分享共鸣。未经另行授权，请勿出售共鸣、将其集成到收费产品中或用于商业服务。分发时请附上许可原文或其网址，并保留 [NOTICE](NOTICE) 中的必要声明。具体范围以许可原文为准。

- **网易云音乐**　共鸣与网易及网易云音乐没有隶属、合作或官方授权关系。相关名称和商标归各自权利人所有。使用在线功能时，请遵守[网易云音乐](https://music.163.com/)的用户协议和版权规则。
- **音乐与素材**　歌曲、录音、歌词和封面的版权归各自权利人所有。项目许可不授予这些在线内容的复制、下载或传播权。共鸣不提供绕过会员或版权限制的功能。截图使用项目内置的演示图集与示例歌词，详见[素材说明](ASSETS.md)。
- **第三方软件**　Electron、Vue、Lucide 等组件各自适用原许可，详见[第三方许可声明](THIRD_PARTY_NOTICES.md)。

如需反馈版权问题，请在 [Issues](https://github.com/Ajun11/resonance-music/issues) 中说明涉及的文件或页面、权利归属及希望采取的处理方式。请勿公开个人证件、账号凭据或未获授权的音频。
