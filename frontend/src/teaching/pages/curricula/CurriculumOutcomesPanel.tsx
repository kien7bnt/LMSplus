import React, { useMemo, useState } from 'react';
import { ProgramOutcomeItem, masterApi } from '../../api';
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
  UiSelect,
  errMsg,
  useAsync,
  useToast,
} from '../../ui';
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
} from '../../components/Icons';
import { formatOutcomeCode, formatOutcomeLabel } from '../../components/OutcomeHelpers';

export const CurriculumOutcomesPanel: React.FC<{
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

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setAggRule('ALL');
    setIsRequired(true);
    setGroupId('');
    setDescription('');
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
            <table className="t-table t-sub-compact t-table--outcomes">
              <thead>
                <tr>
                  <th style={{ width: 68 }}>Mã</th>
                  <th>Chuẩn đầu ra chương trình</th>
                  <th style={{ width: 128 }}>Điều kiện đạt</th>
                  <th>Chuẩn đầu ra môn học liên kết</th>
                  <th className="center" style={{ width: 84 }}>Bắt buộc</th>
                  <th style={{ width: 118 }}>Trạng thái</th>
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

      {/* Modal Thêm / Sửa & Liên kết Chuẩn đầu ra môn học dạng nhóm mở rộng + checkbox (§5.3) */}
      {formOpen && (
        <Modal
          title={editing ? `Cập nhật ${editing.code}` : 'Thêm chuẩn đầu ra chương trình'}
          onClose={() => setFormOpen(false)}
          width={720}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>Hủy</Btn>
              <Btn type="submit" form="program-outcome-form" variant="primary" loading={saving}>
                {editing ? 'Lưu thay đổi' : 'Lưu chuẩn đầu ra'}
              </Btn>
            </>
          }
        >
          <form id="program-outcome-form" onSubmit={submitForm} className="t-form-stack">
            <Field label="Tên chuẩn đầu ra chương trình *" required>
              <input
                className="t-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Giao tiếp thành thạo trong các tình huống công việc hằng ngày"
                autoFocus
              />
            </Field>

            <div className="t-grid-2">
              <Field label="Điều kiện đạt *">
                <UiSelect
                  className="t-input"
                  value={aggRule}
                  onChange={(e) => setAggRule(e.target.value as 'ALL' | 'ANY')}
                >
                  <option value="ALL">Đạt tất cả chuẩn đầu ra đã chọn</option>
                  <option value="ANY">Đạt ít nhất một chuẩn đầu ra đã chọn</option>
                </UiSelect>
              </Field>
              <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}>
                  <input
                    type="checkbox"
                    checked={isRequired}
                    onChange={(e) => setIsRequired(e.target.checked)}
                  />
                  <span>Bắt buộc đạt chuẩn đầu ra này</span>
                </label>
              </div>
            </div>

            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13, color: 'var(--text-secondary)' }}>
                Thông tin bổ sung (không bắt buộc)
              </summary>
              <div className="t-form-stack" style={{ marginTop: 10 }}>
                <Field label="Nhóm chuẩn đầu ra">
                  <UiSelect className="t-input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                    <option value="">-- Không chọn nhóm --</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </UiSelect>
                </Field>
                <Field label="Mô tả chi tiết">
                  <textarea
                    className="t-input"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Mô tả chi tiết năng lực sau chương trình…"
                  />
                </Field>
              </div>
            </details>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <strong>Chuẩn đầu ra môn học làm căn cứ đánh giá</strong>
                <Tone tone="info">
                  <span className="tabular-nums">Đã chọn {linkedCoIds.size} chuẩn đầu ra</span>
                </Tone>
              </div>

              <div style={{ marginBottom: 10 }}>
                <SearchInput
                  value={courseSearch}
                  onChange={setCourseSearch}
                  placeholder="Tìm theo tên môn học hoặc tên chuẩn đầu ra…"
                />
              </div>

              {subjects.length === 0 ? (
                <p className="t-sub">Khung chương trình chưa có môn học nào.</p>
              ) : filteredSubjects.length === 0 ? (
                <p className="t-sub">Không tìm thấy môn học hoặc chuẩn đầu ra phù hợp.</p>
              ) : (
                <div style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {filteredSubjects.map((sub) => {
                    const isExpanded = expandedCourses.has(sub.course_id);
                    const activeSubOutcomes = sub.outcomes.filter((o) => o.status === 'ACTIVE' || linkedCoIds.has(o.id));
                    const activeIds = activeSubOutcomes.map((o) => o.id);
                    const allSelected = activeIds.length > 0 && activeIds.every((id) => linkedCoIds.has(id));
                    const selectedInCourse = activeIds.filter((id) => linkedCoIds.has(id)).length;

                    return (
                      <div
                        key={sub.course_id}
                        style={{
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '8px 12px',
                            background: 'var(--bg-surface-subtle)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => toggleExpandCourse(sub.course_id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              fontSize: 13,
                            }}
                          >
                            {isExpanded ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                            <span className="t-code-plain tabular-nums">{sub.course_code}</span>
                            <span>{sub.course_title}</span>
                          </button>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                              {selectedInCourse}/{activeIds.length}
                            </span>
                            {activeIds.length > 0 && (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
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
                          <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {activeSubOutcomes.length === 0 ? (
                              <span className="t-sub" style={{ margin: 0 }}>Môn học này chưa khai báo chuẩn đầu ra.</span>
                            ) : (
                              activeSubOutcomes.map((o) => {
                                const checked = linkedCoIds.has(o.id);
                                return (
                                  <label
                                    key={o.id}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      fontSize: 13,
                                      cursor: 'pointer',
                                      padding: '4px 6px',
                                      borderRadius: 'var(--radius-sm)',
                                      background: checked ? 'var(--bg-surface-subtle)' : 'transparent',
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleCourseOutcome(o.id)}
                                    />
                                    <span className="t-code-plain tabular-nums">{formatOutcomeCode(o.code)}</span>
                                    <span style={{ flex: 1 }}>{formatOutcomeLabel(o.name)}</span>
                                    <span className="t-sub" style={{ margin: 0, fontSize: 12 }}>
                                      {o.eval_method === 'SCORE'
                                        ? `Điểm >= ${o.pass_threshold_pct ?? 70}%`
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
