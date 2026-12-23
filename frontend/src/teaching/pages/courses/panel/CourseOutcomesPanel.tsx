import React, { useMemo, useState } from 'react';
import {
  AssessmentSourceCandidate,
  CourseOutcomeItem,
  OutcomeSourceType,
  masterApi,
} from '../../../api';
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
} from '../../../ui';
import {
  IconArrowDown,
  IconArrowUp,
  IconBan,
  IconCopy,
  IconEdit,
  IconEye,
  IconPlus,
  IconRestore,
  IconSortOrder,
  IconTrash,
} from '../../../components/Icons';
import { formatOutcomeCode, formatOutcomeLabel } from '../../../components/OutcomeHelpers';
import { SearchableSelect, SelectOption } from '../../../components/SearchableSelect';

const EVAL_METHOD_OPTIONS: SelectOption[] = [
  { value: 'SCORE', label: 'Theo kết quả học tập' },
  { value: 'INSTRUCTOR', label: 'Giảng viên đánh giá' },
];

export const CourseOutcomesPanel: React.FC<{
  courseId: string;
  versionId?: string;
  onChanged?: () => void;
}> = ({ courseId, versionId, onChanged }) => {
  const toast = useToast();
  const req = useAsync(
    () => masterApi.listCourseOutcomes(courseId, { version_id: versionId, include_inactive: true }),
    [courseId, versionId]
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CourseOutcomeItem | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [evalMethod, setEvalMethod] = useState<'SCORE' | 'INSTRUCTOR'>('SCORE');
  const [thresholdPct, setThresholdPct] = useState('70');
  const [isRequired, setIsRequired] = useState(true);
  const [groupId, setGroupId] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  // Thiết lập nguồn đánh giá tập trung tại môn học (§6.3)
  const [sourcesOutcome, setSourcesOutcome] = useState<CourseOutcomeItem | null>(null);
  const [selectedSourceKeys, setSelectedSourceKeys] = useState<Set<string>>(new Set());
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceFilterType, setSourceFilterType] = useState<'ALL' | OutcomeSourceType>('ALL');
  const [savingSources, setSavingSources] = useState(false);

  // Xem khung chương trình / khóa học đang dùng & xóa
  const [usagesTarget, setUsagesTarget] = useState<CourseOutcomeItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CourseOutcomeItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reorderMode, setReorderMode] = useState(false);

  // Quản lý nhóm chuẩn đầu ra dùng chung
  const [groupsModalOpen, setGroupsModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  const candidatesReq = useAsync(
    () => (sourcesOutcome ? masterApi.getCourseAssessmentSourceCandidates(courseId) : Promise.resolve(null)),
    [courseId, sourcesOutcome?.id]
  );

  const items = req.data?.items || [];
  const groups = req.data?.groups || [];
  const canManage = req.data?.can_manage ?? false;
  const isPublishedCourse = req.data?.course?.lifecycle_status === 'PUBLISHED';

  const groupOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: 'Không chọn nhóm' },
      ...groups.map((g) => ({ value: g.id, label: g.name })),
    ],
    [groups]
  );

  const openCreateModal = () => {
    setEditing(null);
    setCode('');
    setName('');
    setEvalMethod('SCORE');
    setThresholdPct('70');
    setIsRequired(true);
    setGroupId('');
    setDescription('');
    setFormOpen(true);
  };

  const openEditModal = (item: CourseOutcomeItem) => {
    setEditing(item);
    setCode(item.code || '');
    setName(item.name || item.title || '');
    setEvalMethod((item.eval_method || 'SCORE') as 'SCORE' | 'INSTRUCTOR');
    setThresholdPct(item.pass_threshold_pct !== null && item.pass_threshold_pct !== undefined ? String(item.pass_threshold_pct) : '70');
    setIsRequired(item.is_required !== false);
    setGroupId(item.group_id || '');
    setDescription(item.description || '');
    setFormOpen(true);
  };

  const submitForm = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode && !/^[A-Z0-9À-ỸĐ][A-Z0-9À-ỸĐ._-]{1,39}$/i.test(cleanCode)) {
      toast({ tone: 'error', title: 'Mã chuẩn đầu ra gồm 2–40 ký tự (chữ, số, dấu chấm, gạch dưới hoặc gạch ngang)' });
      return;
    }
    if (editing && !cleanCode) {
      toast({ tone: 'error', title: 'Vui lòng nhập mã chuẩn đầu ra' });
      return;
    }
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      toast({ tone: 'error', title: 'Vui lòng nhập tên chuẩn đầu ra (tối thiểu 2 ký tự)' });
      return;
    }
    let parsedThreshold: number | null = null;
    if (evalMethod === 'SCORE') {
      parsedThreshold = Number(thresholdPct);
      if (Number.isNaN(parsedThreshold) || parsedThreshold < 0 || parsedThreshold > 100) {
        toast({ tone: 'error', title: 'Ngưỡng đạt phải nằm trong khoảng 0 – 100%' });
        return;
      }
    }
    setSaving(true);
    try {
      if (editing) {
        await masterApi.updateCourseOutcome(editing.id, {
          code: cleanCode,
          name: cleanName,
          description: description.trim(),
          group_id: groupId || null,
          eval_method: evalMethod,
          pass_threshold_pct: parsedThreshold,
          is_required: isRequired,
        });
        toast({ tone: 'success', title: `Đã cập nhật chuẩn đầu ra ${formatOutcomeCode(cleanCode)}` });
      } else {
        const created = await masterApi.createCourseOutcome(courseId, {
          ...(cleanCode ? { code: cleanCode } : {}),
          name: cleanName,
          description: description.trim(),
          group_id: groupId || null,
          eval_method: evalMethod,
          pass_threshold_pct: parsedThreshold,
          is_required: isRequired,
        });
        toast({ tone: 'success', title: `Đã thêm chuẩn đầu ra ${formatOutcomeCode(created.code)}` });
      }
      setFormOpen(false);
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không lưu được chuẩn đầu ra', detail: errMsg(err) });
    } finally {
      setSaving(false);
    }
  };

  const openSourcesDrawer = (item: CourseOutcomeItem) => {
    setSourcesOutcome(item);
    setSourceSearch('');
    setSourceFilterType('ALL');
    setSelectedSourceKeys(
      new Set((item.assessment_links || []).map((l) => `${l.source_type}:${l.source_id}`))
    );
  };

  const allCandidates: AssessmentSourceCandidate[] = useMemo(() => {
    const c = candidatesReq.data;
    if (!c) return [];
    const merged = [
      ...(c.questions || []),
      ...(c.assignments || []),
      ...(c.exams || []),
      ...(c.components || []),
    ];
    return merged.filter((item) => {
      if (sourceFilterType !== 'ALL' && item.source_type !== sourceFilterType) return false;
      const q = sourceSearch.trim().toLowerCase();
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.type_label.toLowerCase().includes(q);
    });
  }, [candidatesReq.data, sourceFilterType, sourceSearch]);

  const toggleSourceKey = (key: string) => {
    setSelectedSourceKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const saveSources = async () => {
    if (!sourcesOutcome) return;
    setSavingSources(true);
    try {
      const links = [...selectedSourceKeys].map((k) => {
        const idx = k.indexOf(':');
        return {
          source_type: k.slice(0, idx) as OutcomeSourceType,
          source_id: k.slice(idx + 1),
        };
      });
      await masterApi.saveOutcomeAssessmentLinks(sourcesOutcome.id, links);
      toast({ tone: 'success', title: `Đã cập nhật ${links.length} nguồn đánh giá cho ${sourcesOutcome.code}` });
      setSourcesOutcome(null);
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không lưu được nguồn đánh giá', detail: errMsg(err) });
    } finally {
      setSavingSources(false);
    }
  };

  const moveItem = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const nextOrder = [...items];
    [nextOrder[idx], nextOrder[target]] = [nextOrder[target], nextOrder[idx]];
    setBusyId(items[idx].id);
    try {
      await masterApi.reorderCourseOutcomes(courseId, nextOrder.map((x) => x.id));
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không đổi được thứ tự', detail: errMsg(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = async (item: CourseOutcomeItem) => {
    setBusyId(item.id);
    try {
      const dup = await masterApi.duplicateCourseOutcome(item.id, { copy_links: true });
      toast({ tone: 'success', title: `Đã sao chép thành ${dup.code}` });
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không sao chép được chuẩn đầu ra', detail: errMsg(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (item: CourseOutcomeItem) => {
    const nextStatus = item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusyId(item.id);
    try {
      await masterApi.updateCourseOutcome(item.id, { status: nextStatus });
      toast({
        tone: 'success',
        title: nextStatus === 'INACTIVE' ? `Đã ngừng sử dụng ${item.code}` : `Đã kích hoạt lại ${item.code}`,
      });
      req.reload();
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: 'Không cập nhật được trạng thái', detail: errMsg(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await masterApi.deleteCourseOutcome(deleteTarget.id);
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

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newGroupName.trim().length < 2) return;
    setCreatingGroup(true);
    try {
      await masterApi.createOutcomeGroup({ name: newGroupName.trim() });
      setNewGroupName('');
      toast({ tone: 'success', title: 'Đã thêm nhóm chuẩn đầu ra' });
      req.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thêm được nhóm', detail: errMsg(err) });
    } finally {
      setCreatingGroup(false);
    }
  };

  if (req.loading) return <Loading label="Đang tải chuẩn đầu ra môn học…" rows={4} />;
  if (req.error || !req.data) return <ErrorState error={req.error} onRetry={req.reload} />;

  return (
    <div className="t-course-panel-stack">
      <Card
        title={`Chuẩn đầu ra môn học (${items.length})`}
        actions={
          <div className="t-actions">
            {canManage && (
              <>
                {items.length > 1 && (
                  <Btn
                    small
                    variant={reorderMode ? 'primary' : 'secondary'}
                    onClick={() => setReorderMode((prev) => !prev)}
                    icon={<IconSortOrder size={15} />}
                  >
                    {reorderMode ? 'Xong sắp xếp' : 'Sắp xếp thứ tự'}
                  </Btn>
                )}
                {!reorderMode && (
                  <>
                    <Btn small onClick={() => setGroupsModalOpen(true)}>Nhóm CĐR</Btn>
                    <Btn small variant="primary" onClick={openCreateModal} icon={<IconPlus size={14} />}>
                      Thêm chuẩn đầu ra
                    </Btn>
                  </>
                )}
              </>
            )}
          </div>
        }
      >
        <div className="t-course-panel-body">
          {reorderMode && (
            <div className="t-notice">
              Đang ở chế độ <strong>Sắp xếp thứ tự</strong>: nhấn nút <strong>↑ / ↓</strong> ở cột Thao tác để thay đổi vị trí chuẩn đầu ra. Nhấn <strong>Xong sắp xếp</strong> khi hoàn tất.
            </div>
          )}
          {isPublishedCourse && !versionId && (
            <div className="m-semantic-notice">
              Môn học đang ở trạng thái Đã xuất bản. Để chỉnh sửa chuẩn đầu ra mà không ảnh hưởng các khóa học đang chạy, hãy mở bản nháp phiên bản mới ở tab Phiên bản.
            </div>
          )}

          {items.length === 0 ? (
            <EmptyState
              title="Môn học chưa khai báo chuẩn đầu ra"
              text="Bạn có thể khai báo chuẩn đầu ra để đánh giá tự động từ bài tập/bài kiểm tra hoặc để giảng viên đánh giá trực tiếp."
              action={
                canManage ? (
                  <Btn variant="primary" onClick={openCreateModal} icon={<IconPlus size={15} />}>
                    Thêm chuẩn đầu ra đầu tiên
                  </Btn>
                ) : undefined
              }
            />
          ) : (
            <div className="t-table-card t-table-wrap">
              <table className="t-table t-sub-compact" style={{ tableLayout: 'fixed', width: '100%', minWidth: 1020 }}>
                <colgroup>
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '28%' }} />
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '11%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Tên chuẩn đầu ra</th>
                    <th>Phương thức & Ngưỡng</th>
                    <th className="center">Bắt buộc</th>
                    <th>Nguồn đánh giá</th>
                    <th>Trạng thái</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => (
                    <tr key={item.id} style={{ opacity: item.status === 'INACTIVE' ? 0.65 : 1 }}>
                      <td>
                        <span className="t-code-plain tabular-nums" style={{ fontSize: 13 }}>{formatOutcomeCode(item.code)}</span>
                      </td>
                      <td>
                        <p style={{ display: 'block', margin: 0, fontSize: 13 }}>{formatOutcomeLabel(item.name)}</p>
                        {(item.group_name || item.description) && (
                          <div className="t-sub" style={{ margin: '2px 0 0', fontSize: 11 }}>
                            {item.group_name ? `${item.group_name}` : ''}
                            {item.group_name && item.description ? ' · ' : ''}
                            {item.description}
                          </div>
                        )}
                        {item.is_legacy_unconfigured && (
                          <div style={{ marginTop: 4 }}>
                            <Tone tone="warning">Dữ liệu cũ chưa cấu hình ngưỡng & phương thức</Tone>
                          </div>
                        )}
                      </td>
                      <td>
                        {item.eval_method === 'SCORE' ? (
                          <div>
                            <span>Theo kết quả học tập</span>
                            <div className="t-sub tabular-nums" style={{ margin: '2px 0 0', fontSize: 11 }}>
                              Ngưỡng đạt: {item.pass_threshold_pct ?? '—'}%
                            </div>
                          </div>
                        ) : item.eval_method === 'INSTRUCTOR' ? (
                          <span>Giảng viên đánh giá</span>
                        ) : (
                          <span className="t-sub" style={{ fontSize: 11 }}>Chưa cấu hình</span>
                        )}
                      </td>
                      <td className="center" style={{ fontSize: 13 }}>
                        <MandatoryMark value={item.is_required} />
                      </td>
                      <td style={{ fontSize: 13 }}>
                        {item.eval_method === 'SCORE' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                            <Btn small onClick={() => openSourcesDrawer(item)}>
                              <span className="tabular-nums">{item.assessment_links_count} nguồn liên kết</span>
                            </Btn>
                            {item.assessment_links_count === 0 && (
                              <span className="t-sub" style={{ margin: 0, fontSize: 11, color: 'var(--status-warning)' }}>
                                Chưa gắn học liệu
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="t-sub" style={{ fontSize: 11 }}>Đánh giá trực tiếp</span>
                        )}
                      </td>
                      <td style={{ fontSize: 13 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <Tone tone={item.status === 'ACTIVE' ? 'success' : 'muted'}>
                            {item.status === 'ACTIVE' ? 'Đang sử dụng' : 'Ngừng sử dụng'}
                          </Tone>
                          {(item.linked_programs_count || 0) > 0 && (
                            <button
                              type="button"
                              className="t-link-plain"
                              style={{ fontSize: 11 }}
                              onClick={() => setUsagesTarget(item)}
                            >
                              {item.linked_programs_count} khung CT
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          {canManage && (
                            reorderMode ? (
                              <>
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  disabled={idx === 0 || busyId === item.id}
                                  onClick={() => moveItem(idx, -1)}
                                  title="Chuyển lên"
                                  aria-label={`Chuyển lên ${formatOutcomeCode(item.code)}`}
                                >
                                  <IconArrowUp size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  disabled={idx === items.length - 1 || busyId === item.id}
                                  onClick={() => moveItem(idx, 1)}
                                  title="Chuyển xuống"
                                  aria-label={`Chuyển xuống ${formatOutcomeCode(item.code)}`}
                                >
                                  <IconArrowDown size={15} />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  onClick={() => openEditModal(item)}
                                  title="Chỉnh sửa chuẩn đầu ra"
                                  aria-label={`Chỉnh sửa ${formatOutcomeCode(item.code)}`}
                                >
                                  <IconEdit size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="t-icon-action"
                                  disabled={busyId === item.id}
                                  onClick={() => handleDuplicate(item)}
                                  title="Sao chép chuẩn đầu ra"
                                  aria-label={`Sao chép ${formatOutcomeCode(item.code)}`}
                                >
                                  <IconCopy size={15} />
                                </button>
                                <button
                                  type="button"
                                  className={item.status === 'ACTIVE' ? 't-icon-action t-icon-action--warning' : 't-icon-action t-icon-action--success'}
                                  disabled={busyId === item.id}
                                  onClick={() => handleToggleStatus(item)}
                                  title={item.status === 'ACTIVE' ? 'Ngừng sử dụng chuẩn đầu ra' : 'Mở lại / Kích hoạt chuẩn đầu ra'}
                                  aria-label={item.status === 'ACTIVE' ? `Ngừng sử dụng ${formatOutcomeCode(item.code)}` : `Mở lại ${formatOutcomeCode(item.code)}`}
                                >
                                  {item.status === 'ACTIVE' ? <IconBan size={15} /> : <IconRestore size={15} />}
                                </button>
                                {item.can_hard_delete && (
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--danger"
                                    onClick={() => setDeleteTarget(item)}
                                    title="Xóa chuẩn đầu ra"
                                    aria-label={`Xóa ${formatOutcomeCode(item.code)}`}
                                  >
                                    <IconTrash size={15} />
                                  </button>
                                )}
                              </>
                            )
                          )}
                          {!canManage && (item.used_in_cohorts?.length || 0) > 0 && (
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => setUsagesTarget(item)}
                              title="Xem khung chương trình / khóa học đang dùng"
                              aria-label={`Xem nơi dùng ${formatOutcomeCode(item.code)}`}
                            >
                              <IconEye size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {/* Modal Thêm / Sửa chuẩn đầu ra môn học */}
      {formOpen && (
        <Modal
          title={editing ? `Cập nhật chuẩn đầu ra ${formatOutcomeCode(editing.code)}` : 'Thêm chuẩn đầu ra môn học'}
          onClose={() => setFormOpen(false)}
          width={640}
          footer={
            <>
              <Btn variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
                Hủy
              </Btn>
              <Btn variant="primary" type="submit" form="course-outcome-form" loading={saving}>
                {editing ? 'Lưu thay đổi' : 'Lưu chuẩn đầu ra'}
              </Btn>
            </>
          }
        >
          <form id="course-outcome-form" className="t-form-grid" onSubmit={submitForm}>
            <Field label="Mã chuẩn đầu ra" required={Boolean(editing)}>
              <input
                className="t-input tabular-nums"
                value={code}
                maxLength={40}
                onChange={(e) => setCode(e.target.value)}
                placeholder={editing ? 'VD: CDR01' : 'VD: CDR01 (để trống để tự sinh)'}
                style={{ textTransform: 'uppercase' }}
              />
            </Field>

            <Field label="Nhóm chuẩn đầu ra" asDiv>
              <SearchableSelect
                value={groupId}
                onChange={setGroupId}
                options={groupOptions}
                searchable={groups.length > 5}
                placeholder="Chọn nhóm chuẩn đầu ra"
                searchPlaceholder="Tìm nhóm chuẩn đầu ra..."
                ariaLabel="Nhóm chuẩn đầu ra"
              />
            </Field>

            <Field label="Tên chuẩn đầu ra" required wide>
              <input
                className="t-input"
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Sử dụng đúng các thì cơ bản trong tiếng Anh"
                autoFocus
              />
            </Field>

            <Field label="Phương thức đánh giá" required wide={evalMethod !== 'SCORE'} asDiv>
              <SearchableSelect
                value={evalMethod}
                onChange={(val) => setEvalMethod(val as 'SCORE' | 'INSTRUCTOR')}
                options={EVAL_METHOD_OPTIONS}
                searchable={false}
                placeholder="Chọn phương thức đánh giá"
                ariaLabel="Phương thức đánh giá"
              />
            </Field>

            {evalMethod === 'SCORE' && (
              <Field label="Ngưỡng đạt (% từ 0–100)" required>
                <input
                  className="t-input tabular-nums"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={thresholdPct}
                  onChange={(e) => setThresholdPct(e.target.value)}
                  placeholder="VD: 70"
                />
              </Field>
            )}

            <div className="t-field t-field--wide">
              <label className="t-checkbox">
                <input
                  type="checkbox"
                  className="t-checkbox__input"
                  checked={isRequired}
                  onChange={(e) => setIsRequired(e.target.checked)}
                />
                <span className="t-checkbox__label">Bắt buộc đạt chuẩn đầu ra này</span>
              </label>
            </div>

            <Field label="Mô tả chi tiết" wide>
              <textarea
                className="t-input"
                rows={3}
                maxLength={1500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Diễn giải phạm vi hoặc tiêu chí minh chứng..."
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Modal thiết lập nguồn đánh giá tập trung (§6.3) */}
      {sourcesOutcome && (
        <Modal
          title={`Nguồn đánh giá cho ${sourcesOutcome.code} — ${sourcesOutcome.name}`}
          onClose={() => setSourcesOutcome(null)}
          width={680}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setSourcesOutcome(null)} disabled={savingSources}>Đóng</Btn>
              {canManage && (
                <Btn variant="primary" loading={savingSources} onClick={saveSources}>
                  Lưu liên kết ({selectedSourceKeys.size})
                </Btn>
              )}
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <SearchInput value={sourceSearch} onChange={setSourceSearch} placeholder="Tìm tên câu hỏi, bài tập, bài kiểm tra, đầu điểm…" />
              </div>
              <UiSelect
                className="t-input"
                style={{ width: 190 }}
                value={sourceFilterType}
                onChange={(e) => setSourceFilterType(e.target.value as 'ALL' | OutcomeSourceType)}
              >
                <option value="ALL">Tất cả loại nguồn</option>
                <option value="QUESTION">Câu hỏi ngân hàng</option>
                <option value="ASSIGNMENT">Bài tập ngân hàng</option>
                <option value="EXAM">Bài kiểm tra mẫu</option>
                <option value="COMPONENT">Đầu điểm môn học</option>
              </UiSelect>
            </div>

            {candidatesReq.loading ? (
              <Loading label="Đang tải danh sách nguồn đánh giá…" rows={4} />
            ) : allCandidates.length === 0 ? (
              <EmptyState title="Chưa có nguồn đánh giá phù hợp" text="Hãy tạo câu hỏi, bài tập, mẫu bài kiểm tra hoặc đầu điểm cho môn học trước." />
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {allCandidates.map((cand) => {
                  const k = `${cand.source_type}:${cand.source_id}`;
                  const checked = selectedSourceKeys.has(k);
                  return (
                    <label
                      key={k}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-md)',
                        background: checked ? 'var(--bg-surface-subtle)' : 'var(--bg-surface)',
                        cursor: canManage ? 'pointer' : 'default',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canManage}
                        onChange={() => toggleSourceKey(k)}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <Tone tone="neutral">{cand.type_label}</Tone>
                          <strong style={{ fontSize: 13 }}>{cand.title}</strong>
                        </div>
                        <div className="t-sub tabular-nums" style={{ margin: '2px 0 0' }}>
                          {cand.max_points !== null ? `Điểm tối đa: ${cand.max_points}` : cand.meta}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Modal nơi đang sử dụng (§4.3) */}
      {usagesTarget && (
        <Modal
          title={`Phạm vi đang sử dụng ${formatOutcomeCode(usagesTarget.code)}`}
          onClose={() => setUsagesTarget(null)}
          width={560}
          footer={<Btn variant="primary" onClick={() => setUsagesTarget(null)}>Đóng</Btn>}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <strong style={{ display: 'block', marginBottom: 6 }}>Khung chương trình đang liên kết</strong>
              {(usagesTarget.linked_curricula || []).length === 0 ? (
                <p className="t-sub">Chưa liên kết khung chương trình nào.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {(usagesTarget.linked_curricula || []).map((c, idx) => (
                    <li key={idx} style={{ fontSize: 13, marginBottom: 4 }}>
                      <strong>{c.code}</strong> — {c.title} ({formatOutcomeCode(c.program_outcome_code)}: {formatOutcomeLabel(c.program_outcome_title)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <strong style={{ display: 'block', marginBottom: 6 }}>Khóa học đang áp dụng</strong>
              {(usagesTarget.used_in_cohorts || []).length === 0 ? (
                <p className="t-sub">Chưa kế thừa sang khóa học nào.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {(usagesTarget.used_in_cohorts || []).map((c) => (
                    <li key={c.cohort_id} style={{ fontSize: 13, marginBottom: 4 }}>
                      <strong>{c.cohort_code}</strong> — {c.cohort_title}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Modal quản lý danh mục Nhóm chuẩn đầu ra */}
      {groupsModalOpen && (
        <Modal
          title="Danh mục Nhóm chuẩn đầu ra"
          onClose={() => setGroupsModalOpen(false)}
          width={500}
          footer={<Btn variant="primary" onClick={() => setGroupsModalOpen(false)}>Xong</Btn>}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <form onSubmit={handleCreateGroup} style={{ display: 'flex', gap: 8 }}>
              <input
                className="t-input"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Tên nhóm mới (VD: Năng lực số)…"
              />
              <Btn type="submit" variant="primary" loading={creatingGroup} disabled={newGroupName.trim().length < 2}>
                Thêm
              </Btn>
            </form>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {groups.map((g) => (
                <div
                  key={g.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 12px',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'white',                  
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13 }}>{g.name}</strong>
                    <div className="t-sub" style={{ margin: 0 }}>{g.code}</div>
                  </div>
                  <Tone tone={g.is_active ? 'success' : 'muted'}>
                    {g.is_active ? 'Đang dùng' : 'Ngừng'}
                  </Tone>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Xóa chuẩn đầu ra ${deleteTarget.code}?`}
          message={`Chuẩn đầu ra "${deleteTarget.name}" chưa phát sinh sử dụng và sẽ bị xóa vĩnh viễn.`}
          confirmLabel={busyId === deleteTarget.id ? 'Đang xóa…' : 'Xóa chuẩn đầu ra'}
          danger
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
};
