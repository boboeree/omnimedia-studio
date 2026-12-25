---
name: dual_host_podcast_and_jianying
display_name: 阿泽 × 知夏双人深潜播客 + 三比例封面 + 剪映草稿包
category: av_nle_production
description: 围绕指定话题构建横纵证据档案，生成深度主理人「阿泽」与犀利追问官「知夏」的双人对话播客（含自然呼吸停顿 MP3、角色标签 SRT/VTT 与动态声波演播室 MP4），配套三比例全平台封面并导出四轨可编辑剪映专业版草稿 .zip。
tags:
  - 双人播客
  - 阿泽×知夏
  - 剪映草稿
  - 多比例封面
tools:
  - build_evidence_dossier
  - produce_dual_host_podcast
  - generate_multi_ratio_covers
  - export_jianying_pro_draft
pipeline:
  - step: 1
    tool: build_evidence_dossier
    label: 构建主题横纵证据档案 (Dossier)
    args:
      topic: "$input.topic"
  - step: 2
    tool: produce_dual_host_podcast
    label: 合成「阿泽 × 知夏」双人播客 MP3 与声波演播室 MP4
    args:
      topic: "$input.topic"
      num_turns: 4
      aspect_ratio: "9:16"
      render_video: true
  - step: 3
    tool: generate_multi_ratio_covers
    label: 渲染 9:16 / 3:4 / 16:9 全平台封面套件
    args:
      title: "$input.topic"
      badge: "双人深潜播客"
  - step: 4
    tool: export_jianying_pro_draft
    label: 导出剪映专业版四轨微秒时间轴草稿 (.zip)
    args:
      topic: "$input.topic"
      aspect_ratio: "9:16"
---

# 阿泽 × 知夏双人深潜播客 + 三比例封面 + 剪映草稿包

## 适用场景
适合把干货长文、行业日报或复杂技术议题转化为更具陪伴感与思辨张力的双人对谈音视频节目，同时保留剪映专业版二次精剪自由度。

## 标准执行 SOP
1. **证据建档 (`build_evidence_dossier`)**：提炼时间线事实与各方争议焦点，确保对谈有理有据。
2. **双主播合成 (`produce_dual_host_podcast`)**：「阿泽」（沉稳拆解技术与商业账本）与「知夏」（代表受众追问痛点与避坑细节）交替发言，自动插入 `0.28s` 自然呼吸停顿并渲染演播室动态波形视频。
3. **三比例封面 (`generate_multi_ratio_covers`)**：同步生成竖屏短视频、小红书与横屏 B 站封面。
4. **剪映工程交付 (`export_jianying_pro_draft`)**：输出含画面轨、配音轨、闪避 BGM 轨与结构化字幕轨的便携剪映 `.zip` 草稿包。
