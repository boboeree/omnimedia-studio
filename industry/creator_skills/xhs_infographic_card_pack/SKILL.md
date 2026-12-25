---
name: xhs_infographic_card_pack
display_name: 小红书 3:4 杂志级图文套卡 + 数据图表全家桶
category: editorial_visuals
description: 专为小红书与微信公众号小绿书打造的高收藏率视觉生产力技能：一键渲染双序列对比柱状图、标准化四步 SOP 流程图、3:4 衬线金句海报、1080×1440 多页知识套卡以及 ≤20 字高点击率种草标题。
tags:
  - 小红书套卡
  - 数据可视化
  - SOP流程图
  - 金句海报
tools:
  - render_comparison_bar_chart
  - render_sop_flowchart
  - render_golden_quote_poster
  - slice_xhs_social_cards
  - generate_ab_ctr_titles
pipeline:
  - step: 1
    tool: render_comparison_bar_chart
    label: 渲染双序列量化效能对比图
    args:
      topic: "$input.topic"
      aspect: "3:4"
  - step: 2
    tool: render_sop_flowchart
    label: 渲染四步可执行 SOP 流程图卡
    args:
      topic: "$input.topic"
      aspect: "16:9"
  - step: 3
    tool: render_golden_quote_poster
    label: 渲染 1080×1440 杂志级金句分享海报
    args:
      topic: "$input.topic"
  - step: 4
    tool: slice_xhs_social_cards
    label: 切片生成小红书 3:4 高清图文套卡
    args:
      topic: "$input.topic"
      max_cards: 5
  - step: 5
    tool: generate_ab_ctr_titles
    label: 优选小红书 ≤20 字黄金种草 A/B 标题
    args:
      topic: "$input.topic"
      platform: "xiaohongshu"
---

# 小红书 3:4 杂志级图文套卡 + 数据图表全家桶

## 适用场景
当创作者需要把干货方法论、效率对比或实操清单快速转化为小红书 / 小绿书高收藏率视觉笔记时调用。所有图片均采用本地高 DPI Pillow + CJK 避头尾引擎渲染，零乱码、零文字溢出。

## 标准执行 SOP
1. **量化反差图 (`render_comparison_bar_chart`)**：首图/次图用直观数据差建立专业信任感。
2. **行动路径图 (`render_sop_flowchart`)**：把复杂概念拆成读者一眼看懂的 4 步实操路线。
3. **情绪金句卡 (`render_golden_quote_poster`)**：浓缩全文最具转发价值的判断句。
4. **3:4 轮播套卡 (`slice_xhs_social_cards`)**：统一配色与版式生成 1080×1440 完整笔记图组。
5. **20 字合规标题 (`generate_ab_ctr_titles`)**：严格遵守小红书 20 字标题红线与反违禁词规范。
