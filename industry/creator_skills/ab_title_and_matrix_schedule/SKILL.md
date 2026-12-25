---
name: ab_title_and_matrix_schedule
display_name: 爆款 A/B 标题实验 + 五端文案合规校验 + 内容日历排期
category: scheduling_distribution
description: 面向日常矩阵运营与增长实验：围绕主题生成 4 种原型高点击率 A/B 候选标题并量化打分，自动改写公众号/小红书/抖音/B站/视频号五套原生文案，执行平台字数与广告法合规自动修复，并将优胜方案排入内容日历看板。
tags:
  - A/B标题评分
  - 五端文案改写
  - 广告法合规
  - 内容日历排期
tools:
  - generate_ab_ctr_titles
  - adapt_five_platform_copy
  - validate_five_platform_compliance
  - schedule_content_calendar
pipeline:
  - step: 1
    tool: generate_ab_ctr_titles
    label: 四原型爆款 A/B 标题生成与五维 CTR 评分
    args:
      topic: "$input.topic"
      platform: "wechat_mp"
  - step: 2
    tool: adapt_five_platform_copy
    label: 一鱼多吃改写五平台原生语态文案
    args:
      topic: "$input.topic"
  - step: 3
    tool: validate_five_platform_compliance
    label: 五端字数·视频号短标题·广告法极限词合规校验
    args:
      topic: "$input.topic"
      auto_fix: true
  - step: 4
    tool: schedule_content_calendar
    label: 绑定冠军标题排入多平台内容日历看板
    args:
      topic: "$input.topic"
      stage: "scheduled"
      priority: "high"
---

# 爆款 A/B 标题实验 + 五端文案合规校验 + 内容日历排期

## 适用场景
当主稿或选题方向已确定，运营团队需要完成「标题点击率优选 → 五平台语态适配 → 平台红线与广告法体检 → 看板排期落库」的标准化发布准备闭环时调用。

## 标准执行 SOP
1. **A/B 标题实验 (`generate_ab_ctr_titles`)**：对悬念反常识、数字账单、身份痛点、对比实测四类标题按好奇心、具体度、共鸣感、字数安全与合规度综合排序。
2. **五端原生改写 (`adapt_five_platform_copy`)**：告别生硬群发，按公众号深度风、小红书种草风、抖音口播钩子、B站章节摘要与视频号短标题分别定制。
3. **合规网关体检 (`validate_five_platform_compliance`)**：自动剥离《广告法》绝对化用语并修复视频号短标题特殊标点。
4. **日历看板锁档 (`schedule_content_calendar`)**：写入 `content_calendar` 已排期列，保留全部 A/B 实验分数供复盘。
