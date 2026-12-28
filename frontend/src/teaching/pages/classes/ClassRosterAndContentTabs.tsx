import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ClassAssignmentItem, ClassDetail, ClassExamItem, ClassQuizAnalytics, DeliveryMode, EnrollResult, EnrollmentSource,
  RosterStudent, masterApi, saveBlob, SessionSummary, teachingApi, VirtualProviderType,
} from '../../api';
import { attendanceLink, SessionRow, virtualSessionLink } from '../../components/SessionRow';
import { ActionMenu, Badge, Btn, Card, CodeChip, ConfirmDialog, EmptyState, ErrorState, Field, FilterChipBar, Loading, Modal, ProgressMeter, SearchInput, SearchableSelect, SegmentedControl, SlideOverDrawer, StatCard, Tone,
  displayClassTitle, errMsg, fmtDate, fmtDateTime, fmtDecimal, fmtPct, fmtTime, fmtWeekday, label, normalizeViText, todayVn, useAsync, useToast, UiSelect } from '../../ui';
import { ClassLeaveRequestsPanel } from '../schedule/LeaveRequestsPage';
import { BankQuestionAttachment, BankQuestionPicker, extractBankQuestionAttachments, mergeInstructionsWithQuestions } from '../../components/BankQuestionPicker';
import { IconBan, IconChart, IconCheck, IconEdit, IconEye, IconPlus, IconSearch, IconTrash, IconVideo, IconX } from '../../components/Icons';

// ------------------------------------------------------------------ Tab 2: Học viên & Đội ngũ giảng dạy

const ENROLL_SOURCE_LABELS: Record<EnrollmentSource, string> = {
  COHORT_SYNCED: 'Theo Lớp khóa học',
  ACADEMIC_ASSIGNED: 'Giáo vụ phân công',
  MAKEUP: 'Học bù',
  RETAKE: 'Học lại',
  SUPPLEMENTAL: 'Bổ sung riêng',
};

