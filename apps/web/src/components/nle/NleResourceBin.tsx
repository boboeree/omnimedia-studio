import { useState } from 'react';
import { Badge, Button, Flex, SegmentedControl, Text } from '@radix-ui/themes';
import {
  Check,
  Film,
  Layers,
  Palette,
  Plus,
  Shuffle,
  Sliders,
  Type,
} from 'lucide-react';
import { fmtDuration } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import type { HarvesterItem } from '@/types/models';
import type {
  NleColorGradeSpec,
  NleFxTemplateSpec,
  NleMotionPresetSpec,
  NleTransitionSpec,
} from './nleTypes';

export interface NleResourceBinProps {
  libraryItems: HarvesterItem[];
  motionPresets: NleMotionPresetSpec[];
  fxTemplates: NleFxTemplateSpec[];
  transitions: NleTransitionSpec[];
  colorGrades: NleColorGradeSpec[];
  activeColorGrade: string;
  selectedTransition?: string;
  onInsertMediaClip: (item: HarvesterItem, targetTrack: 'V1' | 'V2') => void;
  onApplyMotionPreset: (presetId: string) => void;
  onInsertFxTemplate: (tpl: NleFxTemplateSpec) => void;
  onInsertSubtitleCue: () => void;
  onApplyTransition: (transitionId: string) => void;
  onSelectColorGrade: (gradeId: string) => void;
}

