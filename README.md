# 月汐居 · Tideline Moonlit

一座海边小屋，一轮月亮。在浏览器里慢慢走一圈：暖光客厅、窗边的电脑、餐厨和水槽，推开玻璃门到月下露台，沿着灯光栈道走到海边，回头看看亮着灯的房子。

A quiet walk through a seaside house under the moon — in the browser, fully offline.

**▶ 在线试玩（Lite，约 2.6 MB）：https://douy.org/play/tideline/**

![月汐居](preview/gallery.jpg)

| | | |
|---|---|---|
| ![暖光客厅](preview/01-living.jpg) | ![窗边电脑](preview/02-desk.jpg) | ![月下露台](preview/05-terrace.jpg) |
| ![反射水池](preview/06-pool.jpg) | ![灯光栈道](preview/07-boardwalk.jpg) | ![回望住宅](preview/09-house.jpg) |

## 玩法 · Controls

| 按键 | 作用 |
|---|---|
| W A S D | 移动（Shift 快走） |
| 鼠标 / 方向键 | 观察（指针锁不上时按住左键拖动） |
| E | 看向物品时互动：玻璃门、电视、电脑、海景长椅 |
| M / H / F / P | 地图 / 隐藏界面 / 全屏 / 无界面截图 |
| N / V / R / Esc | 环境音 / 视野 / 回到入口 / 暂停 |

需要桌面版 Chrome 或 Edge。

## 两个版本

- **Lite**（`play/index.html`，约 2.6 MB）：减面、压缩贴图与光照，单个文件，双击即玩，也就是在线试玩的版本。
- **完整版**（约 287 MB，见 [Releases](../../releases)）：保留原始分辨率的材质、Cycles 烘焙的 HDR 光照贴图和实时反射。

## 做了什么

- 光照：Blender Cycles 路径追踪烘焙 → RGBM HDR 光照贴图 → Open Image Denoise 降噪，网页里配合实时反射。
- 夜空与海：NASA 星图和月面贴图、有起伏的低浪海面、月光反射与近岸浪沫，浅水池能看到池底。
- 声音：真实海浪和风声录音，随房间、门的开合、距离和朝向改变音量、频率和声像。
- 走路手感：碰撞、镜头平滑、失焦清理输入、高分屏反射视口等细节都修过。

## 源码 · Source

`source/` 里是运行时代码（`game_src.js` 组装场景，`navigation.js` 移动，`acoustics.js` 声音，`environment.js` 天空与水面）、页面模板，以及 Blender 建模 / 烘焙 / 打包脚本。修改运行时代码后的重新打包方法见 `source/README.md`。

Blender 工程文件和原始素材包体积太大，没有放进仓库。

## 授权 · License

- 代码与原创内容：[MIT](LICENSE)，可商用。
- 第三方素材按各自条款：Poly Haven 贴图与模型（CC0）、Freesound 录音（CC0）、NASA 星图与月面（NASA 媒体使用指南），详见 [ASSET_CREDITS.txt](ASSET_CREDITS.txt) 与 [ASSET_MANIFEST.json](ASSET_MANIFEST.json)。
- three.js（MIT）、meshoptimizer（MIT），见 [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt)。
