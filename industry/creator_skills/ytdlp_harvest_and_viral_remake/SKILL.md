---
name: ytdlp_harvest_and_viral_remake
display_name: 视频链接/B-Roll 抓取 → 骨架拆解 → 高原创爆款二创
category: media_harvesting
description: 支持输入抖音/小红书/B站/YouTube 链接或创作主题，调用 yt-dlp 与多源免版权 B-Roll 引擎完成素材探测与镜头入库，拆解爆款黄金 3 秒钩子与叙事节奏，遵循「拆骨不抄皮」原则完成反同质化重写与 5-gram 原创度审计。
tags:
  - yt-dlp素材抓取
  - B-Roll空镜
  - 爆款拆解
  - 原创度审计
tools:
  - probe_video_url
  - harvest_video_ytdlp
  - search_broll_footage
  - download_broll_clip
  - disassemble_viral_article
  - rewrite_viral_clone
  - audit_content_originality
pipeline:
  - step: 1
    tool: search_broll_footage
    label: 多源免版权 B-Roll 视觉素材检索
    args:
      query: "$input.topic"
      limit: 6
      orientation: "all"
  - step: 2
    tool: download_broll_clip
    label: 入库标准化 H.264 B-Roll 空镜素材
    args:
      query: "$input.topic"
      max_seconds: 6
  - step: 3
    tool: disassemble_viral_article
    label: 拆解同赛道爆款首屏钩子与论证骨架
    args:
      title: "$input.topic"
      platform: "wechat_mp"
  - step: 4
    tool: rewrite_viral_clone
    label: 反同质化骨架复刻与新证据二创重写
    args:
      topic: "$input.topic"
      target_type: "article"
  - step: 5
    tool: audit_content_originality
    label: 5-gram 查重·套话扫描与原创度审计
    args: {}
---

# 视频链接/B-Roll 抓取 → 骨架拆解 → 高原创爆款二创

## 适用场景
当用户粘贴一条外部平台爆款分享链接/BV号，或给出希望二创的对标选题时，自动完成视觉空镜储备、叙事结构拆解、去重改写与原创度红线核验。

## 标准执行 SOP
1. **素材探测与 B-Roll 储备 (`probe_video_url` / `search_broll_footage` / `download_broll_clip`)**：若输入含 URL 则探测多清晰度流并无水印入库；同时按主题检索并入库 H.264 免版权 B-Roll 镜头。
2. **爆款骨架提取 (`disassemble_viral_article`)**：抽离首 3 秒冲突钩子、章节推进弧线、数据/故事配比与互动收尾公式，只留骨架不抄原句。
3. **新选题重构 (`rewrite_viral_clone`)**：注入创作者人设与全新证据论据生成高辨识度二创主稿。
4. **原创度红线审计 (`audit_content_originality`)**：确保 5-gram 文本重合度低于 8%、零《广告法》极限违禁词、零高频 AI 陈词滥调。
