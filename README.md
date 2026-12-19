# 粒子生命 20

20 类粒子、可编辑 20×20 力表、参数可调的粒子生命小游戏。
物理计算在 Rust 里，编译成 WebAssembly 跑在 Android WebView 里；界面是单文件 HTML。

作者哔哩哔哩主页：<https://space.bilibili.com/1525999910>（奇思妙语胡言乱语）

## 功能

- 力表：选中一种粒子（行），编辑它对 20 种粒子（列）的力；正数吸引、负数排斥，对角是同类之间的力。
- 模板：追逃 / 配对 / 成团 / 分家（只换力表，不动粒子）。
- 随机分开：`随机分布` 只重撒粒子，`随机力表` 只重随机力表。
- 参数：粒子数量、作用半径、力度、软核半径、核排斥、阻尼、速度上限、粒子大小、边界（环绕/反弹）。
- 画面按住拖动可以搅动粒子；粒子从一边出去会从另一边回来（环绕模式）。

## 目录

```
web/            界面源码（index.html / style.css / app.js）
rust/           Rust 物理核心（编译为 wasm32-unknown-unknown）
android/        WebView 壳 Activity、Manifest、图标
tools/          build_wasm.sh / singlefile.py / make_icon.py
tests/test.cjs  Playwright 回归测试（随机分离、模板、参数、帧率）
build.sh        一条命令：Rust -> wasm -> 单文件 HTML -> 签名 APK
```

## 构建

```bash
./build.sh            # 生成 dist/trial.html 与 build/particle-life-1.0.apk
```

依赖：Rust（含 `wasm32-unknown-unknown` 目标）、Node + playwright-core（仅测试）、
javac（JDK 17）、Android SDK platform-23 / build-tools 29.0.3、项目根目录下的 `r8.jar`。

## 测试

```bash
NODE_PATH=/root/workspace/dawnbreak/node_modules node tests/test.cjs
```

参考实现在无头 Chromium（手机同机）上：默认 320 粒子约 60 fps，2400 粒子约 27 fps。

## 作者

- GitHub：[QsmyHyly](https://github.com/QsmyHyly)
- 哔哩哔哩：奇思妙语胡言乱语（[UID 1525999910](https://space.bilibili.com/1525999910)）
