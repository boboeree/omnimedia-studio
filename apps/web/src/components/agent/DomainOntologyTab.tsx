import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import {
  Badge,
  Button,
  Code,
  Dialog,
  Flex,
  ScrollArea,
  Select,
  Text,
  TextArea,
} from '@radix-ui/themes';
import {
  ArrowRight,
  ArrowUpRight,
  AtSign,
  Database,
  GitBranch,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { resolveStudioKey } from '@/components/copilot/copilotCatalog';
import {
  loadEntityInstancesWithFallback,
  normalizeOntologyOverview,
  resolveEntityRefNavigation,
  syncActiveEntityRefToStore,
} from '@/components/copilot/ontologyHarnessCatalog';
import { api, fmtDate } from '@/lib/api';
import { stripEmojis } from '@/lib/runtime';
import { STUDIO_LABELS, useStudioStore } from '@/store/useStudioStore';
import type {
  OntologyDomainSpec,
  OntologyEntityInstance,
  OntologyEntitySpec,
  OntologyRelationSpec,
} from '@/types/models';

const DOMAIN_VISUAL_META: Record<
  string,
  { color: string; shortLabel: string; colIndex: number }
> = {
  intelligence_domain: { color: '#0EA5E9', shortLabel: '情报信号', colIndex: 0 },
  asset_domain: { color: '#8B5CF6', shortLabel: '素材片库', colIndex: 1 },
  campaign_research_domain: { color: '#F59E0B', shortLabel: '调研与战役', colIndex: 2 },
  editorial_visual_domain: { color: '#10B981', shortLabel: '图文排版', colIndex: 3 },
  nle_av_domain: { color: '#F43F5E', shortLabel: '音视频剪辑', colIndex: 4 },
  distribution_ecosystem_domain: { color: '#6366F1', shortLabel: '分发与引擎', colIndex: 5 },
};

type OntologyFlowNodeData = {
  entityKey: string;
  title: string;
  domainLabel: string;
  domainColor: string;
  tableName: string;
  instanceCount: number;
  toolCount: number;
  selected: boolean;
  dimmed: boolean;
  [key: string]: unknown;
};

type OntologyFlowNode = Node<OntologyFlowNodeData, 'ontologyEntity'>;

function OntologyEntityFlowNode({ data }: NodeProps<OntologyFlowNode>) {
  return (
    <div
      style={{
        width: 224,
        background: '#FFFFFF',
        borderRadius: 12,
        padding: '10px 12px',
        opacity: data.dimmed ? 0.36 : 1,
        boxShadow: data.selected
          ? '0 8px 22px -4px rgba(15, 23, 42, 0.13), 0 0 0 1.5px #09090B'
          : '0 4px 14px -2px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(15, 23, 42, 0.08)',
        transition: 'box-shadow 140ms ease, opacity 140ms ease',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{
          width: 7,
          height: 7,
          background: data.selected ? '#09090B' : '#94A3B8',
          border: '2px solid #FFFFFF',
        }}
      />

      {/* Top Row: Domain Color Micro-Dot + Domain Label + Live Green Instance Count Pill */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 10.5,
            fontWeight: 500,
            color: '#64748B',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <span
            style={{
              width: 6.5,
              height: 6.5,
              borderRadius: '50%',
              background: data.domainColor,
              flexShrink: 0,
            }}
          />
          {data.domainLabel}
        </span>
        <span
          className="studio-mono"
          style={{
            fontSize: 10,
            fontWeight: 600,
            padding: '1.5px 6px',
            borderRadius: 999,
            background: data.instanceCount > 0 ? '#ECFDF5' : '#F4F4F5',
            color: data.instanceCount > 0 ? '#047857' : '#71717A',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {data.instanceCount} 实例
        </span>
      </div>

      {/* EntityKey Mono Title + Chinese Display Name */}
      <div
        className="studio-mono"
        style={{
          fontSize: 12.5,
          fontWeight: 650,
          color: '#09090B',
          marginTop: 7,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {data.entityKey}
      </div>
      <div
        style={{
          fontSize: 11.5,
          color: '#52525B',
          marginTop: 2,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {data.title}
      </div>

      {/* Bottom Row: SQLite Table Name + Tool Count */}
      <div
        className="studio-mono"
        style={{
          marginTop: 8,
          paddingTop: 6,
          borderTop: '1px solid #F1F5F9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          fontSize: 10,
          color: '#64748B',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <Database size={9.5} />
          {data.tableName}
        </span>
        <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>{data.toolCount} tools</span>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{
          width: 7,
          height: 7,
          background: data.selected ? '#09090B' : '#64748B',
          border: '2px solid #FFFFFF',
        }}
      />
    </div>
  );
}

const ONTOLOGY_NODE_TYPES: NodeTypes = {
  ontologyEntity: OntologyEntityFlowNode,
};

export function DomainOntologyTab() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const addCopilotEntityRef = useStudioStore((s) => s.addCopilotEntityRef);
  const queueCopilotPrompt = useStudioStore((s) => s.queueCopilotPrompt);
  const bumpSyncVersion = useStudioStore((s) => s.bumpSyncVersion);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [overviewRaw, setOverviewRaw] = useState<Record<string, any> | null>(null);
  const [selectedDomain, setSelectedDomain] = useState<string>('all');
  const [selectedEntityKey, setSelectedEntityKey] = useState<string>('TrinityCampaign');

  const [instanceQuery, setInstanceQuery] = useState<string>('');
  const [instances, setInstances] = useState<OntologyEntityInstance[]>([]);
  const [instancesBusy, setInstancesBusy] = useState<boolean>(false);

  // Direct Bound Tool Execution Dialog State
  const [actOpen, setActOpen] = useState<boolean>(false);
  const [actTarget, setActTarget] = useState<OntologyEntityInstance | null>(null);
  const [actToolName, setActToolName] = useState<string>('');
  const [actArgsJson, setActArgsJson] = useState<string>('{}');
  const [actBusy, setActBusy] = useState<boolean>(false);
  const [actResult, setActResult] = useState<Record<string, any> | null>(null);

  // Instance Lineage Inspection Dialog State
  const [lineageOpen, setLineageOpen] = useState<boolean>(false);
  const [lineageTarget, setLineageTarget] = useState<OntologyEntityInstance | null>(null);
  const [lineagePayload, setLineagePayload] = useState<Record<string, any> | null>(null);
  const [lineageBusy, setLineageBusy] = useState<boolean>(false);

  const loadOverview = useCallback(async () => {
    const res = await api.ontology.overview().catch(() => null);
    if (res && typeof res === 'object') {
      setOverviewRaw(res);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, syncVersion]);

  const normalized = useMemo(() => normalizeOntologyOverview(overviewRaw), [overviewRaw]);
  const { domains, entities, relations, totalInstances, totalBoundTools } = normalized;

  const domainLabelByKey = useMemo(() => {
    const map: Record<string, string> = {};
    domains.forEach((d: OntologyDomainSpec) => {
      map[d.domain_key] = d.name;
    });
    return map;
  }, [domains]);

  const selectedEntity = useMemo<OntologyEntitySpec>(
    () =>
      entities.find((e) => e.entity_key === selectedEntityKey) ||
      entities.find((e) => e.entity_key === 'TrinityCampaign') ||
      entities[0],
    [entities, selectedEntityKey],
  );

  const loadInstances = useCallback(async () => {
    if (!selectedEntity?.entity_key) return;
    setInstancesBusy(true);
    try {
      const list = await loadEntityInstancesWithFallback(
        selectedEntity.entity_key,
        instanceQuery,
        30,
      );
      setInstances(list);
    } finally {
      setInstancesBusy(false);
    }
  }, [instanceQuery, selectedEntity?.entity_key]);

  useEffect(() => {
    void loadInstances();
  }, [loadInstances, syncVersion]);

  // Build 6-Domain x 16-Entity ER React Flow Graph
  const flowNodes = useMemo<OntologyFlowNode[]>(() => {
    const rowCounters: Record<number, number> = {};
    return entities.map((ent) => {
      const meta = DOMAIN_VISUAL_META[ent.domain_key] || {
        color: '#6366F1',
        shortLabel: domainLabelByKey[ent.domain_key] || ent.domain_key,
        colIndex: 2,
      };
      const col = meta.colIndex;
      const rowIdx = rowCounters[col] || 0;
      rowCounters[col] = rowIdx + 1;

      const cleanTitle = ent.display_name.replace(/\s*\([^)]*\)/, '');
      const instCount =
        ent.entity_key === selectedEntity?.entity_key && instances.length > 0
          ? Math.max(Number(ent.instance_count || 0), instances.length)
          : Number(ent.instance_count || 0);

      return {
        id: ent.entity_key,
        type: 'ontologyEntity',
        position: {
          x: 24 + col * 268,
          y: 52 + rowIdx * 116,
        },
        data: {
          entityKey: ent.entity_key,
          title: cleanTitle,
          domainLabel: meta.shortLabel,
          domainColor: meta.color,
          tableName: ent.table_name,
          instanceCount: instCount,
          toolCount: ent.bound_tools.length,
          selected: ent.entity_key === selectedEntity?.entity_key,
          dimmed: selectedDomain !== 'all' && ent.domain_key !== selectedDomain,
        },
      };
    });
  }, [domainLabelByKey, entities, instances.length, selectedDomain, selectedEntity?.entity_key]);

  const flowEdges = useMemo<Edge[]>(() => {
    const entitySet = new Set(entities.map((e) => e.entity_key));
    return relations
      .filter(
        (r: OntologyRelationSpec) =>
          entitySet.has(r.source_entity) && entitySet.has(r.target_entity),
      )
      .map((rel: OntologyRelationSpec, idx: number) => {
        const isHighlighted =
          rel.source_entity === selectedEntity?.entity_key ||
          rel.target_entity === selectedEntity?.entity_key;
        const stroke = isHighlighted ? '#09090B' : '#CBD5E1';
        return {
          id: `er-${rel.source_entity}-${rel.target_entity}-${idx}`,
          source: rel.source_entity,
          target: rel.target_entity,
          type: 'default',
          animated: isHighlighted,
          label: isHighlighted
            ? `${rel.relation_type} · ${rel.label || rel.via_field || ''}`
            : undefined,
          labelStyle: { fontSize: 10, fill: '#09090B', fontWeight: 550 },
          labelBgStyle: { fill: 'rgba(255,255,255,0.92)', fillOpacity: 0.92 },
          labelBgPadding: [5, 3] as [number, number],
          labelBgBorderRadius: 4,
          style: {
            stroke,
            strokeWidth: isHighlighted ? 1.65 : 1.15,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: stroke,
            width: 13,
            height: 13,
          },
        };
      });
  }, [entities, relations, selectedEntity?.entity_key]);

  const handleSendInstanceToCopilot = (inst: OntologyEntityInstance, autoRun = false) => {
    syncActiveEntityRefToStore(inst.ref);
    if (autoRun) {
      const defaultTool = inst.bound_tools?.[0] || selectedEntity.bound_tools[0] || '';
      queueCopilotPrompt(
        `围绕实体实例 ${inst.ref}（${inst.title}）执行下一步创作精修${defaultTool ? `（优先调用 ${defaultTool}）` : ''}`,
        true,
        'react',
        [inst.ref],
      );
    } else {
      addCopilotEntityRef(inst.ref, true);
      toast.success(`已将 ${inst.ref} 送入右侧全局 AI 助手`);
    }
  };

  const handleOpenActDialog = (inst: OntologyEntityInstance, preferredTool?: string) => {
    const tools =
      inst.bound_tools && inst.bound_tools.length > 0
        ? inst.bound_tools
        : selectedEntity.bound_tools;
    const firstTool = preferredTool || tools[0] || '';
    setActTarget(inst);
    setActToolName(firstTool);
    setActArgsJson('{}');
    setActResult(null);
    setActOpen(true);
  };

  const handleExecuteInstanceAction = async () => {
    if (!actTarget || !actToolName) return;
    let parsedArgs: Record<string, unknown> = {};
    if (actArgsJson.trim()) {
      try {
        const obj = JSON.parse(actArgsJson);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsedArgs = obj as Record<string, unknown>;
        } else {
          toast.error('附加参数必须是 JSON 对象');
          return;
        }
      } catch (err) {
        toast.error(`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }

    setActBusy(true);
    try {
      let res: Record<string, any>;
      try {
        res = await api.ontology.actOnInstance(actTarget.entity_key, actTarget.instance_id, {
          tool_name: actToolName,
          arguments: parsedArgs,
        });
      } catch {
        const alias = selectedEntity.id_param_aliases?.[0] || selectedEntity.primary_key || 'id';
        const mergedArgs: Record<string, unknown> = {
          [alias]: actTarget.instance_id,
          ...parsedArgs,
        };
        res = await api.agent.invokeTool(actToolName, {
          arguments: mergedArgs,
          mode: 'traditional',
        });
      }
      setActResult(res);
      syncActiveEntityRefToStore(actTarget.ref);
      bumpSyncVersion();
      void refreshOverview();
      void loadInstances();
      toast.success(`已在实例 ${actTarget.ref} 上执行 ${actToolName}`);
    } catch (err) {
      toast.error(`执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActBusy(false);
    }
  };

  const handleInspectLineage = async (inst: OntologyEntityInstance) => {
    setLineageTarget(inst);
    setLineagePayload(null);
    setLineageOpen(true);
    setLineageBusy(true);
    try {
      const res = await api.ontology.getInstance(inst.entity_key, inst.instance_id);
      setLineagePayload(res);
    } catch {
      const relEdges = relations.filter(
        (r) => r.source_entity === inst.entity_key || r.target_entity === inst.entity_key,
      );
      setLineagePayload({
        ref: inst.ref,
        instance: inst,
        lineage: {
          nodes: [
            { id: inst.ref, entity_key: inst.entity_key, title: inst.title, role: 'center' },
            ...relEdges.map((r) => {
              const peer =
                r.source_entity === inst.entity_key ? r.target_entity : r.source_entity;
              return {
                id: `@${peer}:linked`,
                entity_key: peer,
                title: `${peer} (${r.label || r.relation_type})`,
                role: r.source_entity === inst.entity_key ? 'downstream' : 'upstream',
              };
            }),
          ],
          edges: relEdges,
        },
      });
    } finally {
      setLineageBusy(false);
    }
  };

  const targetStudioKey = resolveStudioKey(selectedEntity?.studio_view);
  const selectedDomainColor =
    DOMAIN_VISUAL_META[selectedEntity?.domain_key || '']?.color || '#6366F1';
  const liveInstancesDisplay =
    totalInstances > 0 ? `${totalInstances}` : overviewRaw ? `${instances.length}` : '771+';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      <style>{`
        .ontology-domain-track::-webkit-scrollbar { display: none; }
        .ontology-bottom-split {
          display: grid;
          grid-template-columns: 380px minmax(0, 1fr);
          gap: 16px;
          align-items: start;
          min-width: 0;
        }
        @media (max-width: 1120px) {
          .ontology-bottom-split {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>

      {/* Top Sleek Single-Row Filter Bar: 6 Business Domain Pills + Live Metric Summary */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          minWidth: 0,
        }}
      >
        {/* 6 Business Domain Filter Pills */}
        <div
          className="ontology-domain-track"
          role="tablist"
          aria-label="业务域筛选"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            padding: 3,
            borderRadius: 10,
            background: '#F4F4F5',
            overflowX: 'auto',
            maxWidth: '100%',
            scrollbarWidth: 'none',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedDomain === 'all'}
            onClick={() => setSelectedDomain('all')}
            style={{
              appearance: 'none',
              border: 'none',
              borderRadius: 7,
              padding: '5px 11px',
              fontSize: 12,
              fontWeight: selectedDomain === 'all' ? 600 : 500,
              background: selectedDomain === 'all' ? '#FFFFFF' : 'transparent',
              color: selectedDomain === 'all' ? '#09090B' : '#52525B',
              boxShadow:
                selectedDomain === 'all'
                  ? '0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04)'
                  : 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            全部 6 域
          </button>

          {domains.map((d) => {
            const meta = DOMAIN_VISUAL_META[d.domain_key];
            const active = selectedDomain === d.domain_key;
            return (
              <button
                key={d.domain_key}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={d.name}
                title={`${d.name}：${d.description}`}
                onClick={() => {
                  setSelectedDomain(d.domain_key);
                  const first = entities.find((e) => e.domain_key === d.domain_key);
                  if (first) setSelectedEntityKey(first.entity_key);
                }}
                style={{
                  appearance: 'none',
                  border: 'none',
                  borderRadius: 7,
                  padding: '5px 10px',
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  background: active ? '#FFFFFF' : 'transparent',
                  color: active ? '#09090B' : '#52525B',
                  boxShadow: active
                    ? '0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04)'
                    : 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  whiteSpace: 'nowrap',
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: meta?.color || '#6366F1',
                    flexShrink: 0,
                  }}
                />
                <span>{meta?.shortLabel || d.name}</span>
              </button>
            );
          })}
        </div>

        {/* Live Metric Summary + Sync Button */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            flexShrink: 0,
            whiteSpace: 'nowrap',
          }}
        >
          <span
            className="studio-mono"
            style={{
              fontSize: 11.5,
              fontWeight: 550,
              color: '#3F3F46',
              background: '#F8FAFC',
              border: '1px solid rgba(15, 23, 42, 0.07)',
              borderRadius: 8,
              padding: '4px 10px',
              whiteSpace: 'nowrap',
            }}
          >
            {entities.length || 16} 实体 · {liveInstancesDisplay} 实时实例 ·{' '}
            {totalBoundTools || 63} 绑定工具
          </span>
          <button
            type="button"
            title="同步本体模型与 SQLite 实例"
            onClick={() => {
              void loadOverview();
              void loadInstances();
            }}
            style={{
              appearance: 'none',
              border: '1px solid rgba(15, 23, 42, 0.08)',
              background: '#FFFFFF',
              borderRadius: 8,
              height: 28,
              padding: '0 9px',
              fontSize: 12,
              color: '#52525B',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              whiteSpace: 'nowrap',
            }}
          >
            <RefreshCw size={11.5} />
            <span>同步</span>
          </button>
        </div>
      </div>

      {/* Expansive @xyflow/react 16-Entity ER Graph (height: 460px, #F8FAFC dot-grid canvas) */}
      <div
        className="agent-flow-surface"
        style={{
          position: 'relative',
          height: 460,
          borderRadius: 14,
          border: '1px solid rgba(15, 23, 42, 0.07)',
          background: '#F8FAFC',
          overflow: 'hidden',
        }}
      >
        {/* Floating Frosted-Glass Top-Left HUD Bar */}
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            zIndex: 10,
            background: 'rgba(255, 255, 255, 0.9)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderRadius: 10,
            padding: '5px 11px',
            boxShadow: '0 2px 10px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(15, 23, 42, 0.06)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: selectedDomainColor,
              flexShrink: 0,
            }}
          />
          <span style={{ fontSize: 12, fontWeight: 600, color: '#09090B', whiteSpace: 'nowrap' }}>
            Ontology ER 图谱
          </span>
          <span style={{ color: '#CBD5E1' }}>·</span>
          <span
            className="studio-mono"
            style={{ fontSize: 11.5, color: '#52525B', whiteSpace: 'nowrap' }}
          >
            焦点 @{selectedEntity?.entity_key || 'TrinityCampaign'}:ID
          </span>
        </div>

        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={ONTOLOGY_NODE_TYPES}
          onNodeClick={(_, node) => setSelectedEntityKey(node.id)}
          fitView
          fitViewOptions={{ padding: 0.14 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={18} size={1.2} color="#CBD5E1" />
          <Controls
            showInteractive={false}
            position="bottom-left"
            style={{
              margin: 12,
              borderRadius: 10,
              overflow: 'hidden',
              border: '1px solid rgba(15, 23, 42, 0.08)',
              boxShadow: '0 2px 10px rgba(15, 23, 42, 0.06)',
            }}
          />
        </ReactFlow>
      </div>

      {/* Bottom 2-Column Split: Entity Schema & Bound Tools (Left) + Live SQLite Instances (Right) */}
      {selectedEntity && (
        <div className="ontology-bottom-split">
          {/* Left Card: Entity Schema, State Machine & Bound Tools */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              padding: 16,
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
              display: 'flex',
              flexDirection: 'column',
              gap: 13,
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 6.5,
                      height: 6.5,
                      borderRadius: '50%',
                      background: selectedDomainColor,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      color: '#64748B',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {domainLabelByKey[selectedEntity.domain_key] || selectedEntity.domain_key}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 650,
                    color: '#09090B',
                    marginTop: 4,
                    lineHeight: 1.3,
                    wordBreak: 'keep-all',
                  }}
                >
                  {selectedEntity.display_name}
                </div>
                <div
                  className="studio-mono"
                  style={{
                    fontSize: 11,
                    color: '#71717A',
                    marginTop: 3,
                    whiteSpace: 'nowrap',
                  }}
                >
                  SQLite: {selectedEntity.table_name} · PK: {selectedEntity.primary_key}
                </div>
              </div>

              {targetStudioKey && (
                <button
                  type="button"
                  onClick={() => navigateTo(targetStudioKey)}
                  style={{
                    appearance: 'none',
                    border: '1px solid rgba(15, 23, 42, 0.08)',
                    background: '#F8FAFC',
                    borderRadius: 8,
                    height: 27,
                    padding: '0 9px',
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: '#09090B',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <span>{STUDIO_LABELS[targetStudioKey]}</span>
                  <ArrowUpRight size={11.5} />
                </button>
              )}
            </div>

            <div
              style={{
                fontSize: 12.5,
                color: '#52525B',
                lineHeight: 1.55,
                wordBreak: 'keep-all',
              }}
            >
              {selectedEntity.description}
            </div>

            {/* State Machine */}
            {selectedEntity.state_machine?.states &&
              selectedEntity.state_machine.states.length > 0 && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: '#F8FAFC',
                    border: '1px solid rgba(15, 23, 42, 0.05)',
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 600, color: '#64748B', marginBottom: 6 }}>
                    生命周期状态机
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                    {selectedEntity.state_machine.states.map((st, idx, arr) => {
                      const isTerm =
                        selectedEntity.state_machine?.terminal_states?.includes(st);
                      return (
                        <span
                          key={st}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 10.5,
                              fontWeight: 550,
                              padding: '1.5px 6px',
                              borderRadius: 5,
                              background: isTerm ? '#ECFDF5' : '#FFFFFF',
                              color: isTerm ? '#047857' : '#3F3F46',
                              border: isTerm
                                ? '1px solid rgba(16, 185, 129, 0.2)'
                                : '1px solid rgba(15, 23, 42, 0.08)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {st}
                          </span>
                          {idx < arr.length - 1 && <ArrowRight size={10.5} color="#94A3B8" />}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* Schema Fields */}
            <div>
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: '#52525B',
                  marginBottom: 6,
                }}
              >
                属性字段 Schema ({selectedEntity.fields.length})
              </div>
              <div
                style={{
                  borderRadius: 9,
                  border: '1px solid rgba(15, 23, 42, 0.06)',
                  overflow: 'hidden',
                }}
              >
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: 11.5,
                    textAlign: 'left',
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        background: '#F8FAFC',
                        borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
                      }}
                    >
                      <th
                        style={{
                          padding: '6px 9px',
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        字段名
                      </th>
                      <th
                        style={{
                          padding: '6px 9px',
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        类型
                      </th>
                      <th
                        style={{
                          padding: '6px 9px',
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        业务语义
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedEntity.fields.map((f, fIdx) => (
                      <tr
                        key={f.name}
                        style={{
                          borderBottom:
                            fIdx < selectedEntity.fields.length - 1
                              ? '1px solid rgba(15, 23, 42, 0.045)'
                              : 'none',
                        }}
                      >
                        <td
                          className="studio-mono"
                          style={{
                            padding: '6px 9px',
                            color: '#09090B',
                            fontWeight: 550,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {f.name}
                        </td>
                        <td
                          className="studio-mono"
                          style={{
                            padding: '6px 9px',
                            color: '#64748B',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {f.field_type}
                        </td>
                        <td
                          style={{
                            padding: '6px 9px',
                            color: '#3F3F46',
                            wordBreak: 'keep-all',
                          }}
                        >
                          {f.label}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bound Atomic Tools */}
            <div>
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: '#52525B',
                  marginBottom: 6,
                }}
              >
                绑定原子工具 ({selectedEntity.bound_tools.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {selectedEntity.bound_tools.map((tName) => (
                  <button
                    key={tName}
                    type="button"
                    onClick={() => {
                      if (instances.length > 0) {
                        handleOpenActDialog(instances[0], tName);
                      } else {
                        queueCopilotPrompt(
                          `请围绕 @${selectedEntity.entity_key}:latest 调用工具 ${tName}`,
                          true,
                        );
                      }
                    }}
                    title="点击针对实例执行此工具"
                    className="studio-mono"
                    style={{
                      appearance: 'none',
                      border: '1px solid rgba(15, 23, 42, 0.07)',
                      background: '#F8FAFC',
                      borderRadius: 6,
                      padding: '2.5px 7px',
                      fontSize: 11,
                      color: '#09090B',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Wrench size={10} color="#64748B" />
                    {tName}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Card: Live SQLite Entity Instances (Borderless Clean List/Table) */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              padding: 16,
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              minWidth: 0,
            }}
          >
            {/* Instances Toolbar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    fontSize: 14.5,
                    fontWeight: 650,
                    color: '#09090B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  实时 SQLite 实例 ({instances.length})
                </span>
                <span
                  className="studio-mono"
                  style={{
                    fontSize: 11,
                    padding: '2px 7px',
                    borderRadius: 6,
                    background: '#F4F4F5',
                    color: '#3F3F46',
                    whiteSpace: 'nowrap',
                  }}
                >
                  @{selectedEntity.entity_key}:ID
                </span>
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <div
                  style={{
                    position: 'relative',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <Search
                    size={12.5}
                    color="#71717A"
                    style={{ position: 'absolute', left: 9, pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    placeholder={`检索 ${selectedEntity.entity_key} 实例...`}
                    value={instanceQuery}
                    onChange={(e) => setInstanceQuery(e.target.value)}
                    style={{
                      height: 29,
                      width: 196,
                      padding: '0 10px 0 28px',
                      borderRadius: 8,
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      background: '#F8FAFC',
                      fontSize: 12,
                      color: '#09090B',
                      outline: 'none',
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    addCopilotEntityRef(`@${selectedEntity.entity_key}:latest`, true);
                    toast.success(`已将 @${selectedEntity.entity_key}:latest 送入右侧 AI 助手`);
                  }}
                  style={{
                    appearance: 'none',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    background: '#FFFFFF',
                    borderRadius: 8,
                    height: 29,
                    padding: '0 10px',
                    fontSize: 12,
                    fontWeight: 500,
                    color: '#09090B',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <AtSign size={11.5} color="#52525B" />
                  引用 :latest
                </button>
              </div>
            </div>

            {/* Borderless Responsive Instance Table (Zero Cramped Vertical Text) */}
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: 12.5,
                  textAlign: 'left',
                }}
              >
                <thead>
                  <tr
                    style={{
                      background: '#F8FAFC',
                      borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
                    }}
                  >
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: '#64748B',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      实例引用 (@Ref)
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: '#64748B',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      实例标题与摘要
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: '#64748B',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      状态
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: '#64748B',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      更新时间
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: '#64748B',
                        whiteSpace: 'nowrap',
                        textAlign: 'right',
                      }}
                    >
                      实例级操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {instancesBusy ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '20px 10px', color: '#71717A' }}>
                        正在从 SQLite 读取 {selectedEntity.table_name} 实时实例...
                      </td>
                    </tr>
                  ) : instances.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '20px 10px' }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontSize: 12.5, color: '#71717A' }}>
                            当前表暂无匹配实例，可一键让 AI 助手立即创建 {selectedEntity.entity_key}{' '}
                            实例。
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              queueCopilotPrompt(
                                `请调用 ${selectedEntity.bound_tools[0] || '对应工具'} 创建或更新一条 ${selectedEntity.display_name} 实例`,
                                true,
                              )
                            }
                            style={{
                              appearance: 'none',
                              border: 'none',
                              background: '#09090B',
                              color: '#FFFFFF',
                              borderRadius: 8,
                              height: 29,
                              padding: '0 11px',
                              fontSize: 12,
                              fontWeight: 550,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <Sparkles size={11.5} />
                            让 AI 助手生成实例
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    instances.map((inst, idx) => (
                      <tr
                        key={inst.ref}
                        style={{
                          borderBottom:
                            idx < instances.length - 1
                              ? '1px solid rgba(15, 23, 42, 0.045)'
                              : 'none',
                        }}
                      >
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                          <span
                            className="studio-mono"
                            style={{
                              display: 'inline-block',
                              fontSize: 11.5,
                              fontWeight: 550,
                              padding: '2px 7px',
                              borderRadius: 6,
                              background: '#F8FAFC',
                              border: '1px solid rgba(15, 23, 42, 0.08)',
                              color: '#09090B',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {inst.ref}
                          </span>
                        </td>

                        <td style={{ padding: '9px 10px', minWidth: 180, maxWidth: 290 }}>
                          <div
                            style={{
                              fontSize: 12.5,
                              fontWeight: 550,
                              color: '#09090B',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={inst.title}
                          >
                            {inst.title}
                          </div>
                          {inst.subtitle ? (
                            <div
                              style={{
                                fontSize: 11,
                                color: '#71717A',
                                marginTop: 1,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {inst.subtitle}
                            </div>
                          ) : null}
                        </td>

                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 11,
                              fontWeight: 500,
                              padding: '2px 7px',
                              borderRadius: 999,
                              background: '#F4F4F5',
                              color: '#3F3F46',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {inst.status || 'ready'}
                          </span>
                        </td>

                        <td
                          className="studio-mono"
                          style={{
                            padding: '9px 10px',
                            fontSize: 11,
                            color: '#71717A',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {fmtDate(inst.updated_at || inst.created_at)}
                        </td>

                        <td
                          style={{
                            padding: '9px 10px',
                            whiteSpace: 'nowrap',
                            textAlign: 'right',
                          }}
                        >
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => handleSendInstanceToCopilot(inst, false)}
                              title={`将 ${inst.ref} 送入右侧全局 AI 助手`}
                              style={{
                                appearance: 'none',
                                border: 'none',
                                background: '#09090B',
                                color: '#FFFFFF',
                                borderRadius: 7,
                                height: 26,
                                padding: '0 9px',
                                fontSize: 11.5,
                                fontWeight: 550,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <AtSign size={11} />
                              送入助手
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenActDialog(inst)}
                              title="直接对该实例执行绑定原子工具"
                              style={{
                                appearance: 'none',
                                border: '1px solid rgba(15, 23, 42, 0.08)',
                                background: '#F4F4F5',
                                color: '#18181B',
                                borderRadius: 7,
                                height: 26,
                                padding: '0 9px',
                                fontSize: 11.5,
                                fontWeight: 500,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <Wrench size={10.5} />
                              执行动作
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleInspectLineage(inst)}
                              title="查看该实例上下游血缘图谱"
                              style={{
                                appearance: 'none',
                                border: '1px solid rgba(15, 23, 42, 0.07)',
                                background: '#FFFFFF',
                                color: '#52525B',
                                borderRadius: 7,
                                width: 26,
                                height: 26,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <GitBranch size={11.5} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Dialog 1: Direct Bound-Tool Execution on Entity Instance */}
      <Dialog.Root open={actOpen} onOpenChange={setActOpen}>
        <Dialog.Content maxWidth="620px">
          <Dialog.Title>实例级绑定工具直调：{actTarget?.ref}</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            系统自动注入实例主键（
            {selectedEntity?.id_param_aliases?.[0] || selectedEntity?.primary_key}={' '}
            {String(actTarget?.instance_id ?? '')}）及标题属性，执行后实时同步工作台。
          </Dialog.Description>

          {actTarget && (
            <Flex direction="column" gap="3" mt="3">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  选择绑定原子工具
                </Text>
                <Select.Root value={actToolName} onValueChange={setActToolName}>
                  <Select.Trigger />
                  <Select.Content>
                    {(actTarget.bound_tools?.length
                      ? actTarget.bound_tools
                      : selectedEntity.bound_tools
                    ).map((t) => (
                      <Select.Item key={t} value={t}>
                        {t}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  可选覆盖参数 JSON（留空 `{}` 即自动按实例主键执行）
                </Text>
                <TextArea
                  rows={4}
                  className="studio-mono"
                  value={actArgsJson}
                  onChange={(e) => setActArgsJson(e.target.value)}
                />
              </Flex>

              {actResult && (
                <TextArea
                  rows={8}
                  readOnly
                  className="studio-mono"
                  value={stripEmojis(JSON.stringify(actResult, null, 2))}
                />
              )}

              <Flex justify="end" gap="2">
                <Dialog.Close>
                  <Button variant="soft" color="gray" type="button">
                    关闭
                  </Button>
                </Dialog.Close>
                <Button
                  type="button"
                  disabled={actBusy || !actToolName}
                  onClick={() => void handleExecuteInstanceAction()}
                  style={{
                    backgroundColor: '#09090B',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                  }}
                >
                  <Play size={13} />
                  {actBusy ? '执行中...' : '对该实例执行动作'}
                </Button>
              </Flex>
            </Flex>
          )}
        </Dialog.Content>
      </Dialog.Root>

      {/* Dialog 2: Upstream & Downstream Instance Lineage Inspector */}
      <Dialog.Root open={lineageOpen} onOpenChange={setLineageOpen}>
        <Dialog.Content maxWidth="640px">
          <Dialog.Title>实例上下游血缘图谱：{lineageTarget?.ref}</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            追踪该实例从热点信号、调研档案到图文、五轨时间轴与发布任务的完整数据血缘链路。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            {lineageBusy ? (
              <Text size="2" color="gray">
                正在解析上下游关联实例血缘...
              </Text>
            ) : (
              <>
                <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 260 }}>
                  <Flex direction="column" gap="2">
                    {(Array.isArray(lineagePayload?.lineage?.nodes)
                      ? lineagePayload?.lineage?.nodes
                      : []
                    ).map((nd: Record<string, any>, idx: number) => {
                      const refStr = String(
                        nd.ref ||
                          (String(nd.id || '').startsWith('@')
                            ? nd.id
                            : `@${nd.entity_key}:${nd.instance_id ?? nd.id}`),
                      );
                      const nav = resolveEntityRefNavigation(refStr);
                      return (
                        <div
                          key={`${refStr}-${idx}`}
                          style={{
                            padding: '9px 11px',
                            borderRadius: 8,
                            border: '1px solid rgba(15, 23, 42, 0.08)',
                            background: '#F8FAFC',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <Flex align="center" gap="2">
                              <Code size="1" color="gray">
                                {refStr}
                              </Code>
                              {nd.role ? (
                                <Badge size="1" variant="surface" color="gray">
                                  {String(nd.role)}
                                </Badge>
                              ) : null}
                            </Flex>
                            <Text size="2" as="div" mt="1" style={{ color: '#09090B' }}>
                              {stripEmojis(nd.title || nd.label || refStr)}
                            </Text>
                          </div>

                          <Flex gap="1">
                            <Button
                              size="1"
                              variant="surface"
                              color="gray"
                              type="button"
                              onClick={() => {
                                addCopilotEntityRef(refStr, true);
                                setLineageOpen(false);
                              }}
                            >
                              引用
                            </Button>
                            {nav && nav.instanceId !== 'linked' && (
                              <Button
                                size="1"
                                variant="outline"
                                color="gray"
                                type="button"
                                onClick={() => {
                                  syncActiveEntityRefToStore(refStr);
                                  navigateTo(nav.studio);
                                  setLineageOpen(false);
                                }}
                              >
                                <ArrowUpRight size={11} />
                              </Button>
                            )}
                          </Flex>
                        </div>
                      );
                    })}
                  </Flex>
                </ScrollArea>

                <TextArea
                  rows={6}
                  readOnly
                  className="studio-mono"
                  value={stripEmojis(
                    JSON.stringify(lineagePayload?.lineage || lineagePayload || {}, null, 2),
                  )}
                />
              </>
            )}

            <Flex justify="end">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  关闭
                </Button>
              </Dialog.Close>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
