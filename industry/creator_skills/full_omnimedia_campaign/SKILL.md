---
name: full_omnimedia_campaign
display_name: 全链路一人媒体战役（调研→专栏→双图表→五端发布包→日历排期）
category: scheduling_distribution
description: 旗舰级全媒体矩阵战役技能：串联 STORM 三视角调研、四角色深度专栏写作、量化对比柱状图、六维竞争力雷达图、五平台合规发布物料 .zip 打包与内容日历自动排期，一次执行交付完整多端数字资产包。
tags:
  - 全链路战役
  - 一人媒体
  - 五端发布包
  - 旗舰工作流
tools:
  - run_storm_topic_research
  - write_deep_article
  - render_comparison_bar_chart
  - render_capability_radar_chart
  - package_omnimedia_publish_bundle
  - schedule_content_calendar
pipeline:
  - step: 1
    tool: run_storm_topic_research
    label: STORM 三视角交叉质询深度调研
    args:
      topic: "$input.topic"
      mode: "topic"
      angle: "contrarian"
  - step: 2
    tool: write_deep_article
    label: 四角色协同撰写深度主稿
    args:
      topic: "$input.topic"
      theme_id: "vermilion_editorial"
  - step: 3
    tool: render_comparison_bar_chart
    label: 渲染主题量化对比柱状图
    args:
      topic: "$input.topic"
      aspect: "16:9"
  - step: 4
    tool: render_capability_radar_chart
    label: 渲染六维传播力与原创度审计雷达图
    args:
      topic: "$input.topic"
      aspect: "4:5"
  - step: 5
    tool: package_omnimedia_publish_bundle
    label: 打包五端合规全矩阵发布物料包 (.zip)
    args:
      topic: "$input.topic"
  - step: 6
    tool: schedule_content_calendar
    label: 写入多平台内容日历看板排期
    args:
      topic: "$input.topic"
      stage: "scheduled"
      priority: "high"
---

# 全链路一人媒体战役（调研→专栏→双图表→五端发布包→日历排期）

## 适用场景
适用于每周重磅主打选题或新品/新趋势深度战役，帮助一人团队或精品内容工作室在数秒至一分钟内完成从一手证据归档到五端发布 `.zip` 压缩包与排期看板的全流程交付。

## 标准执行 SOP
1. **深度调研建档 (`run_storm_topic_research`)**：多角色交叉核验信源，生成结构化 `topic_dossiers`。
2. **旗舰专栏定稿 (`write_deep_article`)**：产出结构扎实、去套话的深度长文。
3. **双图视觉背书 (`render_comparison_bar_chart` + `render_capability_radar_chart`)**：同时生成外部效能对比柱状图与内部六维内容质量雷达图。
4. **五端打包归档 (`package_omnimedia_publish_bundle`)**：一次性通过五端合规校验并生成 `.zip` 多平台分发包。
5. **日历排期闭环 (`schedule_content_calendar`)**：将整套资产绑定进内容日历。