export function NleResourceBin({
  libraryItems,
  motionPresets,
  fxTemplates,
  transitions,
  colorGrades,
  activeColorGrade,
  selectedTransition,
  onInsertMediaClip,
  onApplyMotionPreset,
  onInsertFxTemplate,
  onInsertSubtitleCue,
  onApplyTransition,
  onSelectColorGrade,
}: NleResourceBinProps) {
  const [tab, setTab] = useState<'media' | 'fx' | 'transitions' | 'luts'>('media');

  return (
    <div
      className="omnicut-pane"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        background: '#111317',
        borderRight: '1px solid rgba(255, 255, 255, 0.07)',
        maxHeight: 420,
      }}
    >
      <SegmentedControl.Root
        value={tab}
        onValueChange={(v) => setTab(v as typeof tab)}
        size="1"
      >
        <SegmentedControl.Item value="media">媒体库</SegmentedControl.Item>
        <SegmentedControl.Item value="fx">动效</SegmentedControl.Item>
        <SegmentedControl.Item value="transitions">转场</SegmentedControl.Item>
        <SegmentedControl.Item value="luts">调色</SegmentedControl.Item>
      </SegmentedControl.Root>

      {/* 1. Media Bin */}
      {tab === 'media' ? (
        <Flex direction="column" gap="2" style={{ overflowY: 'auto', flex: 1 }}>
          <Flex justify="between" align="center">
            <Text size="1" color="gray">
              素材资源池 ({libraryItems.length})
            </Text>
            <Button
              size="1"
              variant="soft"
              color="gray"
              type="button"
              onClick={onInsertSubtitleCue}
            >
              <Type size={11} />
              插入字幕
            </Button>
          </Flex>

          {libraryItems.length === 0 ? (
            <div
              style={{
                padding: '14px 10px',
                borderRadius: 6,
                border: '1px dashed rgba(255,255,255,0.12)',
                color: '#94A3B8',
                fontSize: 12,
              }}
            >
              当前素材库暂无额外条目，可直接切换顶部项目或添加动效铭牌与字幕片段。
            </div>
          ) : (
            libraryItems.map((item) => {
              const raw = item as unknown as Record<string, unknown>;
              const thumb = String(
                item.thumbnail_url || raw.cover_url || item.file_url || '',
              );
              return (
                <div
                  key={String(item.id)}
                  style={{
                    padding: '8px 9px',
                    borderRadius: 6,
                    background: '#171A20',
                    border: '1px solid rgba(255, 255, 255, 0.07)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <Flex align="center" gap="2">
                    {thumb && thumb.match(/\.(png|jpg|jpeg|webp)$/i) ? (
                      <img
                        src={safeUrl(thumb)}
                        alt=""
                        style={{
                          width: 42,
                          height: 28,
                          objectFit: 'cover',
                          borderRadius: 4,
                          flexShrink: 0,
                          background: '#0D0F12',
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 42,
                          height: 28,
                          borderRadius: 4,
                          background: '#0D0F12',
                          border: '1px solid rgba(255,255,255,0.08)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Film size={13} color="#94A3B8" />
                      </div>
                    )}
                    <Flex direction="column" style={{ minWidth: 0, flex: 1 }}>
                      <Text
                        size="1"
                        weight="medium"
                        style={{
                          color: '#F1F5F9',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {stripEmojis(item.title || `素材 #${item.id}`)}
                      </Text>
                      <Text size="1" color="gray" className="studio-mono">
                        {stripEmojis(item.platform || 'local')} · {fmtDuration(item.duration_sec || 4)}
                      </Text>
                    </Flex>
                  </Flex>

                  <Flex gap="1">
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      style={{ flex: 1 }}
                      onClick={() => onInsertMediaClip(item, 'V1')}
                    >
                      <Plus size={11} />
                      入 V1 主轨
                    </Button>
                    <Button
                      size="1"
                      variant="soft"
                      color="gray"
                      type="button"
                      style={{ flex: 1 }}
                      onClick={() => onInsertMediaClip(item, 'V2')}
                    >
                      <Layers size={11} />
                      入 V2 画中画
                    </Button>
                  </Flex>
                </div>
              );
            })
          )}
        </Flex>
      ) : null}

      {/* 2. AE Motion Presets & FX Lower-Third Templates */}
      {tab === 'fx' ? (
        <Flex direction="column" gap="2" style={{ overflowY: 'auto', flex: 1 }}>
          <Text size="1" weight="medium" color="gray">
            AE 关键帧运镜预设（应用至当前片段）
          </Text>
          {motionPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyMotionPreset(preset.id)}
              style={{
                appearance: 'none',
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: 6,
                background: '#171A20',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                color: '#F1F5F9',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              <Flex justify="between" align="center">
                <Text size="1" weight="bold">
                  {stripEmojis(preset.name)}
                </Text>
                <Sliders size={11} color="#60A5FA" />
              </Flex>
              {preset.description ? (
                <Text size="1" color="gray" style={{ fontSize: 11, lineHeight: 1.4 }}>
                  {stripEmojis(preset.description)}
                </Text>
              ) : null}
            </button>
          ))}

          <Text size="1" weight="medium" color="gray" mt="1">
            动态新闻铭牌模板（插入 FX 轨）
          </Text>
          {fxTemplates.map((tpl) => (
            <div
              key={tpl.id}
              style={{
                padding: '8px 10px',
                borderRadius: 6,
                background: '#171A20',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Flex direction="column" style={{ minWidth: 0 }}>
                <Text size="1" weight="medium" style={{ color: '#F1F5F9' }}>
                  {stripEmojis(tpl.name)}
                </Text>
                <Text
                  size="1"
                  color="gray"
                  style={{
                    fontSize: 11,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {stripEmojis(tpl.headline || '')}
                </Text>
              </Flex>
              <Button
                size="1"
                variant="soft"
                color="blue"
                type="button"
                onClick={() => onInsertFxTemplate(tpl)}
              >
                <Plus size={11} />
                添加
              </Button>
            </div>
          ))}
        </Flex>
      ) : null}

      {/* 3. Transitions */}
      {tab === 'transitions' ? (
        <Flex direction="column" gap="2" style={{ overflowY: 'auto', flex: 1 }}>
          <Text size="1" color="gray">
            点击转场应用至选中 V1 镜头入点 (FFmpeg xfade / MLT luma)
          </Text>
          {transitions.map((tr) => {
            const active = selectedTransition === tr.id;
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => onApplyTransition(tr.id)}
                style={{
                  appearance: 'none',
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: active ? 'rgba(59, 130, 246, 0.16)' : '#171A20',
                  border: active
                    ? '1px solid #3B82F6'
                    : '1px solid rgba(255, 255, 255, 0.08)',
                  color: '#F1F5F9',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <Flex align="center" gap="2">
                  <Shuffle size={12} color={active ? '#60A5FA' : '#94A3B8'} />
                  <Text size="1" weight="medium">
                    {stripEmojis(tr.name)}
                  </Text>
                </Flex>
                <Badge color={active ? 'blue' : 'gray'} variant="soft" size="1" className="studio-mono">
                  {Number(tr.default_sec || 0).toFixed(2)}s
                </Badge>
              </button>
            );
          })}
        </Flex>
      ) : null}

      {/* 4. Broadcast & Cinema Color LUTs */}
      {tab === 'luts' ? (
        <Flex direction="column" gap="2" style={{ overflowY: 'auto', flex: 1 }}>
          <Text size="1" color="gray">
            全局色彩分级 LUT（实时作用于节目监视器与导出引擎）
          </Text>
          {colorGrades.map((lut) => {
            const isSelected = activeColorGrade === lut.id;
            const swatches = Array.isArray(lut.swatch) ? lut.swatch : ['#15181E', '#D9822B', '#F3E8D8'];
            return (
              <button
                key={lut.id}
                type="button"
                onClick={() => onSelectColorGrade(lut.id)}
                style={{
                  appearance: 'none',
                  textAlign: 'left',
                  padding: '9px 10px',
                  borderRadius: 6,
                  background: isSelected ? 'rgba(59, 130, 246, 0.14)' : '#171A20',
                  border: isSelected
                    ? '1px solid #3B82F6'
                    : '1px solid rgba(255, 255, 255, 0.08)',
                  color: '#F1F5F9',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <Flex justify="between" align="center" gap="2">
                  <Flex align="center" gap="2">
                    <Palette size={12} color={isSelected ? '#60A5FA' : '#94A3B8'} />
                    <Text size="1" weight="bold">
                      {stripEmojis(lut.name)}
                    </Text>
                  </Flex>
                  <Flex align="center" gap="1">
                    {swatches.map((hex, i) => (
                      <span
                        key={i}
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 999,
                          background: hex,
                          border: '1px solid rgba(255,255,255,0.22)',
                          display: 'inline-block',
                        }}
                      />
                    ))}
                    {isSelected ? <Check size={12} color="#60A5FA" /> : null}
                  </Flex>
                </Flex>
                {lut.description ? (
                  <Text size="1" color="gray" style={{ fontSize: 11, lineHeight: 1.4 }}>
                    {stripEmojis(lut.description)}
                  </Text>
                ) : null}
              </button>
            );
          })}
        </Flex>
      ) : null}
    </div>
  );
}
