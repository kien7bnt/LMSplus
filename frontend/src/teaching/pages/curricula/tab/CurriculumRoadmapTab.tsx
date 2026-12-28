import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Course,
  CurriculumDetail,
  CurriculumStageItem,
  CurriculumStructureSubject,
  CurriculumSubjectItem,
  masterApi,
  teachingApi,
} from '../../../api';
import {
  Btn,
  Card,
  CodeChip,
  ConfirmDialog,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  SegmentedControl,
  Tone,
  TwoPanePickerModal,
  errMsg,
  useAsync,
  useToast,
} from '../../../ui';
import {
  IconCalendar,
  IconEdit,
  IconLink,
  IconPlus,
  IconSortOrder,
  IconTrash,
} from '../../../components/Icons';
import { MultiSearchSelect, SearchableSelect, SelectOption } from '../../../components/SearchableSelect';
import { STAGE_TYPE_LABELS, STAGE_TYPE_OPTIONS } from './shared';

export const CurriculumRoadmapTab: React.FC<{
  curriculum: CurriculumDetail;
  onChanged: () => void;
  onOpenSessionsForCourse?: (courseId: string) => void;
}> = ({
  curriculum,
  onChanged,
  onOpenSessionsForCourse,
}) => {
  const curriculumId = curriculum.id;
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') =>
    toast({ title, detail: detail || undefined, tone });
  const req = useAsync(() => masterApi.getCurriculumBlueprint(curriculumId), [curriculumId]);

  const [stages, setStages] = useState<Array<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>>([]);
  const [subjects, setSubjects] = useState<CurriculumStructureSubject[]>([]);
  const [addingStage, setAddingStage] = useState(false);
  const [newStageDraft, setNewStageDraft] = useState<{ code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>({
    code: '',
    title: '',
    stage_type: 'PHASE',
  });
  const [editingStageIdx, setEditingStageIdx] = useState<number | null>(null);
  const [editingStageDraft, setEditingStageDraft] = useState<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' } | null>(null);
  const [reorderMode, setReorderMode] = useState(false);
  const [prereqModal, setPrereqModal] = useState<{
    subjectId: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    selectedIds: string[];
  } | null>(null);
  const [addingSubjectStageId, setAddingSubjectStageId] = useState<string | null>(null);
  const [editingSubject, setEditingSubject] = useState<CurriculumSubjectItem | null>(null);
  const [removingItem, setRemovingItem] = useState<{ id: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!req.data) return;
    setStages(
      (req.data.stages || []).map((st: CurriculumStageItem) => ({
        id: st.id,
        code: st.code,
        title: st.title,
        stage_type: st.stage_type,
      }))
    );
    setSubjects(req.data.subjects || []);
  }, [req.data]);

  const persistStagesList = async (
    nextStages: Array<{ id?: string; code: string; title: string; stage_type: 'SEMESTER' | 'PHASE' | 'CUSTOM' }>,
    successTitle: string
  ) => {
    setBusy(true);
    try {
      await masterApi.saveCurriculumStages(curriculumId, nextStages);
      toast({ tone: 'success', title: successTitle });
      setAddingStage(false);
      setEditingStageIdx(null);
      setEditingStageDraft(null);
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu nhóm / giai đoạn', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const persistStructureSubjects = async (nextSubjects: CurriculumStructureSubject[], successTitle: string) => {
    setBusy(true);
    try {
      await masterApi.saveCurriculumStructure(
        curriculumId,
        nextSubjects.map((sub, idx) => ({
          id: sub.id,
          stage_id: sub.stage_id || null,
          semester_order: sub.semester_order || 1,
          sort_order: (idx + 1) * 10,
          planned_periods: sub.planned_periods,
          is_mandatory: sub.is_mandatory,
          prerequisite_course_ids: sub.prerequisite_course_ids || [],
          note: sub.note,
        }))
      );
      toast({ tone: 'success', title: successTitle });
      setReorderMode(false);
      setPrereqModal(null);
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu cấu trúc môn học', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  if (req.loading && !req.data) return <Loading rows={5} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const data = req.data;
  const effLifecycle = data.curriculum.lifecycle_status || 'DRAFT';
  const canManage = data.capabilities.can_manage && effLifecycle === 'DRAFT';

  const courseById = new Map(subjects.map((sub) => [sub.course_id, sub]));
  const stageIdSet = new Set(stages.map((st) => st.id).filter(Boolean) as string[]);

  const handleAddStageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStageDraft.title.trim()) return;
    const stageCode = (newStageDraft.code.trim() || `GD${stages.length + 1}`).toUpperCase();
    await persistStagesList(
      [...stages, { code: stageCode, title: newStageDraft.title.trim(), stage_type: newStageDraft.stage_type }],
      'Đã thêm nhóm / giai đoạn mới'
    );
  };

  const handleEditStageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingStageIdx === null || !editingStageDraft || !editingStageDraft.title.trim()) return;
    const next = [...stages];
    next[editingStageIdx] = {
      ...editingStageDraft,
      code: (editingStageDraft.code.trim() || `GD${editingStageIdx + 1}`).toUpperCase(),
      title: editingStageDraft.title.trim(),
    };
    await persistStagesList(next, 'Đã cập nhật nhóm / giai đoạn');
  };

  const handleDeleteStage = async (idx: number) => {
    const next = stages.filter((_, i) => i !== idx);
    await persistStagesList(next, 'Đã xóa nhóm / giai đoạn');
  };

  const renderSubjectTimelineCard = (sub: CurriculumStructureSubject, globalIdx: number, showConnectorBelow: boolean) => {
    const prereqList = (sub.prerequisite_course_ids || [])
      .map((pid) => courseById.get(pid))
      .filter(Boolean) as CurriculumStructureSubject[];
    const otherCount = subjects.length - 1;
    const sessionPlanCount = data.session_plans_by_course?.[sub.course_id]?.length || 0;

    return (
      <div key={sub.id} className="trn-timeline-item-wrap">
        <div className="trn-timeline-card">
          <div className="trn-timeline-card__left">
            <span className="trn-timeline-card__order tabular-nums" title={`Thứ tự học #${globalIdx + 1}`}>
              #{globalIdx + 1}
            </span>
            <ContentTypeSymbol kind="course" size="md" />
            <div className="trn-timeline-card__main">
              <div className="trn-timeline-card__title-row">
                <CodeChip>{sub.course_code}</CodeChip>
                <Link className="trn-timeline-card__title" to={`/teaching/courses/${sub.course_id}`}>
                  {sub.course_title}
                </Link>
                <Tone tone={sub.is_mandatory ? 'info' : 'neutral'}>
                  {sub.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}
                </Tone>
              </div>

              <div className="trn-timeline-card__meta">
                <span className="tabular-nums">
                  {sub.effective_periods || sub.planned_periods} tiết ({sub.effective_hours} giờ)
                </span>
                <span>·</span>
                <span>{sub.instructor_name || 'Chưa phân công GV'}</span>
                {sub.course_department_name && (
                  <>
                    <span>·</span>
                    <span>{sub.course_department_name}</span>
                  </>
                )}
                <span>·</span>
                <span className="tabular-nums">
                  {sessionPlanCount > 0 ? `${sessionPlanCount} buổi đã chia` : 'Chia buổi mặc định'}
                </span>
              </div>

              {(prereqList.length > 0 || sub.note) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                  {prereqList.length > 0 && (
                    <>
                      <span className="t-muted t-small">Tiên quyết:</span>
                      {prereqList.map((p) => (
                        <CodeChip key={p.course_id}>{p.course_code}</CodeChip>
                      ))}
                    </>
                  )}
                  {sub.note && <span className="t-muted t-small">· Ghi chú: {sub.note}</span>}
                </div>
              )}
            </div>
          </div>

          <div className="trn-timeline-card__actions">
            {canManage && reorderMode ? (
              <>
                <Btn
                  small
                  variant="secondary"
                  disabled={globalIdx === 0}
                  aria-label={`Chuyển môn ${sub.course_code} lên`}
                  onClick={() => {
                    const next = [...subjects];
                    [next[globalIdx - 1], next[globalIdx]] = [next[globalIdx], next[globalIdx - 1]];
                    setSubjects(next);
                  }}
                >
                  ↑ Lên
                </Btn>
                <Btn
                  small
                  variant="secondary"
                  disabled={globalIdx === subjects.length - 1}
                  aria-label={`Chuyển môn ${sub.course_code} xuống`}
                  onClick={() => {
                    const next = [...subjects];
                    [next[globalIdx], next[globalIdx + 1]] = [next[globalIdx + 1], next[globalIdx]];
                    setSubjects(next);
                  }}
                >
                  ↓ Xuống
                </Btn>
              </>
            ) : (
              <>
                {onOpenSessionsForCourse && (
                  <Btn
                    small
                    variant="ghost"
                    title="Chia buổi học cho môn này"
                    onClick={() => onOpenSessionsForCourse(sub.course_id)}
                  >
                    <IconCalendar size={14} /> Chia buổi
                  </Btn>
                )}
                {canManage && (
                  <>
                    <Btn
                      small
                      variant="ghost"
                      disabled={otherCount <= 0}
                      title={otherCount <= 0 ? 'Cần ít nhất 2 môn để gắn tiên quyết' : 'Gán / sửa môn tiên quyết'}
                      onClick={() =>
                        setPrereqModal({
                          subjectId: sub.id,
                          courseId: sub.course_id,
                          courseCode: sub.course_code,
                          courseTitle: sub.course_title,
                          selectedIds: sub.prerequisite_course_ids || [],
                        })
                      }
                    >
                      <IconLink size={14} /> Tiên quyết
                    </Btn>
                    <button
                      type="button"
                      className="t-icon-action"
                      aria-label={`Sửa môn ${sub.course_title}`}
                      title="Sửa thông tin môn trong khung"
                      onClick={() => {
                        const found = curriculum.subjects.find((s) => s.id === sub.id);
                        if (found) setEditingSubject(found);
                      }}
                    >
                      <IconEdit size={15} />
                    </button>
                    <button
                      type="button"
                      className="t-icon-action t-icon-action--danger"
                      aria-label={`Gỡ môn ${sub.course_title}`}
                      title="Gỡ môn khỏi khung"
                      onClick={() => setRemovingItem({ id: sub.id, title: sub.course_title })}
                    >
                      <IconTrash size={15} />
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
        {showConnectorBelow && <div className="trn-timeline-connector" aria-hidden="true" />}
      </div>
    );
  };

  const ungroupedSubjects = subjects.filter((s) => !s.stage_id || !stageIdSet.has(s.stage_id));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {data.prerequisite_warnings.length > 0 && (
        <div className="m-semantic-notice" data-tone="warning" role="alert">
          <div>
            <strong>Cảnh báo thứ tự môn tiên quyết trong Khung ({data.prerequisite_warnings.length}):</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              {data.prerequisite_warnings.map((w, i) => (
                <li key={i}>{w.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          padding: '12px 16px',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15 }}>Trục lộ trình học tập</strong>
          <span className="t-muted t-small tabular-nums">
            {stages.length} giai đoạn · {subjects.length} môn học · {data.totals.total_periods} tiết
          </span>
        </div>

        {canManage && (
          <div className="t-actions">
            {reorderMode ? (
              <>
                <Btn
                  small
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setSubjects(data.subjects || []);
                    setReorderMode(false);
                  }}
                >
                  Hủy
                </Btn>
                <Btn
                  small
                  variant="primary"
                  loading={busy}
                  onClick={() => persistStructureSubjects(subjects, 'Đã lưu thứ tự môn học trong khung')}
                >
                  Lưu thứ tự
                </Btn>
              </>
            ) : (
              <>
                {subjects.length > 1 && (
                  <Btn small variant="secondary" onClick={() => setReorderMode(true)}>
                    <IconSortOrder size={15} /> Sắp xếp thứ tự
                  </Btn>
                )}
                <Btn
                  small
                  variant="secondary"
                  icon={<IconPlus size={14} />}
                  onClick={() => {
                    setEditingStageIdx(null);
                    setEditingStageDraft(null);
                    setNewStageDraft({
                      code: `GD${stages.length + 1}`,
                      title: '',
                      stage_type: 'PHASE',
                    });
                    setAddingStage(true);
                  }}
                >
                  Thêm giai đoạn
                </Btn>
                <Btn small variant="primary" icon={<IconPlus size={14} />} onClick={() => setAddingSubjectStageId(stages[0]?.id || '')}>
                  Chọn môn từ kho
                </Btn>
              </>
            )}
          </div>
        )}
      </div>

      {reorderMode && (
        <div className="t-notice">
          Đang ở chế độ <strong>Sắp xếp thứ tự</strong>: dùng nút <strong>↑ Lên / ↓ Xuống</strong> trên từng thẻ môn học, sau đó bấm <strong>Lưu thứ tự</strong>.
        </div>
      )}

      {canManage && addingStage && (
        <form
          onSubmit={handleAddStageSubmit}
          style={{
            padding: 18,
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--brand-primary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <strong style={{ fontSize: 14.5 }}>Thêm nhóm / giai đoạn mới</strong>
          <div className="t-form-grid">
            <Field label="Mã giai đoạn" required>
              <input
                className="t-input tabular-nums"
                value={newStageDraft.code}
                maxLength={24}
                onChange={(e) => setNewStageDraft((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                placeholder="VD: GD1, HK1..."
                required
              />
            </Field>
            <Field label="Loại nhóm / giai đoạn" asDiv>
              <SearchableSelect
                value={newStageDraft.stage_type}
                onChange={(val) => setNewStageDraft((p) => ({ ...p, stage_type: val as 'SEMESTER' | 'PHASE' | 'CUSTOM' }))}
                options={STAGE_TYPE_OPTIONS}
                searchable={false}
                ariaLabel="Loại giai đoạn mới"
              />
            </Field>
            <Field label="Tên nhóm / giai đoạn" required wide>
              <input
                className="t-input"
                value={newStageDraft.title}
                maxLength={120}
                autoFocus
                onChange={(e) => setNewStageDraft((p) => ({ ...p, title: e.target.value }))}
                placeholder="VD: Giai đoạn 1 — Kiến thức nền tảng"
                required
              />
            </Field>
          </div>
          <div className="t-actions">
            <Btn type="submit" small variant="primary" loading={busy} disabled={!newStageDraft.title.trim()}>
              Lưu giai đoạn
            </Btn>
            <Btn type="button" small variant="ghost" disabled={busy} onClick={() => setAddingStage(false)}>
              Hủy
            </Btn>
          </div>
        </form>
      )}

      {stages.length === 0 && subjects.length === 0 ? (
        <Card>
          <EmptyState
            title="Lộ trình chưa có giai đoạn hoặc môn học"
            text="Hãy tạo giai đoạn học tập và chọn các môn học từ kho để hình thành lộ trình đào tạo."
            action={
              canManage ? (
                <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setAddingSubjectStageId('')}>
                  Chọn môn từ kho
                </Btn>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="trn-timeline">
          {stages.map((st, idx) => {
            const summary = data.stages.find((x) => x.id === st.id);
            const stageSubjects = subjects.filter((s) => s.stage_id === st.id);
            const isEditingThis = editingStageIdx === idx && editingStageDraft !== null;

            return (
              <section key={st.id || idx} className="trn-stage-group" aria-label={st.title}>
                {isEditingThis && editingStageDraft ? (
                  <form onSubmit={handleEditStageSubmit} className="trn-stage-group__head" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div className="t-form-grid">
                      <Field label="Mã giai đoạn">
                        <input
                          className="t-input tabular-nums"
                          value={editingStageDraft.code}
                          maxLength={24}
                          onChange={(e) => setEditingStageDraft({ ...editingStageDraft, code: e.target.value.toUpperCase() })}
                          required
                        />
                      </Field>
                      <Field label="Loại" asDiv>
                        <SearchableSelect
                          value={editingStageDraft.stage_type}
                          onChange={(val) => setEditingStageDraft({ ...editingStageDraft, stage_type: val as 'SEMESTER' | 'PHASE' | 'CUSTOM' })}
                          options={STAGE_TYPE_OPTIONS}
                          searchable={false}
                          ariaLabel="Loại giai đoạn"
                        />
                      </Field>
                      <Field label="Tên giai đoạn" wide>
                        <input
                          className="t-input"
                          value={editingStageDraft.title}
                          maxLength={120}
                          autoFocus
                          onChange={(e) => setEditingStageDraft({ ...editingStageDraft, title: e.target.value })}
                          required
                        />
                      </Field>
                    </div>
                    <div className="t-actions">
                      <Btn type="submit" small variant="primary" loading={busy} disabled={!editingStageDraft.title.trim()}>
                        Lưu
                      </Btn>
                      <Btn
                        type="button"
                        small
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setEditingStageIdx(null);
                          setEditingStageDraft(null);
                        }}
                      >
                        Hủy
                      </Btn>
                    </div>
                  </form>
                ) : (
                  <div className="trn-stage-group__head">
                    <div className="trn-stage-group__title-wrap">
                      <CodeChip>{st.code}</CodeChip>
                      <h3 className="trn-stage-group__title">{st.title}</h3>
                      <Tone tone="neutral">{STAGE_TYPE_LABELS[st.stage_type] || st.stage_type}</Tone>
                      <span className="t-muted t-small tabular-nums">
                        {summary
                          ? `${summary.subjects_count} môn · ${summary.total_periods} tiết (${summary.total_hours} giờ)`
                          : `${stageSubjects.length} môn`}
                      </span>
                    </div>

                    {canManage && !reorderMode && (
                      <div className="t-actions">
                        {st.id && (
                          <Btn small variant="secondary" icon={<IconPlus size={14} />} onClick={() => setAddingSubjectStageId(st.id || '')}>
                            Thêm môn
                          </Btn>
                        )}
                        <button
                          type="button"
                          className="t-icon-action"
                          aria-label={`Sửa giai đoạn ${st.title}`}
                          title="Sửa giai đoạn"
                          onClick={() => {
                            setAddingStage(false);
                            setEditingStageIdx(idx);
                            setEditingStageDraft({ ...st });
                          }}
                        >
                          <IconEdit size={15} />
                        </button>
                        <button
                          type="button"
                          className="t-icon-action t-icon-action--danger"
                          aria-label={`Xóa giai đoạn ${st.title}`}
                          title="Xóa giai đoạn"
                          disabled={busy}
                          onClick={() => handleDeleteStage(idx)}
                        >
                          <IconTrash size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="trn-stage-group__body">
                  {stageSubjects.length === 0 ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, padding: '6px 0' }}>
                      <span className="t-muted t-small">Chưa có môn học nào trong giai đoạn này.</span>
                      {canManage && st.id && (
                        <Btn small variant="ghost" icon={<IconPlus size={14} />} onClick={() => setAddingSubjectStageId(st.id || '')}>
                          Thêm môn vào giai đoạn này
                        </Btn>
                      )}
                    </div>
                  ) : (
                    stageSubjects.map((sub, sIdx) => {
                      const globalIdx = subjects.findIndex((x) => x.id === sub.id);
                      return renderSubjectTimelineCard(sub, globalIdx >= 0 ? globalIdx : sIdx, sIdx < stageSubjects.length - 1);
                    })
                  )}
                </div>
              </section>
            );
          })}

          {ungroupedSubjects.length > 0 && (
            <section className="trn-stage-group" aria-label="Môn học chưa phân giai đoạn">
              <div className="trn-stage-group__head">
                <div className="trn-stage-group__title-wrap">
                  <h3 className="trn-stage-group__title">Môn học chưa phân giai đoạn</h3>
                  <span className="t-muted t-small tabular-nums">{ungroupedSubjects.length} môn</span>
                </div>
                {canManage && !reorderMode && (
                  <Btn small variant="secondary" icon={<IconPlus size={14} />} onClick={() => setAddingSubjectStageId('')}>
                    Thêm môn
                  </Btn>
                )}
              </div>
              <div className="trn-stage-group__body">
                {ungroupedSubjects.map((sub, sIdx) => {
                  const globalIdx = subjects.findIndex((x) => x.id === sub.id);
                  return renderSubjectTimelineCard(sub, globalIdx >= 0 ? globalIdx : sIdx, sIdx < ungroupedSubjects.length - 1);
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {prereqModal && (
        <Modal
          title={`Chọn môn tiên quyết — ${prereqModal.courseCode}`}
          onClose={() => setPrereqModal(null)}
          width={560}
          footer={
            <>
              <Btn variant="ghost" disabled={busy} onClick={() => setPrereqModal(null)}>
                Hủy
              </Btn>
              <Btn
                variant="primary"
                loading={busy}
                onClick={() => {
                  const next = subjects.map((s) =>
                    s.id === prereqModal.subjectId ? { ...s, prerequisite_course_ids: prereqModal.selectedIds } : s
                  );
                  setSubjects(next);
                  persistStructureSubjects(next, 'Đã cập nhật môn tiên quyết trong khung');
                }}
              >
                Lưu môn tiên quyết
              </Btn>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="t-sub" style={{ margin: 0 }}>
              Chọn các môn học trong khung bắt buộc phải hoàn thành trước khi học{' '}
              <strong>
                {prereqModal.courseCode} — {prereqModal.courseTitle}
              </strong>
              .
            </p>
            <Field label="Môn tiên quyết trong khung" asDiv>
              <MultiSearchSelect
                values={prereqModal.selectedIds}
                onChange={(vals) => setPrereqModal((prev) => (prev ? { ...prev, selectedIds: vals } : null))}
                options={subjects
                  .filter((other) => other.course_id !== prereqModal.courseId)
                  .map((other) => ({
                    value: other.course_id,
                    code: other.course_code,
                    label: other.course_title,
                  }))}
                placeholder="Chọn các môn tiên quyết..."
                searchPlaceholder="Tìm môn tiên quyết theo mã hoặc tên..."
                emptyText="Không có môn học khác phù hợp trong khung"
                ariaLabel="Chọn môn tiên quyết trong khung"
              />
            </Field>
          </div>
        </Modal>
      )}

      {addingSubjectStageId !== null && (
        <BatchAddSubjectsModal
          curriculum={curriculum}
          stageList={data.stages}
          defaultStageId={addingSubjectStageId}
          onClose={() => setAddingSubjectStageId(null)}
          onAdded={(count) => {
            setAddingSubjectStageId(null);
            push(`Đã gắn ${count} môn học vào khung chương trình`, '', 'success');
            req.reload();
            onChanged();
          }}
        />
      )}

      {editingSubject && (
        <EditSubjectModal
          curriculum={curriculum}
          stageList={data.stages}
          editingSubject={editingSubject}
          onClose={() => setEditingSubject(null)}
          onSaved={() => {
            setEditingSubject(null);
            push('Đã cập nhật môn học trong khung chương trình', '', 'success');
            req.reload();
            onChanged();
          }}
        />
      )}

      {removingItem && (
        <ConfirmDialog
          title="Gỡ môn học khỏi khung chương trình?"
          message={
            <>
              Môn <strong>{removingItem.title}</strong> sẽ bị gỡ khỏi khung chương trình. Các lớp môn học đang học hiện tại vẫn giữ nguyên nếu đã khởi tạo.
            </>
          }
          confirmLabel="Gỡ khỏi khung"
          danger
          onCancel={() => setRemovingItem(null)}
          onConfirm={async () => {
            await masterApi.removeCurriculumSubject(curriculumId, removingItem.id);
            setRemovingItem(null);
            push('Đã gỡ môn học', '', 'info');
            req.reload();
            onChanged();
          }}
        />
      )}
    </div>
  );
};

const BatchAddSubjectsModal: React.FC<{
  curriculum: CurriculumDetail;
  stageList: CurriculumStageItem[];
  defaultStageId?: string;
  onClose: () => void;
  onAdded: (count: number) => void;
}> = ({ curriculum, stageList, defaultStageId = '', onClose, onAdded }) => {
  const toast = useToast();
  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);

  const existingIds = useMemo(() => new Set(curriculum.subjects.map((s) => s.course_id)), [curriculum.subjects]);
  const availableCourses = useMemo(
    () => (coursesReq.data?.items || []).filter((c: Course) => !existingIds.has(c.id)),
    [coursesReq.data, existingIds]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [stageId, setStageId] = useState(defaultStageId);
  const [isMandatory, setIsMandatory] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!stageId && stageList.length > 0 && defaultStageId === '') {
      setStageId(stageList[0].id);
    }
  }, [stageId, stageList, defaultStageId]);

  const pickerItems = useMemo(
    () =>
      availableCourses.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        subtitle: c.department_name || 'Chưa phân đơn vị',
        meta: `${c.lessons_count} bài học`,
      })),
    [availableCourses]
  );

  const stageOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa gắn nhóm / giai đoạn' },
      ...stageList.map((st) => ({ value: st.id, code: st.code, label: st.title })),
    ],
    [stageList]
  );

  const handleConfirm = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    try {
      const stageIdx = stageList.findIndex((st) => st.id === stageId);
      const derivedSemester = stageIdx >= 0 ? Math.min(12, stageIdx + 1) : 1;

      for (const cid of selectedIds) {
        let periods = 30;
        let mins = 45;
        try {
          const prof = await masterApi.getCourseTrainingProfile(cid);
          mins = Math.max(15, Number(prof.course.minutes_per_period || 45));
          const classPeriods = Number(prof.course.theory_periods || 0) + Number(prof.course.practice_periods || 0);
          periods = classPeriods > 0 ? classPeriods : Number(prof.course.total_periods || 30);
        } catch {
          // fallback defaults
        }
        const hours = Math.round(((periods * mins) / 60) * 10) / 10;
        await masterApi.addCurriculumSubject(curriculum.id, {
          course_id: cid,
          stage_id: stageId || null,
          semester_order: derivedSemester,
          planned_periods: periods,
          planned_hours: hours,
          is_mandatory: isMandatory,
        });
      }
      onAdded(selectedIds.length);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể thêm môn vào khung', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  if (coursesReq.loading && !coursesReq.data) {
    return (
      <Modal title="Chọn môn học vào khung chương trình" onClose={onClose} width={760}>
        <Loading rows={4} />
      </Modal>
    );
  }

  if (!coursesReq.loading && availableCourses.length === 0) {
    return (
      <Modal title="Chọn môn học vào khung chương trình" onClose={onClose} width={520}>
        <EmptyState title="Không còn môn học khả dụng" text="Tất cả môn học hiện có đã nằm trong khung chương trình này." />
      </Modal>
    );
  }

  return (
    <TwoPanePickerModal
      title="Chọn môn học từ kho vào Khung chương trình"
      items={pickerItems}
      selectedIds={selectedIds}
      onChangeSelectedIds={setSelectedIds}
      onClose={onClose}
      onConfirm={handleConfirm}
      confirmLabel="Thêm vào khung"
      layout="row"
      searchPlaceholder="Tìm theo mã hoặc tên môn học..."
      emptyText="Không có môn học khớp với từ khóa."
      busy={busy}
      extraControls={
        <div className="t-form-grid">
          <Field label="Gán vào Nhóm / Giai đoạn" asDiv>
            <SearchableSelect
              value={stageId}
              onChange={setStageId}
              options={stageOptions}
              searchable={stageList.length > 5}
              placeholder="Chọn giai đoạn..."
              ariaLabel="Nhóm / Giai đoạn"
            />
          </Field>
          <Field label="Tính chất môn học" asDiv>
            <SegmentedControl
              ariaLabel="Tính chất môn học"
              value={isMandatory ? '1' : '0'}
              onChange={(v) => setIsMandatory(v === '1')}
              options={[
                { value: '1', label: 'Bắt buộc' },
                { value: '0', label: 'Tự chọn' },
              ]}
            />
          </Field>
        </div>
      }
    />
  );
};

const EditSubjectModal: React.FC<{
  curriculum: CurriculumDetail;
  stageList: CurriculumStageItem[];
  editingSubject: CurriculumSubjectItem;
  onClose: () => void;
  onSaved: () => void;
}> = ({ curriculum, stageList, editingSubject, onClose, onSaved }) => {
  const [stageId, setStageId] = useState<string>(editingSubject.stage_id || '');
  const [plannedPeriods, setPlannedPeriods] = useState(editingSubject.planned_periods ?? 30);
  const [minutesPerPeriod, setMinutesPerPeriod] = useState(45);
  const [isMandatory, setIsMandatory] = useState(editingSubject.is_mandatory);
  const [note, setNote] = useState(editingSubject.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    masterApi
      .getCourseTrainingProfile(editingSubject.course_id)
      .then((res) => {
        if (cancelled) return;
        const mins = Number(res.course.minutes_per_period || 45);
        setMinutesPerPeriod(mins > 0 ? mins : 45);
      })
      .catch(() => {
        if (!cancelled) setMinutesPerPeriod(45);
      });
    return () => {
      cancelled = true;
    };
  }, [editingSubject.course_id]);

  const computedHours = useMemo(
    () => Math.round(((Math.max(0, Number(plannedPeriods) || 0) * Math.max(1, minutesPerPeriod)) / 60) * 10) / 10,
    [plannedPeriods, minutesPerPeriod]
  );

  const stageOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Chưa gắn nhóm / giai đoạn' },
      ...stageList.map((st) => ({ value: st.id, code: st.code, label: st.title })),
    ],
    [stageList]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const stageIdx = stageList.findIndex((st) => st.id === stageId);
    const derivedSemester = stageIdx >= 0 ? Math.min(12, stageIdx + 1) : (editingSubject.semester_order || 1);
    try {
      await masterApi.updateCurriculumSubject(curriculum.id, editingSubject.id, {
        stage_id: stageId || null,
        semester_order: derivedSemester,
        planned_periods: Number(plannedPeriods) || 30,
        planned_hours: computedHours,
        is_mandatory: isMandatory,
        note: note.trim(),
      });
      onSaved();
    } catch (ex) {
      setErr(errMsg(ex));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Chỉnh sửa môn học trong khung chương trình"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="curr-edit-subj" loading={busy}>
            Lưu thay đổi
          </Btn>
        </>
      }
    >
      <form id="curr-edit-subj" className="t-form-grid" onSubmit={submit}>
        <Field label="Môn học" wide>
          <input
            className="t-input"
            value={`${editingSubject.course_code} — ${editingSubject.course_title}`}
            readOnly
            disabled
          />
        </Field>
        <Field label="Nhóm / Giai đoạn" asDiv>
          <SearchableSelect
            value={stageId}
            onChange={(val) => setStageId(val)}
            options={stageOptions}
            searchable={stageList.length > 5}
            placeholder="Chọn nhóm / giai đoạn..."
            ariaLabel="Nhóm / Giai đoạn"
          />
        </Field>
        <Field label="Loại môn học" asDiv>
          <SegmentedControl
            ariaLabel="Loại môn học"
            value={isMandatory ? '1' : '0'}
            onChange={(v) => setIsMandatory(v === '1')}
            options={[
              { value: '1', label: 'Bắt buộc' },
              { value: '0', label: 'Tự chọn' },
            ]}
          />
        </Field>
        <Field label="Số tiết dự kiến" hint={`${minutesPerPeriod} phút/tiết`}>
          <NumberInput
            min={1}
            max={500}
            className="t-input tabular-nums"
            value={plannedPeriods}
            onChange={(e) => setPlannedPeriods(Number(e.target.value))}
          />
        </Field>
        <Field label="Số giờ học (tự quy đổi)">
          <input
            type="text"
            className="t-input tabular-nums"
            value={`${computedHours} giờ`}
            readOnly
            disabled
            aria-label="Số giờ học (chỉ xem)"
          />
        </Field>
        <Field label="Ghi chú" wide>
          <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {err && <p className="t-field__error t-field--wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
};
