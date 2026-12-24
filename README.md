# OmniMedia Studio（声浪工坊）

AI 驱动的一站式自媒体 **AI 情报流（参考数字生命卡兹克 `AIHOT`）+ 全网热点雷达 + 反同质化创作 + 视频采集去水印 + 神经网络配音剪辑 + 四平台合规一键分发** 工作台。

## 核心功能模块

1. **01 AI 情报流（AIHOT 引擎）**：直连 OpenAI、Google DeepMind、Hugging Face、GitHub AI、arXiv cs.AI、Simon Willison、Hacker News 等一手信源；完整实现「去重 → 预筛 → 双次独立评分与 T1(60)/T2(76) 分级门槛 → 实体防幻觉与答案先行中文摘要 → 独立信源事件聚簇 → **一键生成今日《AI 前沿精选日报》**」，并支持日报一键转为微信公众号深度早报或 60 秒 AI 早报短视频。
2. **02 全网热点雷达与反同质化破局**：实时聚合抖音、B站、知乎、今日头条、百度、V2EX、HN 七大热榜；检索 B站对标爆款视频；输出大众跟风雷区预警与 4 大差异化破局视角（反共识逆向 / 实战避坑 SOP / 跨界降维类比 / 微观算账叙事）。
3. **03 跨平台爬视频与 FFmpeg 双层去水印**：支持 B站 BV 号/链接原生无水印 MP4 流高速提取、抖音分享口令解析、`yt-dlp` 通用兜底与本地上传；内置安全边界钳制的 FFmpeg `delogo` 角落去水印、裁黑边、镜像、色彩微调与变速原创去重。
4. **04 微信公众号深度图文工坊**：内置 `khazix-writer` 去 AI 味禁忌词检测与原创度自检；一键渲染 4 套 100% 内联 CSS 微信主题；375px 手机真机预览；一键 `ClipboardItem("text/html")` 复制富文本直贴公众号后台；生成标准 `900×383` (2.35:1) 首图。
5. **05 AI 视频全能制片厂**：支持抖音 `9:16`、视频号 `3:4`、B站 `16:9` 画幅切换；分镜台词编辑与真实去水印 B-Roll 混剪；`edge-tts` 四主播神经网络配音（含 `espeak-ng` 离线兜底）与毫秒级 `.srt` 字幕；Pillow 透明圆角中文字幕图层 + FFmpeg 合成 `H.264/AAC` 高清 `.mp4` 成片。
6. **06 四平台合规质检与一键分发**：自动校验并一键修复 **微信公众号 / 抖音 / 微信视频号（严格 6–16 字短标题）/ B站（16:9 横屏高斯模糊填充派生 + 分区与标签）** 四端规范及广告法极限违禁词；支持导出包含全部成片、封面、字幕、微信 HTML、清单 JSON 与本机 Playwright 自动上传脚本 `run_local_upload.py` 的 `.zip` 发布包。
7. **07 开源蓝图与 AI 引擎配置**：18+ 开源项目选型矩阵、博主自定义人设、可选 OpenAI/DeepSeek 兼容 API Key 与公众号 `AppID/AppSecret` 配置。

## 快速启动

```bash
# 1. 确保已安装 ffmpeg 与 espeak-ng
sudo apt-get install -y ffmpeg espeak-ng

# 2. 安装 Python 依赖
pip install -r requirements.txt

# 3. 启动服务
python3 -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

访问 `http://localhost:8000` 即可使用。

## 端到端测试

```bash
python3 -m pytest tests/test_e2e_pipeline.py -v -s
```

详细开源项目调研与架构选型见 [docs/OPEN_SOURCE_RESEARCH_AND_ARCHITECTURE.md](docs/OPEN_SOURCE_RESEARCH_AND_ARCHITECTURE.md)。
