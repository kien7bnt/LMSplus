import React, { useEffect, useMemo, useState } from 'react';
import {
  LiEffectiveConfigResult,
  LiKnowledgeComponentItem,
  masterApi,
} from '../api';
import { Btn, Field, Loading, Tone, UiSelect, errMsg, useAsync, useToast } from '../ui';

export interface KnowledgeMappingValue {
  primary_kc_id: string;
  related_kc_ids: string[];
  dimensions: Record<string, string | string[]>;
}

export const EMPTY_KNOWLEDGE_MAPPING: KnowledgeMappingValue = {
  primary_kc_id: '',
  related_kc_ids: [],
  dimensions: {},
};

export const KnowledgeMappingFields: React.FC<{
  courseId: string;
  lessonId?: string | null;
  effectiveConfig?: LiEffectiveConfigResult | null;
  value: KnowledgeMappingValue;
  onChange: (next: KnowledgeMappingValue) => void;
  compact?: boolean;
  title?: string;
}> = ({
  courseId,
  lessonId,
  effectiveConfig,
  value,
  onChange,
  compact = false,
  title = 'Ánh xạ kiến thức & Chiều phân loại',
}) => {
  const cfgReq = useAsync(
    () => (effectiveConfig === undefined && courseId ? masterApi.getEffectiveLiConfig({ course_id: courseId }) : Promise.resolve(null)),
    [courseId, effectiveConfig]
  );
  const lessonMapReq = useAsync(
    () => (lessonId ? masterApi.getLessonKnowledgeMapping(lessonId) : Promise.resolve(null)),
    [lessonId]
  );

  const cfg = effectiveConfig !== undefined ? effectiveConfig : cfgReq.data;
  const lessonKcSet = useMemo(() => {
    const s = new Set<string>();
    for (const m of lessonMapReq.data?.mappings || []) {
      if (m.primary_kc_id) s.add(m.primary_kc_id);
      for (const rk of m.related_kc_ids || []) s.add(rk);
    }
    return s;
  }, [lessonMapReq.data]);

  const assessableKcs = useMemo(() => {
    const list = (cfg?.taxonomy?.components || []).filter((kc) => kc.is_assessable && kc.status !== 'INACTIVE');
    const scopeIds = cfg?.kc_scope_ids || [];
    if (scopeIds.length === 0) return list;
    const scopeSet = new Set(scopeIds);
    return list.filter((kc) => scopeSet.has(kc.stable_key) || scopeSet.has(kc.id));
  }, [cfg]);

  const { lessonKcs, otherKcs } = useMemo(() => {
    const pri: LiKnowledgeComponentItem[] = [];
    const rest: LiKnowledgeComponentItem[] = [];
    for (const kc of assessableKcs) {
      if (lessonKcSet.has(kc.id)) pri.push(kc);
      else rest.push(kc);
    }
    return { lessonKcs: pri, otherKcs: rest };
  }, [assessableKcs, lessonKcSet]);

  if (!cfg?.enabled || !cfg?.profile_version || !cfg?.taxonomy) {
    return null;
  }

  const dimsSchema = cfg.profile_version.dimensions_schema || [];
  const relatedChoices = assessableKcs.filter((kc) => kc.id !== value.primary_kc_id);

  return (
    <div
      style={{
        padding: compact ? 10 : 12,
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: compact ? 12 : 13, color: 'var(--text-primary)' }}>{title}</strong>
        <Tone tone="info">
          {cfg.profile?.name || 'Hồ sơ đánh giá'} · {cfg.profile_version.version_label}
        </Tone>
      </div>

      <div className="t-form-grid">
        <Field label="Kiến thức / kỹ năng chính">
          <UiSelect
            className="t-input t-input--sm"
            value={value.primary_kc_id}
            onChange={(e) => {
              const nextPrimary = e.target.value;
              onChange({
                ...value,
                primary_kc_id: nextPrimary,
                related_kc_ids: value.related_kc_ids.filter((id) => id !== nextPrimary),
              });
            }}
          >
            <option value="">-- Chưa phân loại kiến thức --</option>
            {lessonKcs.length > 0 && (
              <optgroup label="Gợi ý theo bài học đang chọn">
                {lessonKcs.map((kc) => (
                  <option key={kc.id} value={kc.id}>
                    {kc.display_name || kc.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={lessonKcs.length > 0 ? 'Các kiến thức khác trong danh mục' : 'Danh mục kiến thức'}>
              {otherKcs.map((kc) => (
                <option key={kc.id} value={kc.id}>
                  {kc.display_name || kc.name}
                </option>
              ))}
            </optgroup>
          </UiSelect>
        </Field>

        {dimsSchema.map((dim) => {
          const curVal = value.dimensions?.[dim.key];
          const dimOpts = (dim.values || dim.options || []).map((opt) => ({
            val: String(opt.code ?? opt.value ?? ''),
            label: opt.label,
          }));
          if (dim.multiple) {
            const arr = Array.isArray(curVal) ? curVal.map(String) : curVal ? [String(curVal)] : [];
            return (
              <Field key={dim.key} label={dim.label} required={Boolean(dim.required ?? dim.required_on_mapping)}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
                  {dimOpts.map((opt) => {
                    const checked = arr.includes(opt.val);
                    return (
                      <label key={opt.val} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const nextArr = e.target.checked ? [...arr, opt.val] : arr.filter((x) => x !== opt.val);
                            onChange({
                              ...value,
                              dimensions: { ...value.dimensions, [dim.key]: nextArr },
                            });
                          }}
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </Field>
            );
          }

          return (
            <Field key={dim.key} label={dim.label} required={Boolean(dim.required ?? dim.required_on_mapping)}>
              <UiSelect
                className="t-input t-input--sm"
                value={typeof curVal === 'string' ? curVal : ''}
                onChange={(e) => {
                  const nextDim = { ...value.dimensions };
                  if (e.target.value) nextDim[dim.key] = e.target.value;
                  else delete nextDim[dim.key];
                  onChange({ ...value, dimensions: nextDim });
                }}
              >
                <option value="">-- Chọn {dim.label.toLowerCase()} --</option>
                {dimOpts.map((opt) => (
                  <option key={opt.val} value={opt.val}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            </Field>
          );
        })}
      </div>

      {!compact && value.primary_kc_id && relatedChoices.length > 0 && (
        <Field label={`Kiến thức liên quan (${value.related_kc_ids.length} đã chọn)`}>
          <div style={{ maxHeight: 110, overflowY: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
            {relatedChoices.slice(0, 30).map((kc) => {
              const checked = value.related_kc_ids.includes(kc.id);
              return (
                <label key={kc.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        related_kc_ids: e.target.checked
                          ? [...value.related_kc_ids, kc.id]
                          : value.related_kc_ids.filter((id) => id !== kc.id),
                      })
                    }
                  />
                  <span>{kc.display_name || kc.name}</span>
                </label>
              );
            })}
          </div>
        </Field>
      )}
    </div>
  );
};

export const LessonKnowledgeMappingBox: React.FC<{
  lessonId: string;
  canEdit?: boolean;
}> = ({ lessonId, canEdit = false }) => {
  const toast = useToast();
  const req = useAsync(() => (lessonId ? masterApi.getLessonKnowledgeMapping(lessonId) : Promise.resolve(null)), [lessonId]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!req.data) return;
    const ids = new Set<string>();
    for (const m of req.data.mappings || []) {
      if (m.primary_kc_id) ids.add(m.primary_kc_id);
      for (const rk of m.related_kc_ids || []) ids.add(rk);
    }
    setSelectedIds(Array.from(ids));
  }, [req.data]);

  if (req.loading && !req.data) return <Loading rows={2} />;
  if (!req.data?.li_enabled || !req.data.effective_config?.taxonomy) return null;

  const kcs = (req.data.effective_config.taxonomy.components || []).filter((k) => k.is_assessable && k.status !== 'INACTIVE');

  const saveLessonKcs = async () => {
    setBusy(true);
    try {
      await masterApi.saveLessonKnowledgeMapping(lessonId, { kc_ids: selectedIds });
      toast({ tone: 'success', title: 'Đã lưu kiến thức trọng tâm của bài học' });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu ánh xạ bài học', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        padding: 12,
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 13 }}>Kiến thức trọng tâm (Học tập thông minh)</strong>
        <Tone tone="info"><span className="tabular-nums">{selectedIds.length} mục</span></Tone>
      </div>
      <div style={{ maxHeight: 170, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {kcs.map((kc) => (
          <label key={kc.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: canEdit ? 'pointer' : 'default' }}>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={selectedIds.includes(kc.id)}
              onChange={(e) =>
                setSelectedIds((prev) => (e.target.checked ? [...prev, kc.id] : prev.filter((id) => id !== kc.id)))
              }
            />
            <span>{kc.display_name || kc.name}</span>
          </label>
        ))}
      </div>
      {canEdit && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Btn small variant="primary" loading={busy} onClick={saveLessonKcs}>
            Lưu kiến thức bài học
          </Btn>
        </div>
      )}
    </div>
  );
};