export const StudentsTab: React.FC<{ cls: ClassDetail; onChanged: () => void }> = ({ cls, onChanged }) => {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'DROPPED' | 'ALL'>('ACTIVE');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | EnrollmentSource>('ALL');
  const [enrollSource, setEnrollSource] = useState<EnrollmentSource>(cls.cohort ? 'MAKEUP' : 'ACADEMIC_ASSIGNED');
  const [addingOpen, setAddingOpen] = useState(false);
  const [enrollMode, setEnrollMode] = useState<'cards' | 'import'>('cards');
  const [candidateQuery, setCandidateQuery] = useState('');
  const [pickedStudentIds, setPickedStudentIds] = useState<string[]>([]);
  const [importText, setImportText] = useState('');
  const [lastImportResult, setLastImportResult] = useState<EnrollResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dropTarget, setDropTarget] = useState<{ id: string; name: string; source?: EnrollmentSource } | null>(null);
  const [drawerStudent, setDrawerStudent] = useState<RosterStudent | null>(null);

  const [staffOpen, setStaffOpen] = useState(false);
  const [staffRole, setStaffRole] = useState<'CO_INSTRUCTOR' | 'TEACHING_ASSISTANT'>('TEACHING_ASSISTANT');
  const [staffUserId, setStaffUserId] = useState('');
  const [staffCanMaterials, setStaffCanMaterials] = useState(true);
  const [staffCanAttendance, setStaffCanAttendance] = useState(true);

  const rosterReq = useAsync(() => teachingApi.students(cls.id, { status }), [cls.id, status]);
  const videoAnalyticsReq = useAsync(() => masterApi.getClassVideoAnalytics(cls.id), [cls.id]);
  const candidateStudentsReq = useAsync(
    () => (addingOpen ? teachingApi.users('STUDENT') : Promise.resolve({ items: [] })),
    [addingOpen]
  );
  const candidateStaffReq = useAsync(
    () =>
      staffOpen
        ? teachingApi.users(staffRole === 'TEACHING_ASSISTANT' ? 'TEACHING_ASSISTANT' : 'INSTRUCTOR')
        : Promise.resolve({ items: [] }),
    [staffOpen, staffRole]
  );

  const items = useMemo(() => {
    const qNorm = normalizeViText(q);
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    return (rosterReq.data?.items || []).filter((s) => {
      const matchSource = sourceFilter === 'ALL' || (s.enrollment_source || 'ACADEMIC_ASSIGNED') === sourceFilter;
      if (!matchSource) return false;
      if (tokens.length === 0) return true;
      const hay = normalizeViText(`${s.code} ${s.full_name} ${s.email}`);
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [rosterReq.data?.items, sourceFilter, q]);

  const activeRosterIds = useMemo(
    () => new Set((rosterReq.data?.items || []).filter((r) => r.status === 'ACTIVE').map((r) => r.id)),
    [rosterReq.data?.items]
  );

  const candidateStudents = useMemo(() => {
    const qNorm = normalizeViText(candidateQuery);
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    return (candidateStudentsReq.data?.items || []).filter((u) => {
      if (activeRosterIds.has(u.id)) return false;
      if (tokens.length === 0) return true;
      const hay = normalizeViText(`${u.code} ${u.full_name} ${u.email}`);
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [candidateStudentsReq.data?.items, activeRosterIds, candidateQuery]);

  const candidateById = useMemo(
    () => new Map((candidateStudentsReq.data?.items || []).map((u) => [u.id, u])),
    [candidateStudentsReq.data?.items]
  );

  const pickedSet = useMemo(() => new Set(pickedStudentIds), [pickedStudentIds]);

  const toggleCandidate = (id: string) => {
    setPickedStudentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllFilteredCandidates = () => {
    const next = new Set(pickedStudentIds);
    for (const u of candidateStudents) next.add(u.id);
    setPickedStudentIds(Array.from(next));
  };

  const handleAddSelectedCards = async () => {
    if (pickedStudentIds.length === 0) return;
    setBusy(true);
    try {
      const r = await teachingApi.addStudents(cls.id, pickedStudentIds, enrollSource);
      setLastImportResult(r);
      setPickedStudentIds([]);
      toast({
        tone: 'success',
        title: `Đã ghi danh ${r.added.length + r.reactivated.length} học viên vào lớp`,
      });
      rosterReq.reload();
      onChanged();
    } catch (e) {
      toast({ tone: 'error', title: 'Không thêm được học viên', detail: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };

  const handleBulkImport = async () => {
    if (!importText.trim()) return;
    setBusy(true);
    try {
      const r = await teachingApi.importStudents(cls.id, importText, enrollSource);
      setLastImportResult(r);
      setImportText('');
      toast({
        tone: 'success',
        title: `Đã thêm ${r.added.length + r.reactivated.length} học viên`,
        detail: r.not_found.length ? `Không tìm thấy ${r.not_found.length} mã/email.` : undefined,
      });
      rosterReq.reload();
      onChanged();
    } catch (e) {
      toast({ tone: 'error', title: 'Không nhập được danh sách', detail: errMsg(e) });
    } finally {
      setBusy(false);
    }
  };

  const filterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) {
      chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    }
    if (sourceFilter !== 'ALL') {
      chips.push({
        key: 'source',
        label: 'Nguồn',
        valueLabel: ENROLL_SOURCE_LABELS[sourceFilter],
        onRemove: () => setSourceFilter('ALL'),
      });
    }
    return chips;
  }, [q, sourceFilter]);

  const drawerVideos = useMemo(() => {
    if (!drawerStudent) return [];
    return (videoAnalyticsReq.data?.items || []).filter((row) => row.student_code === drawerStudent.code);
  }, [drawerStudent, videoAnalyticsReq.data?.items]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {!cls.capabilities.can_manage_roster && (
        <div className="t-notice">
          {cls.cohort
            ? `Danh sách học viên chính khóa của lớp được dùng chung trực tiếp từ Lớp khóa học ${cls.cohort.code} và quản lý bởi bộ phận Giáo vụ. Bạn có thể tra cứu, xem chuyên cần và theo dõi tiến độ từng học viên.`
            : 'Danh sách học viên của lớp được quản lý bởi bộ phận Giáo vụ. Bạn có thể tra cứu, xem chuyên cần và theo dõi tiến độ từng học viên.'}
        </div>
      )}

      {cls.cohort && (
        <div
          className="m-semantic-notice"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}
        >
          <div style={{ maxWidth: '72ch' }}>
            <strong>Dùng chung danh sách từ Lớp khóa học {cls.cohort.code}:</strong> Danh sách học viên chính khóa của môn này tự động cập nhật theo{' '}
            <Link className="t-row-link" to={`/teaching/cohorts/${cls.cohort.id}`}>
              {cls.cohort.title}
            </Link>
            . Tại lớp môn học chỉ cần bổ sung các trường hợp ngoại lệ như <strong>Học bù</strong>, <strong>Học lại</strong> hoặc <strong>Bổ sung riêng</strong>.
          </div>
          <Link
            className="t-btn t-btn--secondary t-btn--small"
            style={{ display: 'inline-flex', alignItems: 'center' }}
            to={`/teaching/cohorts/${cls.cohort.id}`}
          >
            Mở Lớp khóa học
          </Link>
        </div>
      )}

      <Card
        title="Danh sách học viên"
        padded={false}
        actions={
          cls.capabilities.can_manage_roster && (
            <Btn
              variant="primary"
              small
              icon={<IconPlus size={14} />}
              title={cls.cohort ? 'Thêm học viên học bù hoặc học lại' : 'Thêm hoặc nhập danh sách học viên'}
              onClick={() => {
                setEnrollSource(cls.cohort ? 'MAKEUP' : 'ACADEMIC_ASSIGNED');
                setEnrollMode('cards');
                setCandidateQuery('');
                setPickedStudentIds([]);
                setAddingOpen(true);
                setLastImportResult(null);
              }}
            >
              {cls.cohort ? 'Thêm học bù / học lại' : 'Thêm học viên'}
            </Btn>
          )
        }
      >
        <div className="t-toolbar" style={{ padding: '0 24px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm theo họ tên, mã số, email…" />
          <SearchableSelect
            searchable={false}
            ariaLabel="Trạng thái ghi danh"
            value={status}
            onChange={(v) => setStatus(v as 'ACTIVE' | 'DROPPED' | 'ALL')}
            options={[
              { value: 'ACTIVE', label: 'Đang theo học' },
              { value: 'DROPPED', label: 'Đã rút lớp' },
              { value: 'ALL', label: 'Tất cả trạng thái' },
            ]}
          />
          <UiSelect className="t-input" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as 'ALL' | EnrollmentSource)} aria-label="Nguồn ghi danh">
            <option value="ALL">Tất cả nguồn</option>
            <option value="COHORT_SYNCED">Theo Lớp khóa học</option>
            <option value="ACADEMIC_ASSIGNED">Giáo vụ phân công</option>
            <option value="MAKEUP">Học bù</option>
            <option value="RETAKE">Học lại</option>
            <option value="SUPPLEMENTAL">Bổ sung riêng</option>
          </UiSelect>
          <FilterChipBar
            inline
            chips={filterChips}
            onResetAll={() => {
              setQ('');
              setSourceFilter('ALL');
            }}
          />
        </div>

        {rosterReq.loading && <Loading rows={4} />}
        {rosterReq.error && <ErrorState error={rosterReq.error} onRetry={rosterReq.reload} />}
        {!rosterReq.loading && !rosterReq.error && (
          items.length === 0 ? (
            <EmptyState title="Chưa có học viên trong danh sách lọc" text="Thử đổi bộ lọc hoặc thêm học viên mới vào lớp." />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th className="num">STT</th>
                    <th className="t-code-col">Mã số</th>
                    <th>Học viên</th>
                    <th>Nguồn ghi danh</th>
                    <th className="num">Chuyên cần (%)</th>
                    <th>Tiến độ bài học</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((st, idx) => (
                    <tr
                      key={st.id}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('button, a, input, [role="menu"]')) return;
                        setDrawerStudent(st);
                      }}
                    >
                      <td className="num tabular-nums">{idx + 1}</td>
                      <td className="t-code-col">{st.code}</td>
                      <td>
                        <div className="trn-cell-stack">
                          <strong>{st.full_name}</strong>
                          <div className="t-muted t-small" style={{ overflowWrap: 'anywhere' }}>{st.email}</div>
                          {st.status === 'DROPPED' && (
                            <span className="t-sub">
                              <Tone tone="muted">Đã rút lớp ({fmtDate(st.dropped_at)})</Tone>
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Badge kind="enrollmentSource" value={st.enrollment_source || 'ACADEMIC_ASSIGNED'} />
                      </td>
                      <td className="num tabular-nums">
                        {st.attendance.rate !== null && st.attendance.rate < 80 ? (
                          <Tone tone="danger">{fmtDecimal(st.attendance.rate, 1)}</Tone>
                        ) : (
                          fmtDecimal(st.attendance.rate, 1)
                        )}
                        <div className="t-muted t-small tabular-nums">
                          {st.attendance.present + st.attendance.late} có · {st.attendance.absent + st.attendance.excused} vắng
                        </div>
                      </td>
                      <td>
                        {st.progress.total > 0 ? (
                          <ProgressMeter value={st.progress.completed} total={st.progress.total} label={`Tiến độ ${st.full_name}`} />
                        ) : (
                          <span className="t-sub">—</span>
                        )}
                      </td>
                      <td className="t-actions-col" onClick={(e) => e.stopPropagation()}>
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setDrawerStudent(st)}
                            aria-label={`Xem chi tiết tiến độ ${st.full_name}`}
                            title="Xem chi tiết tiến độ"
                          >
                            <IconEye size={15} />
                          </button>
                          <ActionMenu
                            label={`Thao tác cho ${st.full_name}`}
                            items={[
                              {
                                id: 'detail',
                                label: 'Xem chi tiết tiến độ',
                                icon: <IconEye size={14} />,
                                onClick: () => setDrawerStudent(st),
                              },
                              ...(cls.capabilities.can_manage_roster && st.status === 'ACTIVE'
                                ? [
                                    {
                                      id: 'drop',
                                      label: 'Rút học viên khỏi lớp',
                                      icon: <IconBan size={14} />,
                                      tone: 'danger' as const,
                                      onClick: () => setDropTarget({ id: st.id, name: st.full_name, source: st.enrollment_source }),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </Card>

      <Card
        title="Đội ngũ giảng dạy & Trợ giảng"
        actions={
          cls.capabilities.can_manage_staff && (
            <Btn small onClick={() => setStaffOpen(true)} icon={<IconPlus size={14} />} title="Phân công giảng dạy hoặc trợ giảng">
              Phân công
            </Btn>
          )
        }
      >
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Họ và tên</th>
                <th>Email</th>
                <th>Vai trò trong lớp</th>
                <th>Quyền được cấp</th>
                {cls.capabilities.can_manage_staff && <th className="t-actions-col">Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {cls.staff.map((m) => (
                <tr key={m.assignment_id}>
                  <td>
                    <div className="trn-cell-stack">
                      <strong>{m.full_name}</strong>
                      <span className="t-small t-muted tabular-nums">{m.code}</span>
                    </div>
                  </td>
                  <td>{m.email}</td>
                  <td>
                    <Badge kind="staffRole" value={m.staff_role} />
                  </td>
                  <td>
                    <span className="t-sub">
                      {[
                        m.permissions.can_take_attendance ? 'Điểm danh buổi học' : null,
                        m.permissions.can_manage_materials ? 'Soạn nháp học liệu' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Xem thông tin lớp'}
                    </span>
                  </td>
                  {cls.capabilities.can_manage_staff && (
                    <td className="t-actions-col">
                      <div className="t-course-row-actions">
                        {m.staff_role !== 'PRIMARY_INSTRUCTOR' ? (
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--danger"
                            onClick={async () => {
                              try {
                                await teachingApi.removeStaff(cls.id, m.assignment_id);
                                toast({ tone: 'success', title: `Đã gỡ phân công ${m.full_name}` });
                                onChanged();
                              } catch (e) {
                                toast({ tone: 'error', title: 'Không gỡ được phân công', detail: errMsg(e) });
                              }
                            }}
                            aria-label={`Gỡ phân công ${m.full_name}`}
                            title="Gỡ phân công khỏi lớp"
                          >
                            <IconTrash size={15} />
                          </button>
                        ) : (
                          <span className="t-sub">—</span>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="Tiến độ xem Video (STRICT)"
        actions={
          <Btn small variant="ghost" onClick={() => videoAnalyticsReq.reload()}>
            Làm mới
          </Btn>
        }
      >
        {videoAnalyticsReq.loading && <Loading rows={3} />}
        {videoAnalyticsReq.error && <ErrorState error={videoAnalyticsReq.error} onRetry={videoAnalyticsReq.reload} />}
        {videoAnalyticsReq.data && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="t-stats">
              <StatCard label="Bản ghi theo dõi" value={videoAnalyticsReq.data.summary.records_count} />
              <StatCard label="Video hoàn thành" value={videoAnalyticsReq.data.summary.completed_count} tone="success" />
              <StatCard label="Trung bình đã xem" value={fmtPct(videoAnalyticsReq.data.summary.avg_watch_pct)} />
              <StatCard
                label="Cảnh báo tua / ẩn tab"
                value={videoAnalyticsReq.data.summary.total_tamper_rejected}
                tone={videoAnalyticsReq.data.summary.total_tamper_rejected > 0 ? 'warning' : 'default'}
              />
            </div>
            {videoAnalyticsReq.data.items.length === 0 ? (
              <EmptyState title="Chưa có dữ liệu xem video bài giảng" text="Khi học viên xem video bài giảng trong lớp, các khoảng thời gian thực xem sẽ được ghi nhận tại đây." />
            ) : (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Học viên</th>
                      <th>Bài học</th>
                      <th className="num">Thực xem / Thời lượng (giây)</th>
                      <th className="num">Tỷ lệ (%)</th>
                      <th className="num">Chặn tua</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {videoAnalyticsReq.data.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <div className="trn-cell-stack">
                            <strong>{row.student_name}</strong>
                            <span className="t-sub tabular-nums">{row.student_code}</span>
                          </div>
                        </td>
                        <td>{row.lesson_title}</td>
                        <td className="num tabular-nums">
                          {Math.round(row.unique_watched_sec)} / {Math.round(row.duration_sec)}
                        </td>
                        <td className="num tabular-nums">{fmtDecimal(row.watch_pct, 1)}</td>
                        <td className="num tabular-nums">
                          {row.tamper_attempts_count > 0 ? <Tone tone="warning">{row.tamper_attempts_count}</Tone> : '0'}
                        </td>
                        <td>
                          {row.is_completed ? <Tone tone="success">Đạt ngưỡng</Tone> : <Tone tone="info">Đang xem</Tone>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Card>

      {addingOpen && (
        <Modal
          title={cls.cohort ? 'Thêm học viên ngoại lệ vào lớp môn học' : 'Thêm hoặc nhập danh sách học viên'}
          onClose={() => setAddingOpen(false)}
          width={920}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setAddingOpen(false)} disabled={busy}>Đóng</Btn>
              {enrollMode === 'cards' ? (
                <Btn
                  variant="primary"
                  loading={busy}
                  disabled={pickedStudentIds.length === 0}
                  onClick={handleAddSelectedCards}
                >
                  {pickedStudentIds.length > 0
                    ? `Ghi danh (${pickedStudentIds.length}) học viên`
                    : 'Ghi danh học viên đã chọn'}
                </Btn>
              ) : (
                <Btn variant="primary" onClick={handleBulkImport} loading={busy} disabled={!importText.trim()}>
                  Nhập danh sách CSV / Mã
                </Btn>
              )}
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {cls.cohort && (
              <div className="m-semantic-notice">
                Học viên chính khóa được dùng chung từ{' '}
                <Link className="t-row-link" to={`/teaching/cohorts/${cls.cohort.id}`}>
                  Lớp khóa học {cls.cohort.code}
                </Link>
                . Chỉ dùng biểu mẫu này để ghi nhận học viên <strong>Học bù</strong>, <strong>Học lại</strong> hoặc <strong>Bổ sung riêng</strong> cho môn này (không làm thay đổi quân số Lớp khóa học).
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 280px' }}>
                <Field
                  label="Nguồn ghi danh vào lớp môn học"
                  hint="Học bù / Học lại / Bổ sung riêng chỉ áp dụng tại lớp môn này."
                >
                  <UiSelect
                    className="t-input"
                    value={enrollSource}
                    onChange={(e) => setEnrollSource(e.target.value as EnrollmentSource)}
                  >
                    <option value="ACADEMIC_ASSIGNED">Giáo vụ phân công</option>
                    <option value="MAKEUP">Học viên học bù</option>
                    <option value="RETAKE">Học viên học lại</option>
                    <option value="SUPPLEMENTAL">Bổ sung riêng vào lớp môn</option>
                  </UiSelect>
                </Field>
              </div>
              <SegmentedControl
                size="sm"
                ariaLabel="Phương thức chọn học viên"
                value={enrollMode}
                onChange={setEnrollMode}
                options={[
                  { value: 'cards', label: 'Chọn từ danh sách thẻ', count: pickedStudentIds.length },
                  { value: 'import', label: 'Nhập tệp CSV / Mã hàng loạt' },
                ]}
              />
            </div>

            {enrollMode === 'cards' ? (
              <div className="trn-picker-split">
                <div className="trn-picker-left">
                  <div className="trn-picker-toolbar">
                    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                      <SearchInput
                        value={candidateQuery}
                        onChange={setCandidateQuery}
                        placeholder="Tìm học viên chưa có trong lớp..."
                        label="Tìm học viên hệ thống"
                        autoFocus
                      />
                    </div>
                    {candidateStudents.length > 0 && (
                      <Btn small variant="secondary" onClick={selectAllFilteredCandidates}>
                        Chọn tất cả ({candidateStudents.length})
                      </Btn>
                    )}
                  </div>

                  <div className="trn-picker-scroll">
                    {candidateStudentsReq.loading && !candidateStudentsReq.data ? (
                      <Loading rows={4} />
                    ) : candidateStudents.length === 0 ? (
                      <EmptyState
                        title="Không còn học viên phù hợp"
                        text="Tất cả học viên khớp từ khóa đã có trong lớp hoặc thử tìm từ khóa khác."
                        icon={<IconSearch size={18} />}
                      />
                    ) : (
                      <div className="trn-picker-card-grid">
                        {candidateStudents.map((u) => {
                          const isSel = pickedSet.has(u.id);
                          const initials = u.full_name
                            .trim()
                            .split(/\s+/)
                            .slice(-2)
                            .map((w) => w[0]?.toUpperCase() || '')
                            .join('');
                          return (
                            <button
                              key={u.id}
                              type="button"
                              className={`trn-picker-card${isSel ? ' is-selected' : ''}`}
                              aria-pressed={isSel}
                              onClick={() => toggleCandidate(u.id)}
                            >
                              <span className="saas-avatar" aria-hidden="true">
                                {initials || 'HV'}
                              </span>
                              <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, paddingRight: 22 }}>
                                <strong style={{ fontSize: 13.5, lineHeight: 1.3 }}>{u.full_name}</strong>
                                {u.code && <CodeChip>{u.code}</CodeChip>}
                                <span className="t-muted t-small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {u.email}
                                </span>
                              </span>
                              <span className="trn-picker-card__check" aria-hidden="true">
                                {isSel && <IconCheck size={12} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <aside className="trn-picker-right" aria-label="Học viên đã chọn để thêm vào lớp">
                  <div className="trn-picker-right__head">
                    <span className="tabular-nums">Đã chọn ({pickedStudentIds.length})</span>
                    {pickedStudentIds.length > 0 && (
                      <button type="button" className="trn-filter-reset" onClick={() => setPickedStudentIds([])}>
                        Xóa hết
                      </button>
                    )}
                  </div>
                  {pickedStudentIds.length === 0 ? (
                    <div className="t-muted t-small" style={{ padding: '24px 8px', textAlign: 'center' }}>
                      Nhấn chọn các thẻ học viên bên trái để chuẩn bị thêm vào lớp.
                    </div>
                  ) : (
                    <div className="trn-picker-selected-list">
                      {pickedStudentIds.map((id) => {
                        const u = candidateById.get(id);
                        if (!u) return null;
                        return (
                          <div key={id} className="trn-picker-selected-chip">
                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.code ? `${u.code} · ` : ''}{u.full_name}
                            </span>
                            <button
                              type="button"
                              className="t-icon-btn"
                              aria-label={`Bỏ chọn ${u.full_name}`}
                              onClick={() => toggleCandidate(id)}
                            >
                              <IconX size={14} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </aside>
              </div>
            ) : (
              <Field
                label="Tải tệp CSV / dán danh sách mã học viên hoặc email (mỗi dòng 1 dòng hoặc cách nhau bởi dấu phẩy)"
                hint="Hỗ trợ CSV cột code/email hoặc mỗi dòng một mã học viên / email (VD: HS50101, minhanh.hs@lmsplus.edu.vn)"
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <label className="t-btn t-btn--small" style={{ cursor: 'pointer' }}>
                      Tải tệp CSV / TXT
                      <input
                        type="file"
                        accept=".csv,.txt"
                        style={{ display: 'none' }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const txt = await f.text();
                          setImportText(txt);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>
                    {importText.trim() && (() => {
                      const existingKeys = new Set((rosterReq.data?.items || []).flatMap((u) => [u.code?.toLowerCase(), u.email?.toLowerCase()].filter(Boolean)));
                      const lines = importText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                      const firstCols = lines[0] ? lines[0].split(/[,\t;]+/).map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase()) : [];
                      const codeCol = firstCols.findIndex((h) => ['code', 'student_code', 'ma', 'ma_hv'].includes(h));
                      const emailCol = firstCols.findIndex((h) => ['email'].includes(h));
                      const rawTokens =
                        lines.length > 1 && (codeCol >= 0 || emailCol >= 0)
                          ? lines.slice(1).map((l) => {
                              const cols = l.split(/[,\t;]+/).map((c) => c.trim().replace(/^"|"$/g, ''));
                              return (codeCol >= 0 ? cols[codeCol] : '') || (emailCol >= 0 ? cols[emailCol] : '');
                            }).filter(Boolean)
                          : importText.split(/[\r\n,;\t]+/).map((p) => p.trim().replace(/^"|"$/g, '')).filter((s) => s && !/^(code|student_code|email|ma_hv|stt)$/i.test(s));
                      const seen = new Set<string>();
                      let dups = 0;
                      let alreadyActive = 0;
                      const ready: string[] = [];
                      for (const tk of rawTokens) {
                        const low = tk.toLowerCase();
                        if (seen.has(low)) { dups++; continue; }
                        seen.add(low);
                        if (existingKeys.has(low)) alreadyActive++;
                        else ready.push(tk);
                      }
                      return (
                        <span className="t-small t-muted tabular-nums">
                          Xem trước: <strong>{ready.length}</strong> hợp lệ sẵn sàng · <strong>{alreadyActive}</strong> đã có trong lớp · <strong>{dups}</strong> trùng dòng
                        </span>
                      );
                    })()}
                  </div>
                  <textarea
                    className="t-input"
                    rows={5}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder={'code,full_name\nHS50201,Nguyễn An\nHS50202,Trần Bình'}
                  />
                </div>
              </Field>
            )}

            {lastImportResult && (
              <div className="m-semantic-notice">
                <div>Đã thêm mới: <strong>{lastImportResult.added.length}</strong> · Kích hoạt lại: <strong>{lastImportResult.reactivated.length}</strong> · Đã có sẵn: <strong>{lastImportResult.already_enrolled.length}</strong></div>
                {lastImportResult.not_found.length > 0 && (
                  <ul className="t-small" style={{ margin: '6px 0 0', paddingLeft: 18, color: 'var(--status-danger)' }}>
                    {lastImportResult.not_found.map((nf, idx) => (
                      <li key={idx}>Dòng không khớp tài khoản: <CodeChip>{nf}</CodeChip></li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {drawerStudent && (
        <SlideOverDrawer
          title={drawerStudent.full_name}
          subtitle={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <CodeChip>{drawerStudent.code}</CodeChip>
              <span>{drawerStudent.email}</span>
            </span>
          }
          onClose={() => setDrawerStudent(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setDrawerStudent(null)}>
                Đóng
              </Btn>
              {cls.capabilities.can_manage_roster && drawerStudent.status === 'ACTIVE' && (
                <Btn
                  variant="danger"
                  onClick={() => {
                    const target = drawerStudent;
                    setDrawerStudent(null);
                    setDropTarget({ id: target.id, name: target.full_name, source: target.enrollment_source });
                  }}
                >
                  Rút khỏi lớp
                </Btn>
              )}
            </>
          }
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Badge kind="enrollmentSource" value={drawerStudent.enrollment_source || 'ACADEMIC_ASSIGNED'} />
            {drawerStudent.status === 'DROPPED' ? (
              <Tone tone="muted">Đã rút lớp ({fmtDate(drawerStudent.dropped_at)})</Tone>
            ) : (
              <Tone tone="success">Đang theo học</Tone>
            )}
          </div>

          <div className="t-stats" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <StatCard label="Có mặt" value={drawerStudent.attendance.present} tone="success" />
            <StatCard label="Đi muộn" value={drawerStudent.attendance.late} tone={drawerStudent.attendance.late > 0 ? 'warning' : 'default'} />
            <StatCard label="Vắng (KP / CP)" value={`${drawerStudent.attendance.absent} / ${drawerStudent.attendance.excused}`} />
            <StatCard
              label="Tỷ lệ chuyên cần"
              value={fmtPct(drawerStudent.attendance.rate)}
              tone={drawerStudent.attendance.rate !== null && drawerStudent.attendance.rate < 80 ? 'danger' : 'success'}
            />
          </div>

          <Card title="Tiến độ hoàn thành bài học">
            {drawerStudent.progress.total > 0 ? (
              <ProgressMeter
                value={drawerStudent.progress.completed}
                total={drawerStudent.progress.total}
                label={`Tiến độ ${drawerStudent.full_name}`}
              />
            ) : (
              <span className="t-sub">Lớp chưa có bài học xuất bản.</span>
            )}
          </Card>

          <Card title="Theo dõi xem Video bài giảng (STRICT)">
            {drawerVideos.length === 0 ? (
              <span className="t-sub">Chưa ghi nhận lượt xem video của học viên này trong lớp.</span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {drawerVideos.map((row) => (
                  <div
                    key={row.id}
                    style={{
                      padding: 12,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5 }}>{row.lesson_title}</strong>
                      <div className="t-small t-muted tabular-nums">
                        Thực xem {Math.round(row.unique_watched_sec)}s / {Math.round(row.duration_sec)}s ({fmtPct(row.watch_pct)})
                        {row.tamper_attempts_count > 0 ? ` · Chặn tua: ${row.tamper_attempts_count}` : ''}
                      </div>
                    </div>
                    {row.is_completed ? <Tone tone="success">Đạt</Tone> : <Tone tone="info">Đang xem</Tone>}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </SlideOverDrawer>
      )}

      {staffOpen && (
        <Modal
          title="Phân công giảng viên / trợ giảng"
          onClose={() => setStaffOpen(false)}
          width={520}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setStaffOpen(false)}>Hủy</Btn>
              <Btn
                variant="primary"
                disabled={!staffUserId}
                onClick={async () => {
                  try {
                    await teachingApi.addStaff(cls.id, {
                      user_id: staffUserId,
                      staff_role: staffRole,
                      permissions: {
                        can_manage_materials: staffCanMaterials,
                        can_take_attendance: staffCanAttendance,
                      },
                    });
                    toast({ tone: 'success', title: 'Đã phân công thành viên giảng dạy' });
                    setStaffOpen(false);
                    setStaffUserId('');
                    onChanged();
                  } catch (e) {
                    toast({ tone: 'error', title: 'Không thể phân công', detail: errMsg(e) });
                  }
                }}
              >
                Lưu phân công
              </Btn>
            </>
          }
        >
          <Field label="Vai trò phân công">
            <UiSelect className="t-input" value={staffRole} onChange={(e) => { setStaffRole(e.target.value as 'CO_INSTRUCTOR' | 'TEACHING_ASSISTANT'); setStaffUserId(''); }}>
              <option value="TEACHING_ASSISTANT">Trợ giảng</option>
              <option value="CO_INSTRUCTOR">Đồng giảng dạy</option>
            </UiSelect>
          </Field>
          <Field label="Chọn nhân sự" required>
            <UiSelect className="t-input" value={staffUserId} onChange={(e) => setStaffUserId(e.target.value)}>
              <option value="">— Chọn tài khoản —</option>
              {(candidateStaffReq.data?.items || []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({u.code} - {u.email})
                </option>
              ))}
            </UiSelect>
          </Field>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32 }}>
            <input type="checkbox" checked={staffCanAttendance} onChange={(e) => setStaffCanAttendance(e.target.checked)} />
            Cho phép điểm danh buổi học của lớp
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32 }}>
            <input type="checkbox" checked={staffCanMaterials} onChange={(e) => setStaffCanMaterials(e.target.checked)} />
            Cho phép soạn nháp nội dung bài học & tài liệu
          </label>
        </Modal>
      )}

      {dropTarget && (
        <ConfirmDialog
          title="Rút học viên khỏi lớp?"
          message={
            dropTarget.source === 'COHORT_SYNCED' && cls.cohort
              ? `Học viên ${dropTarget.name} đang theo học theo danh sách dùng chung từ Lớp khóa học ${cls.cohort.code}. Thao tác này chỉ rút/miễn riêng môn học hiện tại (nếu học viên nghỉ hoặc chuyển toàn khóa, vui lòng thực hiện ở trang Lớp khóa học). Lịch sử điểm danh và tiến độ cũ vẫn được bảo toàn.`
              : `Học viên ${dropTarget.name} sẽ chuyển sang trạng thái đã rút lớp. Lịch sử điểm danh và tiến độ cũ vẫn được bảo toàn.`
          }
          confirmLabel="Xác nhận rút lớp"
          danger
          onCancel={() => setDropTarget(null)}
          onConfirm={async () => {
            await teachingApi.dropStudent(cls.id, dropTarget.id);
            setDropTarget(null);
            toast({ tone: 'success', title: 'Đã cập nhật trạng thái học viên' });
            rosterReq.reload();
            onChanged();
          }}
        />
      )}
    </div>
  );
};

// ------------------------------------------------------------------ Tab 3 & 6: Nội dung học tập & Bài tập

export const CourseContentSection: React.FC<{ cls: ClassDetail; onOpenEditClass: () => void; mode: 'content' | 'assignments' }> = ({
  cls,
  onOpenEditClass,
  mode,
}) => {
  const toast = useToast();
  const courseReq = useAsync(
    () => (cls.course ? teachingApi.course(cls.course.id) : Promise.resolve(null)),
    [cls.course?.id]
  );
  const [analyticsTarget, setAnalyticsTarget] = useState<{ id: string; title: string } | null>(null);
  const [analyticsData, setAnalyticsData] = useState<ClassQuizAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const openLessonAnalytics = async (lessonId: string, lessonTitle: string) => {
    setAnalyticsTarget({ id: lessonId, title: lessonTitle });
    setAnalyticsLoading(true);
    setAnalyticsData(null);
    try {
      const res = await teachingApi.classLessonQuizAnalytics(cls.id, lessonId);
      setAnalyticsData(res);
    } catch (err) {
      toast({ tone: 'error', title: 'Không tải được thống kê Video & Quiz', detail: errMsg(err) });
      setAnalyticsTarget(null);
    } finally {
      setAnalyticsLoading(false);
    }
  };

  if (!cls.course) {
    return (
      <Card title={mode === 'content' ? 'Nội dung học tập của lớp' : 'Bài tập và kiểm tra'}>
        <EmptyState
          title="Lớp học chưa được gắn khóa học"
          text="Liên kết lớp với một khóa học để học viên truy cập bài giảng, video tương tác, tài liệu và câu hỏi ôn tập."
          action={
            cls.capabilities.can_manage_class && (
              <Btn variant="primary" onClick={onOpenEditClass}>
                Liên kết khóa học cho lớp
              </Btn>
            )
          }
        />
      </Card>
    );
  }

  if (courseReq.loading) return <Loading rows={4} />;
  if (courseReq.error || !courseReq.data) return <ErrorState error={courseReq.error} onRetry={courseReq.reload} />;

  const course = courseReq.data;

  const analyticsModalNode = analyticsTarget && (
    <Modal
      title={`Thống kê Video & Quiz tương tác: ${analyticsTarget.title}`}
      onClose={() => setAnalyticsTarget(null)}
      width={820}
      footer={<Btn onClick={() => setAnalyticsTarget(null)}>Đóng</Btn>}
    >
      {analyticsLoading ? (
        <Loading rows={3} />
      ) : !analyticsData || analyticsData.students.length === 0 ? (
        <EmptyState title="Lớp chưa có học viên hoặc dữ liệu làm bài" />
      ) : (
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Học viên</th>
                <th>Trạng thái bài</th>
                <th>Thời lượng xem video</th>
                <th className="num">Mốc câu hỏi đã làm</th>
                <th className="num">Điểm tương tác</th>
              </tr>
            </thead>
            <tbody>
              {analyticsData.students.map((st) => (
                <tr key={st.student_id}>
                  <td>
                    <strong>{st.full_name}</strong>
                    <span className="t-sub tabular-nums" style={{ display: 'block' }}>{st.code}</span>
                  </td>
                  <td>
                    {st.lesson_status === 'COMPLETED' ? (
                      <Tone tone="success">Đã hoàn thành</Tone>
                    ) : st.lesson_status === 'IN_PROGRESS' ? (
                      <Tone tone="info">Đang học</Tone>
                    ) : (
                      <Tone tone="neutral">Chưa mở</Tone>
                    )}
                  </td>
                  <td>
                    <ProgressMeter value={st.video_watch_pct} label={`Xem video ${st.full_name}`} />
                  </td>
                  <td className="num tabular-nums">
                    {st.markers_answered}/{st.markers_total}
                  </td>
                  <td className="num tabular-nums">
                    {st.max_points > 0 ? `${st.earned_points}/${st.max_points}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );

  if (mode === 'assignments') {
    const publishedLessons = course.outline.flatMap((ch, ci) =>
      ch.lessons.map((l, li) => ({ ...l, chapterTitle: `Chương ${ci + 1}: ${ch.title}`, code: `${ci + 1}.${li + 1}` }))
    );
    const reviewGateLessons = publishedLessons.filter(
      (l) => l.completion_rule === 'REVIEW_CORRECT' || l.completion_rule === 'VIDEO_AND_QUIZ'
    );
    return (
      <>
        <Card
          title="Video Quiz tương tác, Bài kiểm tra & Bài tập theo bài học"
          actions={
            <div className="t-actions">
              <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}/studio`}>
                <IconVideo size={14} /> Lesson Studio riêng của lớp
              </Link>
              <Link className="t-btn t-btn--small" to={`/teaching/courses/${course.id}/studio`}>
                Studio khóa học gốc
              </Link>
            </div>
          }
        >
          <div className="t-notice" style={{ marginBottom: 16 }}>
            Giảng viên có thể gắn <strong>Câu hỏi theo giây trên Video</strong>, <strong>Quiz độc lập</strong> và <strong>Bài tập thực hành</strong> cho riêng lớp{' '}
            <strong>{cls.code}</strong> mà không làm ảnh hưởng các lớp khác đang dùng chung khóa <strong>{course.title}</strong>.
          </div>
          {publishedLessons.length === 0 ? (
            <EmptyState title="Khóa học chưa có bài học nào" text="Hãy tạo chương và bài học để thêm câu hỏi tương tác hoặc bài tập." />
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Bài học</th>
                    <th>Chương</th>
                    <th>Yêu cầu hoàn thành</th>
                    <th>Trạng thái</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {publishedLessons.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <strong>Bài {l.code}. {l.title}</strong>
                      </td>
                      <td>{l.chapterTitle}</td>
                      <td>
                        {l.completion_rule === 'VIDEO_AND_QUIZ' ? (
                          <Tone tone="warning">Xem Video & trả lời Quiz</Tone>
                        ) : l.completion_rule === 'REVIEW_CORRECT' ? (
                          <Tone tone="info">Bắt buộc trả lời đúng câu hỏi ôn tập</Tone>
                        ) : (
                          <span className="t-sub">Tự xác nhận hoàn thành</span>
                        )}
                      </td>
                      <td><Badge kind="lesson" value={l.publish_status} /></td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          {l.has_video_or_quiz && (
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => openLessonAnalytics(l.id, l.title)}
                              aria-label={`Xem kết quả lớp bài ${l.title}`}
                              title="Kết quả làm bài của lớp"
                            >
                              <IconChart size={15} />
                            </button>
                          )}
                          <Link
                            className="t-icon-action t-icon-action--primary"
                            to={`/teaching/classes/${cls.id}/studio?lesson=${l.id}`}
                            aria-label={`Tùy biến bài ${l.title} cho lớp`}
                            title="Tùy biến nội dung cho lớp"
                          >
                            <IconEdit size={15} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {reviewGateLessons.length > 0 && (
            <p className="t-sub" style={{ marginTop: 12 }}>
              Có <strong className="tabular-nums">{reviewGateLessons.length}</strong> bài học yêu cầu hoàn thành điều kiện kiểm tra trước khi ghi nhận xong bài.
            </p>
          )}
        </Card>
        {analyticsModalNode}
      </>
    );
  }

  return (
    <>
      <Card
        title={`Giáo trình sử dụng: ${course.title}`}
        actions={
          <>
            <Badge kind="course" value={course.status} />
            {cls.capabilities.can_manage_class && (
              <Btn small variant="ghost" onClick={onOpenEditClass}>
                Đổi khóa học liên kết
              </Btn>
            )}
            <Link className="t-btn t-btn--small t-btn--primary" to={`/teaching/classes/${cls.id}/studio`}>
              <IconVideo size={14} /> Tùy biến giáo án lớp (Studio)
            </Link>
            <Link className="t-btn t-btn--small" to={`/teaching/courses/${course.id}/studio`}>
              Studio khóa học gốc
            </Link>
          </>
        }
      >
        {course.status !== 'PUBLISHED' && (
          <div className="t-notice t-notice--warning" style={{ marginBottom: 16 }}>
            Khóa học này chưa ở trạng thái <strong>Đã xuất bản</strong>. Học viên của lớp sẽ chưa xem được bài giảng cho tới khi khóa học và bài học được xuất bản.
          </div>
        )}
        {course.outline.length === 0 ? (
          <EmptyState title="Khóa học chưa có chương bài nào" text="Mở Lesson Studio để xây dựng chương trình, tải video bài giảng và gắn câu hỏi theo giây." />
        ) : (
          course.outline.map((ch, ci) => (
            <div key={ch.id} className="t-chapter">
              <div className="t-chapter__head">
                <h3>Chương {ci + 1}. {ch.title}</h3>
                <Badge kind="lesson" value={ch.status} />
              </div>
              {ch.lessons.map((l, li) => (
                <div key={l.id} className="t-lesson-row">
                  <div className="t-lesson-row__title">
                    <Link to={`/teaching/classes/${cls.id}/studio?lesson=${l.id}`}>Bài {ci + 1}.{li + 1}. {l.title}</Link>
                    <span className="t-sub tabular-nums">{l.duration_minutes} phút</span>
                  </div>
                  <Badge kind="lesson" value={l.publish_status} />
                  {l.has_video_or_quiz && (
                    <Btn small variant="ghost" onClick={() => openLessonAnalytics(l.id, l.title)}>
                      <IconChart size={14} /> Kết quả Video & Quiz
                    </Btn>
                  )}
                  <Link className="t-btn t-btn--small" to={`/teaching/classes/${cls.id}/studio?lesson=${l.id}`}>
                    Tùy biến lớp
                  </Link>
                </div>
              ))}
            </div>
          ))
        )}
      </Card>
      {analyticsModalNode}
    </>
  );
};
