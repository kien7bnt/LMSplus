import React, { useEffect, useState } from 'react';
import {
  DeliveryMode,
  SessionPlanItem,
  masterApi,
} from '../../../api';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  Tone,
  UiSelect,
  errMsg,
  useAsync,
  useToast,
} from '../../../ui';
import { IconBolt, IconEdit, IconPlus, IconTrash } from '../../../components/Icons';
import { MultiSearchSelect } from '../../../components/SearchableSelect';

export const CurriculumSessionsTab: React.FC<{
  curriculumId: string;
  defaultCourseId?: string;
  onChanged: () => void;
}> = ({ curriculumId, defaultCourseId, onChanged }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.getCurriculumBlueprint(curriculumId), [curriculumId]);

  const [selectedCourseId, setSelectedCourseId] = useState(defaultCourseId || '');
  const [coursePlans, setCoursePlans] = useState<SessionPlanItem[]>([]);
  const [sessionModal, setSessionModal] = useState<{
    mode: 'create' | 'edit';
    index: number | null;
    title: string;
    periods_count: number;
    lesson_ids: string[];
    note: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedCourseTreeReq = useAsync(
    () => (selectedCourseId ? masterApi.getCourseTree(selectedCourseId) : Promise.resolve(null)),
    [selectedCourseId]
  );

  useEffect(() => {
    if (!req.data) return;
    const firstCourseId = selectedCourseId || defaultCourseId || req.data.subjects[0]?.course_id || '';
    if (firstCourseId !== selectedCourseId) {
      setSelectedCourseId(firstCourseId);
    }
    if (firstCourseId) {
      setCoursePlans(req.data.session_plans_by_course?.[firstCourseId] || []);
    }
  }, [req.data]);

  useEffect(() => {
    if (defaultCourseId) {
      setSelectedCourseId(defaultCourseId);
    }
  }, [defaultCourseId]);

  useEffect(() => {
    if (req.data && selectedCourseId) {
      setCoursePlans(req.data.session_plans_by_course?.[selectedCourseId] || []);
    }
  }, [selectedCourseId, req.data]);

  const autoSplitCourseInCurriculum = async () => {
    if (!selectedCourseId) return;
    setBusy(true);
    try {
      const r = await masterApi.autoGenerateCurriculumSessionPlan(curriculumId, selectedCourseId);
      setCoursePlans(r.items);
      toast({ tone: 'success', title: `Đã chia tự động ${r.items.length} buổi (1 buổi = 1 bài học)` });
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể chia buổi tự động', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const saveCoursePlansInCurriculum = async () => {
    if (!selectedCourseId) return;
    setBusy(true);
    try {
      const r = await masterApi.saveCurriculumSessionPlan(curriculumId, selectedCourseId, coursePlans);
      setCoursePlans(r.items);
      toast({ tone: 'success', title: 'Đã lưu phân bổ buổi học trong Khung chương trình' });
      req.reload();
      onChanged();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể lưu chia buổi', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  if (req.loading && !req.data) return <Loading rows={5} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  const data = req.data;
  const subjects = data.subjects || [];
  const deliveryMode: DeliveryMode = data.curriculum.delivery_mode || 'HYBRID';
  const effLifecycle = data.curriculum.lifecycle_status || 'DRAFT';
  const canManage = data.capabilities.can_manage && effLifecycle === 'DRAFT';

  const selectedSubject = subjects.find((s) => s.course_id === selectedCourseId) || null;
  const theoryPeriods = Number(selectedSubject?.theory_periods ?? 0);
  const practicePeriods = Number(selectedSubject?.practice_periods ?? 0);
  const selfStudyPeriods = Number(selectedSubject?.self_study_periods ?? 0);
  const minsPerPeriod = Math.max(15, Number(selectedSubject?.minutes_per_period || 45));
  const plannedTotal = Number(
    selectedSubject?.effective_periods ?? selectedSubject?.planned_periods ?? theoryPeriods + practicePeriods
  );
  const allocatedPeriods =
    Math.round(coursePlans.reduce((sum, sp) => sum + Number(sp.periods_count || 0), 0) * 10) / 10;
  const allocatedMinutes = coursePlans.reduce((sum, sp) => sum + Number(sp.duration_minutes || 0), 0);
  const diffPeriods = Math.round((allocatedPeriods - plannedTotal) * 10) / 10;

  const courseLessonCatalog: Array<{
    id: string;
    code: string;
    title: string;
    chapter_title: string;
    duration_minutes: number;
  }> = [];
  let chapterSeq = 0;
  for (const tp of selectedCourseTreeReq.data?.topics || []) {
    for (const ch of tp.chapters || []) {
      chapterSeq += 1;
      (ch.lessons || []).forEach((l, li) => {
        courseLessonCatalog.push({
          id: l.id,
          code: `Bài ${chapterSeq}.${li + 1}`,
          title: l.title,
          chapter_title: ch.title,
          duration_minutes: Number(l.duration_minutes || 0),
        });
      });
    }
  }

  const openCreateSessionModal = () => {
    const remaining = Math.max(0.5, Math.round((plannedTotal - allocatedPeriods) * 10) / 10);
    const defaultPeriods = plannedTotal > allocatedPeriods ? Math.min(remaining, 3) : 2;
    setSessionModal({
      mode: 'create',
      index: null,
      title: `Buổi ${coursePlans.length + 1}`,
      periods_count: defaultPeriods,
      lesson_ids: [],
      note: '',
    });
  };

  const openEditSessionModal = (sp: SessionPlanItem, idx: number) => {
    setSessionModal({
      mode: 'edit',
      index: idx,
      title: sp.title || '',
      periods_count: Number(sp.periods_count || 1),
      lesson_ids: Array.isArray(sp.lesson_ids) ? [...sp.lesson_ids] : [],
      note: sp.note || '',
    });
  };

  const submitSessionModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionModal) return;
    const cleanTitle = sessionModal.title.trim();
    const periods = Number(sessionModal.periods_count);
    if (!cleanTitle) {
      toast({ tone: 'error', title: 'Vui lòng nhập nội dung buổi học' });
      return;
    }
    if (!Number.isFinite(periods) || periods < 0.5) {
      toast({ tone: 'error', title: 'Số tiết phải lớn hơn hoặc bằng 0.5' });
      return;
    }
    const durationMinutes = Math.round(periods * minsPerPeriod);
    const resolvedLessons = sessionModal.lesson_ids.map((lid) => {
      const fromCatalog = courseLessonCatalog.find((l) => l.id === lid);
      if (fromCatalog) {
        return {
          id: fromCatalog.id,
          title: fromCatalog.title,
          duration_minutes: fromCatalog.duration_minutes,
          chapter_title: fromCatalog.chapter_title,
        };
      }
      const existing =
        sessionModal.index !== null ? coursePlans[sessionModal.index]?.lessons?.find((l) => l.id === lid) : null;
      return existing || { id: lid, title: lid, duration_minutes: 0, chapter_title: '' };
    });

    if (sessionModal.mode === 'create') {
      const newItem: SessionPlanItem = {
        id: `sp_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        session_order: coursePlans.length + 1,
        title: cleanTitle,
        periods_count: periods,
        duration_minutes: durationMinutes,
        delivery_mode: deliveryMode,
        required_room_type: selectedSubject?.required_room_type || 'THEORY_ROOM',
        lesson_ids: [...sessionModal.lesson_ids],
        lessons: resolvedLessons,
        note: sessionModal.note.trim(),
      };
      setCoursePlans([...coursePlans, newItem]);
      toast({
        tone: 'info',
        title: 'Đã thêm buổi học thủ công',
        detail: 'Nhấn "Lưu chia buổi" để lưu thay đổi vào khung chương trình.',
      });
    } else if (sessionModal.index !== null && coursePlans[sessionModal.index]) {
      const next = [...coursePlans];
      next[sessionModal.index] = {
        ...next[sessionModal.index],
        title: cleanTitle,
        periods_count: periods,
        duration_minutes: durationMinutes,
        lesson_ids: [...sessionModal.lesson_ids],
        lessons: resolvedLessons,
        note: sessionModal.note.trim(),
      };
      setCoursePlans(next);
      toast({
        tone: 'info',
        title: `Đã cập nhật Buổi ${sessionModal.index + 1}`,
        detail: 'Nhấn "Lưu chia buổi" để lưu thay đổi vào khung chương trình.',
      });
    }
    setSessionModal(null);
  };

  return (
    <>
      <Card
        title="Chia buổi học theo từng môn trong Khung (Mặc định 1 buổi = 1 bài học)"
        actions={
          canManage &&
          selectedCourseId && (
            <div className="t-actions">
              <Btn small onClick={openCreateSessionModal}>
                <IconPlus size={14} /> Tạo buổi thủ công
              </Btn>
              <Btn small loading={busy} onClick={autoSplitCourseInCurriculum}>
                <IconBolt size={14} /> Chia sẵn 1 buổi = 1 bài
              </Btn>
              <Btn small variant="primary" loading={busy} onClick={saveCoursePlansInCurriculum}>
                Lưu chia buổi
              </Btn>
            </div>
          )
        }
      >
        {subjects.length === 0 ? (
          <EmptyState title="Khung chương trình chưa có môn học nào để chia buổi" />
        ) : (
          <>
            <div className="t-toolbar" style={{ marginBottom: 16 }}>
              <Field label="Chọn môn học trong khung">
                <UiSelect
                  className="t-input"
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                >
                  {subjects.map((s) => (
                    <option key={s.course_id} value={s.course_id}>
                      {s.course_code} - {s.course_title}
                    </option>
                  ))}
                </UiSelect>
              </Field>
            </div>

            {selectedSubject && (
              <div className="t-stats" style={{ marginBottom: 16 }}>
                <div className="t-stat">
                  <span className="t-stat__label">Lý thuyết dự kiến</span>
                  <strong className="t-stat__value tabular-nums">{theoryPeriods} tiết</strong>
                  <span className="t-stat__hint tabular-nums">
                    {Math.round(((theoryPeriods * minsPerPeriod) / 60) * 10) / 10} giờ ({minsPerPeriod} phút/tiết)
                  </span>
                </div>
                <div className="t-stat">
                  <span className="t-stat__label">Thực hành dự kiến</span>
                  <strong className="t-stat__value tabular-nums">{practicePeriods} tiết</strong>
                  <span className="t-stat__hint tabular-nums">
                    {Math.round(((practicePeriods * minsPerPeriod) / 60) * 10) / 10} giờ
                  </span>
                </div>
                <div className="t-stat">
                  <span className="t-stat__label">Tổng tiết dự kiến của môn</span>
                  <strong className="t-stat__value tabular-nums">{plannedTotal} tiết</strong>
                  <span className="t-stat__hint tabular-nums">
                    LT {theoryPeriods} + TH {practicePeriods}
                    {selfStudyPeriods > 0 ? ` · Tự học ${selfStudyPeriods}` : ''}
                  </span>
                </div>
                <div className="t-stat">
                  <span className="t-stat__label">Thực tế đã chia / Dự kiến</span>
                  <strong className="t-stat__value tabular-nums">
                    {allocatedPeriods} / {plannedTotal} tiết
                  </strong>
                  <span className="t-stat__hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="tabular-nums">
                      {coursePlans.length} buổi · {allocatedMinutes} phút
                    </span>
                    {coursePlans.length > 0 && (
                      <Tone tone={diffPeriods === 0 ? 'success' : 'warning'}>
                        {diffPeriods === 0
                          ? 'Khớp dự kiến'
                          : diffPeriods < 0
                            ? `Thiếu ${Math.abs(diffPeriods)} tiết`
                            : `Vượt ${diffPeriods} tiết`}
                      </Tone>
                    )}
                  </span>
                </div>
              </div>
            )}

            {coursePlans.length === 0 ? (
              <EmptyState
                title="Môn học này chưa có cấu hình chia buổi riêng trong khung"
                text="Nhấn 'Tạo buổi thủ công' để tự chia buổi học hoặc 'Chia sẵn 1 buổi = 1 bài' để sinh tự động từ đề cương môn học."
              />
            ) : (
              <div className="t-table-wrap">
                <table
                  className="t-table t-course-table t-sub-compact"
                  style={{ tableLayout: 'fixed', width: '100%', minWidth: 900 }}
                >
                  <colgroup>
                    <col style={{ width: '10%' }} />
                    <col style={{ width: canManage ? '30%' : '35%' }} />
                    <col style={{ width: '10%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: canManage ? '28%' : '32%' }} />
                    {canManage && <col style={{ width: '9%' }} />}
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Buổi</th>
                      <th>Nội dung buổi học</th>
                      <th className="num">Số tiết</th>
                      <th className="num">Thời lượng (phút)</th>
                      <th>Bài học liên kết</th>
                      {canManage && <th className="t-actions-col">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {coursePlans.map((sp, idx) => (
                      <tr key={sp.id || idx}>
                        <td className="tabular-nums" style={{ fontWeight: 600 }}>
                          Buổi {idx + 1}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{sp.title}</div>
                          {sp.note && <div className="t-small t-muted">{sp.note}</div>}
                        </td>
                        <td className="num tabular-nums">{sp.periods_count}</td>
                        <td className="num tabular-nums">{sp.duration_minutes}</td>
                        <td>
                          {(sp.lessons || []).length > 0 ? (
                            sp.lessons.map((l) => l.title).join(' + ')
                          ) : (sp.lesson_ids || []).length > 0 ? (
                            `${sp.lesson_ids.length} bài học`
                          ) : (
                            <span className="t-muted">—</span>
                          )}
                        </td>
                        {canManage && (
                          <td className="t-actions-col">
                            <div className="t-course-row-actions">
                              <button
                                type="button"
                                className="t-icon-action"
                                onClick={() => openEditSessionModal(sp, idx)}
                                aria-label={`Sửa buổi ${idx + 1}: ${sp.title}`}
                                title="Chỉnh sửa buổi học"
                              >
                                <IconEdit size={15} />
                              </button>
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--danger"
                                onClick={() => setCoursePlans(coursePlans.filter((_, i) => i !== idx))}
                                aria-label={`Xóa buổi ${idx + 1}: ${sp.title}`}
                                title="Xóa buổi học"
                              >
                                <IconTrash size={15} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}>
                        <strong>Tổng cộng ({coursePlans.length} buổi)</strong>
                      </td>
                      <td className="num tabular-nums">
                        <strong>
                          {allocatedPeriods} / {plannedTotal} tiết
                        </strong>
                      </td>
                      <td className="num tabular-nums">
                        <strong>{allocatedMinutes} phút</strong>
                      </td>
                      <td colSpan={canManage ? 2 : 1}>
                        <Tone tone={diffPeriods === 0 ? 'success' : 'warning'}>
                          {diffPeriods === 0
                            ? 'Khớp tổng số tiết dự kiến'
                            : diffPeriods < 0
                              ? `Còn thiếu ${Math.abs(diffPeriods)} tiết so với dự kiến`
                              : `Vượt ${diffPeriods} tiết so với dự kiến`}
                        </Tone>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </Card>

      {sessionModal && (
        <Modal
          title={sessionModal.mode === 'create' ? 'Tạo buổi học thủ công' : `Chỉnh sửa Buổi ${(sessionModal.index ?? 0) + 1}`}
          onClose={() => setSessionModal(null)}
          width={560}
        >
          <form onSubmit={submitSessionModal} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Field label="Nội dung buổi học" required>
              <input
                className="t-input"
                value={sessionModal.title}
                onChange={(e) => setSessionModal((prev) => (prev ? { ...prev, title: e.target.value } : null))}
                placeholder="VD: Buổi 1 — Tổng quan HTML5 & thực hành tạo trang"
                maxLength={200}
                autoFocus
                required
              />
            </Field>
            <div className="t-form-grid">
              <Field label="Số tiết" required>
                <NumberInput
                  className="t-input tabular-nums"
                  step="0.5"
                  min={0.5}
                  max={20}
                  value={sessionModal.periods_count}
                  onChange={(e) =>
                    setSessionModal((prev) => (prev ? { ...prev, periods_count: Number(e.target.value) } : null))
                  }
                  required
                />
              </Field>
              <Field label="Thời lượng quy đổi">
                <div
                  className="t-input tabular-nums"
                  style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-surface-subtle)', color: 'var(--text-secondary)' }}
                >
                  {Math.round((Number(sessionModal.periods_count) || 0) * minsPerPeriod)} phút ({minsPerPeriod} phút/tiết)
                </div>
              </Field>
            </div>
            <Field label="Bài học liên kết (tùy chọn)">
              <MultiSearchSelect
                values={sessionModal.lesson_ids}
                onChange={(vals) => setSessionModal((prev) => (prev ? { ...prev, lesson_ids: vals } : null))}
                options={courseLessonCatalog.map((l) => ({
                  value: l.id,
                  code: l.code,
                  label: l.title,
                  sublabel: l.chapter_title,
                }))}
                placeholder={
                  courseLessonCatalog.length > 0
                    ? 'Chọn một hoặc nhiều bài học gắn vào buổi...'
                    : 'Môn học chưa có bài học trong đề cương'
                }
              />
            </Field>
            <Field label="Ghi chú buổi học (tùy chọn)">
              <textarea
                className="t-input"
                rows={2}
                value={sessionModal.note}
                onChange={(e) => setSessionModal((prev) => (prev ? { ...prev, note: e.target.value } : null))}
                placeholder="VD: Thực hành tại phòng máy, chuẩn bị sẵn môi trường VS Code..."
                maxLength={500}
              />
            </Field>
            <div className="t-modal-foot">
              <Btn type="button" variant="ghost" onClick={() => setSessionModal(null)}>
                Hủy
              </Btn>
              <Btn type="submit" variant="primary">
                {sessionModal.mode === 'create' ? 'Thêm buổi học' : 'Lưu thay đổi'}
              </Btn>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};
