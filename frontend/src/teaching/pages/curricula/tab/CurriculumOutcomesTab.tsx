import React, { useMemo, useState } from 'react';
import { ProgramOutcomeItem, masterApi } from '../../../api';
import {
  Btn,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  MandatoryMark,
  Modal,
  SearchInput,
  Tone,
  errMsg,
  useAsync,
  useToast,
} from '../../../ui';
import {
  IconArrowDown,
  IconArrowUp,
  IconBan,
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconPlus,
  IconRestore,
  IconTrash,
} from '../../../components/Icons';
import { formatOutcomeCode, formatOutcomeLabel } from '../../../components/OutcomeHelpers';
import { SearchableSelect, SelectOption } from '../../../components/SearchableSelect';

const AGG_RULE_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Đạt tất cả chuẩn đầu ra đã chọn' },
  { value: 'ANY', label: 'Đạt ít nhất một chuẩn đầu ra đã chọn' },
];

export const CurriculumOutcomesTab: React.FC<{
  curriculumId: string;
  versionId?: string;
  onChanged?: () => void;
}> = ({ curriculumId, versionId, onChanged }) => {
  const toast = useToast();
  const req = useAsync(() => masterApi.listCurriculumOutcomes(curriculumId, versionId), [curriculumId, versionId]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProgramOutcomeItem | null>(null);
  const [name, setName] = useState('');
  const [aggRule, setAggRule] = useState<'ALL' | 'ANY'>('ALL');
  const [isRequired, setIsRequired] = useState(true);
  const [groupId, setGroupId] = useState('');
  const [description, setDescription] = useState('');
  const [showDescription, setShowDescription] = useState(false);
  const [linkedCoIds, setLinkedCoIds] = useState<Set<string>>(new Set());
  const [courseSearch, setCourseSearch] = useState('');
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProgramOutcomeItem | null>(null);

  const items = req.data?.program_outcomes || [];
  const groups = req.data?.groups || [];
  const subjects = req.data?.subjects_with_outcomes || [];
  const canManage = req.data?.can_manage ?? false;

  const groupOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Không chọn nhóm' },
      ...groups.map((g) => ({ value: g.id, label: g.name })),
    ],
    [groups]
  );

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setAggRule('ALL');
    setIsRequired(true);
    setGroupId('');
    setDescription('');
    setShowDescription(false);
    setLinkedCoIds(new Set());
    setCourseSearch('');
    setExpandedCourses(new Set(subjects.map((s) => s.course_id)));
    setFormOpen(true);
  };

  const openEditModal = (po: ProgramOutcomeItem) => {
    setEditing(po);
    setName(po.name || po.title || '');
    setAggRule((po.aggregation_rule || 'ALL') as 'ALL' | 'ANY');
    setIsRequired(po.is_required !== false);
    setGroupId(po.group_id || '');
    setDescription(po.description || '');
    setShowDescription(Boolean(po.description?.trim()));
    setLinkedCoIds(new Set(po.linked_course_outcome_ids || []));
    setCourseSearch('');
    setExpandedCourses(new Set(subjects.map((s) => s.course_id)));
    setFormOpen(true);
  };

  const filteredSubjects = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return subjects;
    return subjects
      .map((sub) => {
        const courseMatch =
          sub.course_code.toLowerCase().includes(q) || sub.course_title.toLowerCase().includes(q);
        const matchedOutcomes = (sub.outcomes || []).filter(
          (o) => courseMatch || o.code.toLowerCase().includes(q) || o.name.toLowerCase().includes(q)
        );
        if (!courseMatch && matchedOutcomes.length === 0) return null;
        return { ...sub, outcomes: courseMatch ? sub.outcomes : matchedOutcomes };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [subjects, courseSearch]);

  const toggleCourseOutcome = (coId: string) => {
    setLinkedCoIds((prev) => {
      const next = new Set(prev);
      if (next.has(coId)) next.delete(coId);
      else next.add(coId);
      return next;
    });
  };

  const toggleAllCourse = (outcomeIds: string[], selectAll: boolean) => {
    setLinkedCoIds((prev) => {
      const next = new Set(prev);
      for (const id of outcomeIds) {
        if (selectAll) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const toggleExpandCourse = (courseId: string) => {
    setExpandedCourses((prev) => {
      const next = new Set(prev);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên chuẩn đầu ra chương trình' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        description: description.trim(),
        group_id: groupId || null,
        aggregation_rule: aggRule,
        is_required: isRequired,
        linked_course_outcome_ids: [...linkedCoIds],
      };
      if (editing) {
        await masterApi.updateProgramOutcome(editing.id, payload);
        toast({ tone: 'success', title: `Đã cập nhật chuẩn đầu ra ${editing.code}` });
      } else {
        const created = await masterApi.createProgramOutcome(curriculumId, payload);
        toast({ tone: 'success', title: `Đã thêm chuẩn đầu ra chương trình ${created.code}` });
      }
      setFormOpen(false);
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không lưu được chuẩn đầu ra chương trình', detail: errMsg(err) });
    } finally {
      setSaving(false);
    }
  };

  const moveItem = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const nextOrder = [...items];
    [nextOrder[idx], nextOrder[target]] = [nextOrder[target], nextOrder[idx]];
    setBusyId(items[idx].id);
    try {
      await masterApi.reorderProgramOutcomes(curriculumId, nextOrder.map((x) => x.id));
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không đổi được thứ tự', detail: errMsg(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (po: ProgramOutcomeItem) => {
    const nextStatus = po.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusyId(po.id);
    try {
      await masterApi.updateProgramOutcome(po.id, { status: nextStatus });
      toast({ tone: 'success', title: nextStatus === 'INACTIVE' ? `Đã ngừng sử dụng ${po.code}` : `Đã mở lại ${po.code}` });
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không đổi được trạng thái', detail: errMsg(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await masterApi.deleteProgramOutcome(deleteTarget.id);
      toast({ tone: 'success', title: `Đã xóa chuẩn đầu ra ${deleteTarget.code}` });
      setDeleteTarget(null);
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể xóa chuẩn đầu ra', detail: errMsg(err) });
    } finally {
      setBusyId(null);
    }
  };

  if (req.loading) return <Loading label="Đang tải chuẩn đầu ra chương trình…" rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card
        title={`Chuẩn đầu ra chương trình (${items.length})`}
        actions={
          canManage && (
            <Btn small variant="primary" onClick={openCreateModal} icon={<IconPlus size={14} />}>
              Thêm chuẩn đầu ra chương trình
            </Btn>
          )
        }
        padded={false}
      >
        {items.length === 0 ? (
          <div style={{ padding: 24 }}>
            <EmptyState
              title="Khung chương trình chưa khai báo chuẩn đầu ra"
              text="Khai báo chuẩn đầu ra chương trình và chọn chuẩn đầu ra từ các môn học thuộc khung để tự động tổng hợp kết quả khóa học."
              action={
                canManage ? (
                  <Btn variant="primary" onClick={openCreateModal} icon={<IconPlus size={15} />}>
                    Thêm chuẩn đầu ra chương trình
                  </Btn>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="t-table-wrap">
            <table
              className="t-table t-course-table t-sub-compact t-table--outcomes"
              style={{ tableLayout: 'fixed', width: '100%', minWidth: 960 }}
            >
              <colgroup>
                <col style={{ width: '8%' }} />
                <col style={{ width: canManage ? '26%' : '32%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: canManage ? '22%' : '26%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '12%' }} />
                {canManage && <col style={{ width: '11%' }} />}
              </colgroup>
              <thead>
                <tr>
                  <th className="t-code-col">Mã</th>
                  <th>Chuẩn đầu ra chương trình</th>
                  <th>Điều kiện đạt</th>
                  <th>Chuẩn đầu ra môn học liên kết</th>
                  <th className="center">Bắt buộc</th>
                  <th>Trạng thái</th>
                  {canManage && <th className="t-actions-col">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((po, idx) => (
                  <tr key={po.id} style={{ opacity: po.status === 'INACTIVE' ? 0.65 : 1 }}>
                    <td>
                      <span className="t-code-plain tabular-nums">{formatOutcomeCode(po.code)}</span>
                    </td>
                    <td style={{ minWidth: 180 }}>
                      <strong style={{ display: 'block' }}>{formatOutcomeLabel(po.name)}</strong>
                      {(po.group_name || po.description) && (
                        <div className="t-sub" style={{ margin: '2px 0 0' }}>
                          {po.group_name || ''}
                          {po.group_name && po.description ? ' · ' : ''}
                          {po.description}
                        </div>
                      )}
                      {po.is_legacy_unconfigured && (
                        <div style={{ marginTop: 4 }}>
                          <Tone tone="warning">Dữ liệu cũ chưa cấu hình điều kiện tổng hợp</Tone>
                        </div>
                      )}
                    </td>
                    <td>
                      {po.aggregation_rule === 'ALL'
                        ? 'Đạt tất cả'
                        : po.aggregation_rule === 'ANY'
                          ? 'Đạt ít nhất một'
                          : 'Chưa cấu hình'}
                    </td>
                    <td style={{ minWidth: 165 }}>
                      {po.linked_course_outcomes.length === 0 ? (
                        <span className="t-sub">Chưa liên kết môn học</span>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {po.linked_course_outcomes.map((l) => (
                            <span
                              key={l.course_outcome_id}
                              style={{
                                fontSize: 12,
                                padding: '2px 7px',
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--border-subtle)',
                                background: 'var(--bg-surface-subtle)',
                              }}
                              title={`${l.course_title}: ${formatOutcomeLabel(l.course_outcome_name)}`}
                            >
                              {l.course_code}.{formatOutcomeCode(l.course_outcome_code)}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="center" style={{ fontSize: 13 }}>
                      <MandatoryMark value={po.is_required} />
                    </td>
                    <td>
                      <Tone tone={po.status === 'ACTIVE' ? 'success' : 'muted'}>
                        {po.status === 'ACTIVE' ? 'Đang sử dụng' : 'Ngừng sử dụng'}
                      </Tone>
                    </td>
                    {canManage && (
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            disabled={idx === 0 || busyId === po.id}
                            onClick={() => moveItem(idx, -1)}
                            aria-label={`Chuyển lên ${formatOutcomeCode(po.code)}`}
                            title="Chuyển lên"
                          >
                            <IconArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action"
                            disabled={idx === items.length - 1 || busyId === po.id}
                            onClick={() => moveItem(idx, 1)}
                            aria-label={`Chuyển xuống ${formatOutcomeCode(po.code)}`}
                            title="Chuyển xuống"
                          >
                            <IconArrowDown size={15} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => openEditModal(po)}
                            aria-label={`Chỉnh sửa ${formatOutcomeCode(po.code)}`}
                            title="Chỉnh sửa chuẩn đầu ra"
                          >
                            <IconEdit size={15} />
                          </button>
                          <button
                            type="button"
                            className={po.status === 'ACTIVE' ? 't-icon-action t-icon-action--warning' : 't-icon-action t-icon-action--success'}
                            disabled={busyId === po.id}
                            onClick={() => handleToggleStatus(po)}
                            aria-label={po.status === 'ACTIVE' ? `Ngừng sử dụng ${formatOutcomeCode(po.code)}` : `Mở lại ${formatOutcomeCode(po.code)}`}
                            title={po.status === 'ACTIVE' ? 'Ngừng sử dụng' : 'Mở lại / Kích hoạt'}
                          >
                            {po.status === 'ACTIVE' ? <IconBan size={15} /> : <IconRestore size={15} />}
                          </button>
                          {po.can_hard_delete && (
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              onClick={() => setDeleteTarget(po)}
                              aria-label={`Xóa ${formatOutcomeCode(po.code)}`}
                              title="Xóa chuẩn đầu ra"
                            >
                              <IconTrash size={15} />
                            </button>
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

      {formOpen && (
        <Modal
          title={editing ? `Cập nhật ${formatOutcomeCode(editing.code)}` : 'Thêm chuẩn đầu ra chương trình'}
          onClose={() => setFormOpen(false)}
          width={680}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>
                Hủy
              </Btn>
              <Btn type="submit" form="program-outcome-form" variant="primary" loading={saving}>
                {editing ? 'Lưu thay đổi' : 'Lưu chuẩn đầu ra'}
              </Btn>
            </>
          }
        >
          <form id="program-outcome-form" onSubmit={submitForm} className="cpo-form">
            <div className="t-form-grid">
              <Field label="Tên chuẩn đầu ra chương trình" required wide>
                <input
                  className="t-input t-input--sm"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Giao tiếp thành thạo trong các tình huống công việc hằng ngày"
                  autoFocus
                />
              </Field>

              <Field label="Điều kiện đạt" required asDiv>
                <SearchableSelect
                  size="sm"
                  searchable={false}
                  value={aggRule}
                  onChange={(val) => setAggRule(val as 'ALL' | 'ANY')}
                  options={AGG_RULE_OPTIONS}
                  ariaLabel="Điều kiện đạt chuẩn đầu ra"
                />
              </Field>

              <Field label="Nhóm chuẩn đầu ra" asDiv>
                <SearchableSelect
                  size="sm"
                  searchable={groups.length > 5}
                  value={groupId}
                  onChange={setGroupId}
                  options={groupOptions}
                  placeholder="Không chọn nhóm"
                  searchPlaceholder="Tìm nhóm chuẩn đầu ra..."
                  ariaLabel="Nhóm chuẩn đầu ra"
                />
              </Field>
            </div>

            <div className="cpo-meta-row">
              <label className="t-checkbox">
                <input
                  type="checkbox"
                  className="t-checkbox__input"
                  checked={isRequired}
                  onChange={(e) => setIsRequired(e.target.checked)}
                />
                <span className="t-checkbox__label">Bắt buộc đạt chuẩn đầu ra này</span>
              </label>

              <button
                type="button"
                className="cpo-desc-toggle"
                aria-expanded={showDescription}
                onClick={() => setShowDescription((v) => !v)}
              >
                {showDescription ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                <span>{showDescription ? 'Ẩn mô tả chi tiết' : 'Thêm mô tả chi tiết'}</span>
              </button>
            </div>

            {showDescription && (
              <Field label="Mô tả chi tiết">
                <textarea
                  className="t-input"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mô tả chi tiết năng lực sau chương trình…"
                />
              </Field>
            )}

            <div className="cpo-picker">
              <div className="cpo-picker__head">
                <div className="cpo-picker__title-group">
                  <strong className="cpo-picker__title">Chuẩn đầu ra môn học làm căn cứ đánh giá</strong>
                  <Tone tone="info">
                    <span className="tabular-nums">Đã chọn {linkedCoIds.size}</span>
                  </Tone>
                </div>

                {filteredSubjects.length > 1 && (
                  <div className="cpo-picker__quick">
                    <Btn
                      small
                      variant="ghost"
                      type="button"
                      onClick={() => setExpandedCourses(new Set(filteredSubjects.map((s) => s.course_id)))}
                    >
                      Mở hết
                    </Btn>
                    <Btn
                      small
                      variant="ghost"
                      type="button"
                      onClick={() => setExpandedCourses(new Set())}
                    >
                      Gập hết
                    </Btn>
                  </div>
                )}
              </div>

              <div className="cpo-picker__search">
                <SearchInput
                  value={courseSearch}
                  onChange={setCourseSearch}
                  placeholder="Tìm theo mã, tên môn học hoặc chuẩn đầu ra…"
                />
              </div>

              {subjects.length === 0 ? (
                <p className="t-sub" style={{ margin: 0 }}>Khung chương trình chưa có môn học nào.</p>
              ) : filteredSubjects.length === 0 ? (
                <p className="t-sub" style={{ margin: 0 }}>Không tìm thấy môn học hoặc chuẩn đầu ra phù hợp.</p>
              ) : (
                <div className="cpo-course-list">
                  {filteredSubjects.map((sub) => {
                    const isExpanded = expandedCourses.has(sub.course_id);
                    const activeSubOutcomes = sub.outcomes.filter((o) => o.status === 'ACTIVE' || linkedCoIds.has(o.id));
                    const activeIds = activeSubOutcomes.map((o) => o.id);
                    const allSelected = activeIds.length > 0 && activeIds.every((id) => linkedCoIds.has(id));
                    const selectedInCourse = activeIds.filter((id) => linkedCoIds.has(id)).length;

                    return (
                      <div key={sub.course_id} className="cpo-course-card">
                        <div className="cpo-course-card__head">
                          <button
                            type="button"
                            className="cpo-course-card__toggle"
                            onClick={() => toggleExpandCourse(sub.course_id)}
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                            <span className="t-code-plain tabular-nums">{sub.course_code}</span>
                            <span className="cpo-course-card__name" title={sub.course_title}>
                              {sub.course_title}
                            </span>
                          </button>

                          <div className="cpo-course-card__meta">
                            <span className="cpo-course-card__count tabular-nums">
                              {selectedInCourse}/{activeIds.length}
                            </span>
                            {activeIds.length > 0 && (
                              <label className="cpo-course-card__all">
                                <input
                                  type="checkbox"
                                  checked={allSelected}
                                  onChange={(e) => toggleAllCourse(activeIds, e.target.checked)}
                                />
                                <span>Chọn cả môn</span>
                              </label>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="cpo-course-card__body">
                            {activeSubOutcomes.length === 0 ? (
                              <span className="t-sub" style={{ margin: '2px 6px' }}>
                                Môn học này chưa khai báo chuẩn đầu ra.
                              </span>
                            ) : (
                              activeSubOutcomes.map((o) => {
                                const checked = linkedCoIds.has(o.id);
                                return (
                                  <label
                                    key={o.id}
                                    className={`cpo-outcome-row${checked ? ' is-selected' : ''}`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleCourseOutcome(o.id)}
                                    />
                                    <span className="t-code-plain tabular-nums">{formatOutcomeCode(o.code)}</span>
                                    <span className="cpo-outcome-row__text">{formatOutcomeLabel(o.name)}</span>
                                    <span className="cpo-outcome-row__method tabular-nums">
                                      {o.eval_method === 'SCORE'
                                        ? `Điểm ≥ ${o.pass_threshold_pct ?? 70}%`
                                        : o.eval_method === 'INSTRUCTOR'
                                          ? 'GV đánh giá'
                                          : 'Chưa cấu hình'}
                                    </span>
                                  </label>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa chuẩn đầu ra chương trình ${deleteTarget.code}?`}
          message={`Chuẩn đầu ra "${deleteTarget.name}" sẽ bị xóa khỏi khung chương trình.`}
          confirmLabel={busyId === deleteTarget.id ? 'Đang xóa…' : 'Xóa chuẩn đầu ra'}
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
};
