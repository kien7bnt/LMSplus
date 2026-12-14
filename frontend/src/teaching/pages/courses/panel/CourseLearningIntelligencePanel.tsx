import React, { useEffect, useMemo, useState } from 'react';
import {
  LiEvidenceSource,
  LiInheritanceMode,
  masterApi,
} from '../../../api';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Tone,
  UiSelect,
  errMsg,
  fmtDateTime,
  label,
  useAsync,
  useToast,
} from '../../../ui';
import { IconCheck } from '../../../components/Icons';

const ALL_SOURCES: LiEvidenceSource[] = [
  'LESSON_QUIZ',
  'VIDEO_QUIZ',
  'EXAM',
  'ASSIGNMENT',
  'DIAGNOSTIC',
  'ADAPTIVE_PRACTICE',
];

export const CourseLearningIntelligencePanel: React.FC<{
  courseId: string;
  canEdit?: boolean;
  onChanged?: () => void;
}> = ({ courseId, canEdit = false, onChanged }) => {
  const toast = useToast();
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const overviewReq = useAsync(
    () => masterApi.getCourseLiOverview(courseId, selectedCurriculumId || undefined),
    [courseId, selectedCurriculumId]
  );
  const profilesReq = useAsync(() => masterApi.listLiProfiles(), []);

  const [inheritanceMode, setInheritanceMode] = useState<LiInheritanceMode>('INHERIT');
  const [liEnabled, setLiEnabled] = useState<boolean>(false);
  const [profileId, setProfileId] = useState<string>('');
  const [kcScopeIds, setKcScopeIds] = useState<string[]>([]);
  const [evidenceSources, setEvidenceSources] = useState<LiEvidenceSource[]>(ALL_SOURCES);
  const [placementEnabled, setPlacementEnabled] = useState(false);
  const [recommendationEnabled, setRecommendationEnabled] = useState(true);
  const [studentVisEnabled, setStudentVisEnabled] = useState(true);

  const selectedProfileDetailReq = useAsync(
    () => (profileId ? masterApi.getLiProfileDetail(profileId) : Promise.resolve(null)),
    [profileId]
  );
  const selectedTaxonomyReq = useAsync(
    () => {
      const taxId = selectedProfileDetailReq.data?.latest_version?.taxonomy_id;
      return taxId ? masterApi.getLiTaxonomyDetail(taxId) : Promise.resolve(null);
    },
    [selectedProfileDetailReq.data?.latest_version?.taxonomy_id]
  );

  useEffect(() => {
    const eff = overviewReq.data?.effective_config;
    if (!eff) return;
    const courseBinding = eff.chain?.COURSE as (NonNullable<NonNullable<typeof eff.chain>['COURSE']> & { mode?: 'INHERIT' | 'CUSTOM' | 'DISABLED'; enabled?: boolean }) | undefined;
    const resolvedMode = courseBinding?.inheritance_mode || courseBinding?.mode || eff.inheritance_mode || 'INHERIT';
    setInheritanceMode(resolvedMode);
    setLiEnabled(Boolean(resolvedMode === 'CUSTOM' ? (courseBinding?.li_enabled ?? courseBinding?.enabled) : eff.enabled));
    setProfileId(eff.profile?.id || '');
    setKcScopeIds(Array.isArray(eff.kc_scope_ids) ? eff.kc_scope_ids : []);
    setEvidenceSources(
      Array.isArray(eff.evidence_sources) && eff.evidence_sources.length > 0
        ? eff.evidence_sources
        : ALL_SOURCES
    );
    setPlacementEnabled(Boolean(eff.placement_enabled));
    setRecommendationEnabled(eff.recommendation_enabled !== false);
    setStudentVisEnabled(eff.student_visibility_enabled !== false);
  }, [overviewReq.data]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await masterApi.saveLiConfigBinding({
        scope_type: 'COURSE',
        scope_id: courseId,
        curriculum_id: selectedCurriculumId || null,
        li_enabled: inheritanceMode === 'DISABLED' ? false : liEnabled,
        inheritance_mode: inheritanceMode,
        profile_id: inheritanceMode === 'CUSTOM' ? (profileId || null) : null,
        kc_scope_ids: inheritanceMode === 'CUSTOM' ? kcScopeIds : [],
        evidence_sources: inheritanceMode === 'CUSTOM' ? evidenceSources : null,
        placement_enabled: placementEnabled,
        recommendation_enabled: recommendationEnabled,
        student_visibility_enabled: studentVisEnabled,
      });
      toast({ tone: 'success', title: 'Đã lưu cấu hình Học tập thông minh cho môn học' });
      overviewReq.reload();
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu cấu hình', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleResetInheritance = async () => {
    setBusy(true);
    try {
      await masterApi.resetLiConfigBinding('COURSE', courseId, { curriculum_id: selectedCurriculumId || undefined });
      toast({ tone: 'success', title: 'Đã khôi phục cấu hình kế thừa từ cấp trên' });
      overviewReq.reload();
      onChanged?.();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể khôi phục cấu hình', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleBackfill = async () => {
    setBusy(true);
    try {
      const r = await masterApi.backfillUnmappedInteractions(courseId);
      toast({
        tone: 'success',
        title: 'Đã ánh xạ bổ sung tương tác cũ',
        detail: `Cập nhật ${r.backfilled_count} tương tác, bỏ qua ${r.skipped_count} mục không khớp phiên bản.`,
      });
      overviewReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể ánh xạ lại tương tác', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleSnapshotAction = async (classId: string, mode: 'PIN' | 'UPGRADE') => {
    setBusy(true);
    try {
      if (mode === 'PIN') {
        await masterApi.pinClassLiSnapshot(classId, 'MANUAL_PIN_FROM_COURSE');
        toast({ tone: 'success', title: 'Đã cố định cấu hình phiên bản cho lớp' });
      } else {
        await masterApi.upgradeClassLiSnapshot(classId, { reason: 'COURSE_UPGRADE_ACTION' });
        toast({ tone: 'success', title: 'Đã nâng cấp snapshot cấu hình lớp lên phiên bản mới nhất' });
      }
      overviewReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Thao tác thất bại', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const availableKcs = useMemo(() => {
    const fromTax = selectedTaxonomyReq.data?.components;
    if (fromTax && fromTax.length > 0) return fromTax.filter((k) => k.is_assessable);
    return (overviewReq.data?.effective_config.taxonomy?.components || []).filter((k) => k.is_assessable);
  }, [selectedTaxonomyReq.data, overviewReq.data]);

  if (overviewReq.loading && !overviewReq.data) return <Loading rows={5} />;
  if (overviewReq.error || !overviewReq.data) return <ErrorState error={overviewReq.error} onRetry={overviewReq.reload} />;

  const { effective_config: eff, coverage, classes, interactions } = overviewReq.data;
  const rawCands = eff.multi_curriculum_candidates || [];
  const candidates = Array.from(new Map(rawCands.map((cu) => [cu.id, cu])).values());
  const qCov = coverage?.questions ?? {
    total: Number((coverage as unknown as { total_questions?: number })?.total_questions || 0),
    mapped: Number((coverage as unknown as { mapped_questions?: number })?.mapped_questions || 0),
    coverage_pct: Number((coverage as unknown as { coverage_pct?: number })?.coverage_pct || 0),
  };
  const lCov = coverage?.lessons ?? {
    total: Number((coverage as unknown as { total_lessons?: number })?.total_lessons || 0),
    mapped: Number((coverage as unknown as { mapped_lessons?: number })?.mapped_lessons || 0),
    coverage_pct: 0,
  };
  const unmappedInteractionsCount = Number(coverage?.unmapped_interactions ?? 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <Card
        title="Học tập thông minh — Thiết lập theo môn học"
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Tone tone={eff.enabled ? 'success' : 'neutral'}>
              {eff.enabled ? 'Đang kích hoạt' : 'Chưa kích hoạt'}
            </Tone>
            <Btn small onClick={() => overviewReq.reload()}>
              Làm mới
            </Btn>
          </div>
        }
      >
        <p className="t-sub" style={{ marginTop: 0 }}>
          Chỉ áp dụng khi được bật; các môn học khác tiếp tục vận hành theo luồng LMS chuẩn mà không phát sinh dữ liệu phân tích.
        </p>
        {candidates.length > 1 && (
          <div className="t-notice" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>Môn học này thuộc {candidates.length} khung chương trình khác nhau. Chọn ngữ cảnh để xem cấu hình kế thừa chính xác:</span>
            <UiSelect
              className="t-input"
              style={{ maxWidth: 280 }}
              value={selectedCurriculumId}
              onChange={(e) => setSelectedCurriculumId(e.target.value)}
            >
              <option key="__AUTO__" value="">-- Tự động theo môn học --</option>
              {candidates.map((cu) => (
                <option key={cu.id} value={cu.id}>{cu.code} — {cu.title}</option>
              ))}
            </UiSelect>
          </div>
        )}

        {eff.emergency_disabled && (
          <div className="t-notice" style={{ marginBottom: 16, borderColor: 'var(--status-danger)' }}>
            Hệ thống đang tạm ngắt tính năng Học tập thông minh ở cấp quản trị. Không thể ghi đè bật lại ở cấp môn học.
          </div>
        )}

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="t-form-grid">
            <Field label="Chế độ cấu hình">
              <UiSelect
                className="t-input"
                value={inheritanceMode}
                disabled={!canEdit}
                onChange={(e) => setInheritanceMode(e.target.value as LiInheritanceMode)}
              >
                <option value="INHERIT">Kế thừa từ Khung chương trình / Hệ thống</option>
                <option value="CUSTOM">Cấu hình riêng cho môn học này</option>
                <option value="DISABLED">Tắt riêng cho môn học này</option>
              </UiSelect>
            </Field>

            <Field label="Nguồn & Phiên bản hiệu lực">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 38, flexWrap: 'wrap' }}>
                {eff.source_level ? <Badge kind="liConfigScope" value={eff.source_level} /> : <Tone tone="neutral">Mặc định tắt</Tone>}
                <span className="t-small">
                  {eff.profile ? `${eff.profile.name} (${eff.profile_version?.version_label || 'v1'})` : 'Chưa gắn hồ sơ'}
                </span>
              </div>
            </Field>

            {inheritanceMode === 'CUSTOM' && (
              <>
                <Field label="Kích hoạt dự đoán thành thạo">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minHeight: 38 }}>
                    <input type="checkbox" disabled={!canEdit} checked={liEnabled} onChange={(e) => setLiEnabled(e.target.checked)} />
                    <span>Bật theo dõi kiến thức & thu thập minh chứng</span>
                  </label>
                </Field>

                <Field label="Hồ sơ đánh giá áp dụng">
                  <UiSelect className="t-input" disabled={!canEdit} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                    <option key="__EMPTY__" value="">-- Chọn hồ sơ được cấp quyền --</option>
                    {(profilesReq.data?.items || [])
                      .filter((p) => p.entitlement_status !== 'REVOKED' && p.entitlement_status !== 'SUSPENDED')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({label('liDomain', p.domain_code)})
                        </option>
                      ))}
                  </UiSelect>
                </Field>
              </>
            )}
          </div>

          {inheritanceMode === 'CUSTOM' && (
            <>
              <Field label="Nguồn minh chứng được phép sử dụng">
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  {ALL_SOURCES.map((src) => (
                    <label key={src} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={evidenceSources.includes(src)}
                        onChange={(e) =>
                          setEvidenceSources((prev) => (e.target.checked ? [...prev, src] : prev.filter((x) => x !== src)))
                        }
                      />
                      <span>{label('liEvidenceSource', src)}</span>
                    </label>
                  ))}
                </div>
              </Field>

              {availableKcs.length > 0 && (
                <Field label={`Phạm vi kiến thức đánh giá (${kcScopeIds.length === 0 ? 'Toàn bộ danh mục hồ sơ' : `${kcScopeIds.length} kiến thức đã chọn`})`}>
                  <div
                    style={{
                      maxHeight: 190,
                      overflowY: 'auto',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: 12,
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {availableKcs.map((kc) => {
                      const isChecked = kcScopeIds.includes(kc.stable_key) || kcScopeIds.includes(kc.id);
                      return (
                        <label key={kc.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={isChecked}
                            onChange={(e) =>
                              setKcScopeIds((prev) =>
                                e.target.checked
                                  ? [...prev.filter((x) => x !== kc.stable_key && x !== kc.id), kc.stable_key]
                                  : prev.filter((x) => x !== kc.stable_key && x !== kc.id)
                              )
                            }
                          />
                          <span>{kc.display_name || kc.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </Field>
              )}
            </>
          )}

          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" disabled={!canEdit} checked={placementEnabled} onChange={(e) => setPlacementEnabled(e.target.checked)} />
              <span>Bật kiểm tra năng lực đầu vào</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" disabled={!canEdit} checked={recommendationEnabled} onChange={(e) => setRecommendationEnabled(e.target.checked)} />
              <span>Bật đề xuất luyện tập</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" disabled={!canEdit} checked={studentVisEnabled} onChange={(e) => setStudentVisEnabled(e.target.checked)} />
              <span>Hiển thị năng lực cho học viên</span>
            </label>
          </div>

          {canEdit && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              {eff.chain?.COURSE && (
                <Btn type="button" disabled={busy} onClick={handleResetInheritance}>
                  Khôi phục kế thừa
                </Btn>
              )}
              <Btn type="submit" variant="primary" loading={busy} icon={<IconCheck size={14} />}>
                Lưu cấu hình môn học
              </Btn>
            </div>
          )}
        </form>
      </Card>

      <Card
        title="Độ phủ gắn kiến thức & Tương tác đã thu thập"
        actions={
          canEdit && unmappedInteractionsCount > 0 ? (
            <Btn small loading={busy} onClick={handleBackfill}>
              Ánh xạ bổ sung ({unmappedInteractionsCount} tương tác)
            </Btn>
          ) : undefined
        }
      >
        <div className="t-stats">
          <div className="t-stat">
            <span className="t-stat__label">Câu hỏi đã phân loại</span>
            <strong className="t-stat__value tabular-nums">
              {qCov.mapped}/{qCov.total}
            </strong>
            <span className="t-stat__hint tabular-nums">{qCov.coverage_pct}% câu hỏi trong ngân hàng</span>
          </div>
          <div className="t-stat">
            <span className="t-stat__label">Bài học đã gắn kiến thức</span>
            <strong className="t-stat__value tabular-nums">
              {lCov.mapped}/{lCov.total}
            </strong>
            <span className="t-stat__hint tabular-nums">{lCov.coverage_pct}% bài học</span>
          </div>
          <div className="t-stat">
            <span className="t-stat__label">Tương tác hiệu lực</span>
            <strong className="t-stat__value tabular-nums">{interactions.effective_rows}</strong>
            <span className="t-stat__hint tabular-nums">{interactions.regraded_rows} bản ghi đã chấm lại</span>
          </div>
          <div className="t-stat">
            <span className="t-stat__label">Tương tác chờ ánh xạ</span>
            <strong className="t-stat__value tabular-nums">{unmappedInteractionsCount}</strong>
            <span className="t-stat__hint">Cần gắn kiến thức và chạy backfill</span>
          </div>
        </div>
      </Card>

      <Card title="Phiên bản cấu hình đang cố định theo Lớp môn học">
        {classes.length === 0 ? (
          <EmptyState title="Chưa có lớp môn học nào đang mở" />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Lớp môn học</th>
                  <th style={{ width: 220 }}>Cấu hình cố định (Snapshot)</th>
                  <th style={{ width: 160 }}>Thời điểm cố định</th>
                  {canEdit && <th style={{ width: 200, textAlign: 'right' }}>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {classes.map((cls) => (
                  <tr key={cls.id}>
                    <td>
                      <strong className="tabular-nums">{cls.code}</strong> · {cls.title}
                    </td>
                    <td>
                      {cls.snapshot_id ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <Tone tone={cls.snapshot_enabled ? 'success' : 'neutral'}>
                            {cls.snapshot_profile_name || 'Đã cố định'} ({cls.snapshot_version_label || 'v1'}) · Lần #{cls.snapshot_number}
                          </Tone>
                        </div>
                      ) : (
                        <Tone tone="neutral">Chưa cố định (kế thừa khi phát sinh)</Tone>
                      )}
                    </td>
                    <td className="t-small t-muted">{cls.pinned_at ? fmtDateTime(cls.pinned_at) : '—'}</td>
                    {canEdit && (
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {!cls.snapshot_id ? (
                            <Btn small disabled={busy || !eff.enabled} onClick={() => handleSnapshotAction(cls.id, 'PIN')}>
                              Cố định cấu hình
                            </Btn>
                          ) : (
                            <Btn small disabled={busy || !eff.enabled} onClick={() => handleSnapshotAction(cls.id, 'UPGRADE')}>
                              Nâng cấp phiên bản
                            </Btn>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
