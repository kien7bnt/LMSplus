/**
 * Cấp 2 — Chi tiết Khóa học (Program Cohort Detail) với 9 tab đầy đủ (kèm Chuẩn đầu ra PLO/CLO)
 * và đồng bộ quân số xuống các Lớp môn học (Cấp 3) giữ nguyên học viên học bù/học lại.
 */
import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useBreadcrumbTrail } from '../../../layout/BreadcrumbContext';
import {
  CohortDetail,
  CohortStudentProgressRow,
  PloMappingLevel,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../api';
import {
  Badge,
  Btn,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  ProgressMeter,
  StatCard,
  UiSelect,
  errMsg,
  fmtDate,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../ui';
import { IconCheck, IconEdit, IconPlus, IconRocket } from '../../components/Icons';
import { getCohortTransitionState } from './cohortHelpers';
import {
  AddCohortStudentsModal,
  EditCohortModal,
  EditCohortSubjectClassModal,
} from './CohortModals';

const OUTCOME_LEVEL_LABELS: Record<PloMappingLevel, string> = {
  I: 'I — Giới thiệu (Introduced)',
  R: 'R — Củng cố (Reinforced)',
  M: 'M — Thành thạo (Mastered)',
};

const CohortOutcomesSection: React.FC<{ cohort: CohortDetail }> = ({ cohort }) => {
  const outcomes = cohort.outcomes;
  const grad = outcomes?.graduation_criteria || cohort.pinned_curriculum_version?.graduation_criteria || null;
  const plos = outcomes?.plos || [];
  const subjects = outcomes?.subjects || [];
  const mappings = outcomes?.mappings || [];
  const summary = outcomes?.summary;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {summary && (
        <div className="t-stats">
          <StatCard
            label="Chuẩn đầu ra Chương trình (PLO)"
            value={`${summary.covered_plos}/${summary.total_plos}`}
            hint={
              summary.total_plos > 0
                ? `${summary.coverage_pct}% đã ánh xạ CLO · ${summary.mastered_plos} đạt mức Thành thạo (M)`
                : 'Chưa khai báo PLO tại Khung chương trình'
            }
            tone={summary.total_plos > 0 && summary.uncovered_plos === 0 ? 'success' : 'warning'}
          />
          <StatCard
            label="Chuẩn đầu ra Môn học (CLO)"
            value={`${summary.mapped_clos}/${summary.total_clos}`}
            hint={`${summary.total_mappings} ánh xạ (${summary.level_counts.I} I · ${summary.level_counts.R} R · ${summary.level_counts.M} M)`}
          />
          <StatCard
            label="Điều kiện tốt nghiệp"
            value={grad ? `TB ≥ ${grad.min_avg_score} · CC ≥ ${grad.min_attendance_pct}%` : 'Theo Khung CT'}
            hint={
              grad
                ? `${grad.pass_all_mandatory ? 'Đạt 100% môn bắt buộc' : 'Linh hoạt môn bắt buộc'}${grad.certificate_template_code ? ` · ${grad.certificate_template_code}` : ''}`
                : undefined
            }
          />
        </div>
      )}

      <div
        className="m-semantic-notice"
        data-tone={outcomes && outcomes.uncovered_plos.length > 0 ? 'warning' : 'info'}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>
            {outcomes?.source === 'PINNED_SNAPSHOT'
              ? `Chuẩn đầu ra khóa học được đóng băng từ Khung chương trình (${outcomes.scope_version_label || 'bản ban hành'}) — mọi thay đổi sau này ở bản nháp Khung CT không làm lệch cam kết của khóa đang chạy.`
              : 'Đang hiển thị chuẩn đầu ra từ Khung chương trình liên kết (chưa ghim snapshot).'}
          </span>
          {outcomes && outcomes.uncovered_plos.length > 0 && (
            <span className="t-small" style={{ color: 'var(--status-warning)' }}>
              Cảnh báo độ phủ: {outcomes.uncovered_plos.length} PLO chưa có CLO đóng góp ({outcomes.uncovered_plos.map((u) => u.code).join(', ')}).
            </span>
          )}
          {grad?.extra_requirements && grad.extra_requirements.length > 0 && (
            <span className="t-small t-muted">
              Yêu cầu bổ sung: {grad.extra_requirements.join(' · ')}
            </span>
          )}
        </div>
        <Link className="t-btn t-btn--sm" to={`/teaching/curricula/${cohort.curriculum?.id || ''}?tab=plo-matrix`}>
          Mở PLO – CLO tại Khung CT
        </Link>
      </div>

      <Card
        title={`1. Chuẩn đầu ra Chương trình (PLO) (${plos.length})`}
        actions={
          outcomes?.scope_version_label ? (
            <span className="edu-code">Phiên bản {outcomes.scope_version_label}</span>
          ) : undefined
        }
      >
        {plos.length === 0 ? (
          <EmptyState
            title="Khóa học chưa có Chuẩn đầu ra (PLO)"
            text="Hãy khai báo Chuẩn đầu ra Chương trình (PLO) và ánh xạ với CLO của các môn học trong Khung chương trình."
            action={
              <Link className="t-btn t-btn--primary" to={`/teaching/curricula/${cohort.curriculum?.id || ''}?tab=plo-matrix`}>
                Thiết lập Chuẩn đầu ra tại Khung CT
              </Link>
            }
          />
        ) : (
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Mã PLO</th>
                  <th>Tên &amp; Mô tả Chuẩn đầu ra</th>
                  <th>Mức đánh giá</th>
                  <th>Minh chứng kỳ vọng</th>
                  <th className="t-num-col">CLO đóng góp</th>
                </tr>
              </thead>
              <tbody>
                {plos.map((p) => (
                  <tr key={p.plo_id}>
                    <td><span className="t-code-plain tabular-nums">{p.code}</span></td>
                    <td>
                      <strong>{p.title || p.code}</strong>
                      {p.description && (
                        <div className="t-small t-muted" style={{ maxWidth: '68ch', marginTop: 4 }}>
                          {p.description}
                        </div>
                      )}
                    </td>
                    <td className="t-small t-nowrap">{p.assessment_level || '—'}</td>
                    <td className="t-small">{p.evidence || '—'}</td>
                    <td className="t-num-col tabular-nums">
                      <span className={`t-badge ${p.is_covered ? 't-badge--success' : 't-badge--warning'}`}>
                        {p.mapped_clos_count} CLO ({p.courses_count} môn)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="2. Chuẩn đầu ra từng Môn học (CLO) &amp; Ma trận đóng góp PLO – CLO">
        {subjects.length === 0 ? (
          <EmptyState title="Khung chương trình chưa có môn học" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {subjects.map((sub) => {
              const linkedCls = cohort.subject_classes.find((sc) => sc.course_id === sub.course_id);
              return (
                <div
                  key={sub.course_id}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 16,
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="edu-code tabular-nums">{sub.course_code}</span>
                      <strong>{sub.course_title}</strong>
                      <span className="t-version-pill tabular-nums">
                        {sub.course_version_label || (sub.course_version_number ? `v${sub.course_version_number}.0` : 'Môn học')}
                      </span>
                    </div>
                    <div className="t-actions">
                      {linkedCls && (
                        <Link to={`/teaching/classes/${linkedCls.id}`} className="t-btn t-btn--sm">
                          Lớp: {linkedCls.code}
                        </Link>
                      )}
                      <Link to={`/teaching/courses/${sub.course_id}`} className="t-btn t-btn--sm t-btn--ghost">
                        Chi tiết môn
                      </Link>
                    </div>
                  </div>

                  {sub.clos.length === 0 ? (
                    <p className="t-small t-muted" style={{ margin: 0 }}>
                      Môn học này chưa khai báo CLO ở phiên bản đã ghim.
                    </p>
                  ) : (
                    <div className="t-table-wrap">
                      <table className="t-table">
                        <thead>
                          <tr>
                            <th>CLO môn học</th>
                            {plos.map((p) => (
                              <th key={p.plo_id} className="t-num-col" title={p.description}>
                                <span className="edu-code">{p.code}</span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sub.clos.map((clo) => (
                            <tr key={clo.id}>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span className="t-code-plain tabular-nums">{clo.code}</span>
                                  <strong>{clo.title || clo.code}</strong>
                                  {clo.bloom_level && <span className="t-muted t-small">({clo.bloom_level})</span>}
                                </div>
                                {clo.description && (
                                  <div className="t-small t-muted" style={{ maxWidth: '68ch', marginTop: 4 }}>
                                    {clo.description}
                                  </div>
                                )}
                              </td>
                              {plos.map((p) => {
                                const cell = mappings.find(
                                  (m) =>
                                    m.plo_id === p.plo_id &&
                                    (m.clo_id === clo.id ||
                                      (m.course_id === sub.course_id &&
                                        String((m as { clo_code?: string }).clo_code || '').toUpperCase() === String(clo.code || '').toUpperCase()))
                                );
                                return (
                                  <td key={p.plo_id} className="t-num-col tabular-nums">
                                    {cell ? (
                                      <span
                                        className="t-code-plain tabular-nums"
                                        title={[
                                          OUTCOME_LEVEL_LABELS[cell.mapping_level],
                                          cell.contribution_weight ? `Trọng số ${cell.contribution_weight}%` : '',
                                          cell.assessment_method ? `Đánh giá: ${cell.assessment_method}` : '',
                                          cell.evidence ? `Minh chứng: ${cell.evidence}` : '',
                                        ].filter(Boolean).join(' · ')}
                                      >
                                        {cell.mapping_level}
                                        {cell.contribution_weight ? ` (${cell.contribution_weight}%)` : ''}
                                      </span>
                                    ) : (
                                      <span className="t-muted">—</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};

export const CohortDetailPage: React.FC = () => {
  const { cohortId = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const push = (title: string, detail = '', tone: 'success' | 'error' | 'info' = 'info') => toast({ title, detail: detail || undefined, tone });
  const detail = useAsync(() => masterApi.getCohort(cohortId), [cohortId]);
  useBreadcrumbTrail(detail.data ? [{ label: detail.data.code }] : []);
  const allCohorts = useAsync(() => masterApi.listCohorts({ page_size: 100 }), []);
  const tab = sp.get('tab') || 'students';
  const setTab = (nextTab: string) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'students') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };
  const [busyAction, setBusyAction] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [openingClass, setOpeningClass] = useState<CohortDetail['subject_classes'][number] | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<CohortStudentProgressRow | null>(null);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [transferTarget, setTransferTarget] = useState<CohortStudentProgressRow | null>(null);
  const [targetCohortId, setTargetCohortId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [editingCohort, setEditingCohort] = useState(false);

  if (detail.loading) return <div className="t-page"><Loading rows={6} /></div>;
  if (detail.error) return <div className="t-page"><ErrorState error={detail.error} onRetry={detail.reload} /></div>;
  const c: CohortDetail = detail.data!;

  const otherCohorts = (allCohorts.data?.items || []).filter((x) => x.id !== c.id);
  const transition = getCohortTransitionState(c.status, c.start_date, c.end_date);

  const handleTransitionStatus = async (nextStatus: 'ACTIVE' | 'COMPLETED') => {
    setBusyAction(true);
    try {
      await masterApi.updateCohort(c.id, { status: nextStatus });
      push(
        nextStatus === 'ACTIVE' ? 'Đã chuyển khóa học sang Đang đào tạo' : 'Đã chuyển khóa học sang Hoàn thành',
        '',
        'success'
      );
      detail.reload();
    } catch (ex) {
      push('Không chuyển được trạng thái khóa học', errMsg(ex), 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const file = await masterApi.exportCohortStudents(c.id);
      saveBlob(file);
    } catch (ex) {
      push('Không thể xuất CSV', errMsg(ex), 'error');
    }
  };

  const handleSyncMissingClasses = async () => {
    setBusyAction(true);
    try {
      const res = await masterApi.generateCohortClasses(c.id);
      push(
        'Đã đồng bộ lớp môn học theo Khung chương trình',
        res.created.length > 0
          ? `Đã tạo thêm ${res.created.length} lớp môn học còn thiếu từ khung.`
          : 'Khóa học đã có đủ toàn bộ lớp môn học tương ứng với Khung chương trình.',
        'success'
      );
      detail.reload();
    } catch (ex) {
      push('Không thể đồng bộ lớp môn học', errMsg(ex), 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const navItems: Array<{ id: string; label: string; count?: number }> = [
    { id: 'students', label: 'Học viên', count: c.students.length },
    { id: 'curriculum', label: 'Khung chương trình', count: c.curriculum_subjects.length },
    { id: 'outcomes', label: 'Chuẩn đầu ra', count: c.outcomes?.plos?.length ?? 0 },
    { id: 'classes', label: 'Lớp môn học', count: c.subject_classes.length },
    { id: 'instructors', label: 'Giảng viên', count: c.instructors.length },
    { id: 'schedule', label: 'Lịch học', count: c.schedule.length },
    { id: 'progress', label: 'Tiến độ', count: c.progress.length },
    { id: 'statistics', label: 'Thống kê' },
    { id: 'audit', label: 'Nhật ký', count: c.audit_logs.length },
  ];

  return (
    <div className="t-page">
      <PageHeader
        title={
          <span className="t-title-inline">
            {c.title} <Badge kind="cohort" value={c.status} />
          </span>
        }
        subtitle={`Khung: ${c.curriculum?.title || '—'}${c.curriculum_version_label || c.pinned_curriculum_version?.version_label ? ` (${c.curriculum_version_label || c.pinned_curriculum_version?.version_label})` : ''} · ${c.academic_year || ''} · ${c.semester || ''} · Sĩ số thực ${c.statistics.distinct_active_students} học viên`}
        actions={
          c.capabilities.can_manage ? (
            <>
              {c.status === 'DRAFT' && (
                <Btn
                  variant="secondary"
                  loading={busyAction}
                  disabled={!transition.canStart}
                  title={transition.startBlockedReason || 'Chuyển khóa học sang trạng thái Đang đào tạo'}
                  onClick={() => handleTransitionStatus('ACTIVE')}
                >
                  <IconCheck size={15} /> Chuyển sang Đang đào tạo
                </Btn>
              )}
              {c.status === 'ACTIVE' && (
                <Btn
                  variant="secondary"
                  loading={busyAction}
                  disabled={!transition.canComplete}
                  title={transition.completeBlockedReason || 'Chuyển khóa học sang trạng thái Hoàn thành'}
                  onClick={() => handleTransitionStatus('COMPLETED')}
                >
                  <IconCheck size={15} /> Chuyển sang Hoàn thành
                </Btn>
              )}
              <Btn onClick={() => setEditingCohort(true)}>
                Cập nhật khóa
              </Btn>
            </>
          ) : undefined
        }
      />

      <div className="t-split">
        <nav className="t-sidenav" aria-label="Mục quản lý khóa học">
          {navItems.map((s) => (
            <button key={s.id} type="button" aria-current={tab === s.id} onClick={() => setTab(s.id)}>
              {s.label}
              <span className="t-sub tabular-nums" style={{ margin: 0 }}>
                {s.count !== undefined ? s.count : ''}
              </span>
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {tab === 'students' && (
            <Card
              title="Danh sách học viên cấp khóa học"
              actions={
                <div className="t-actions">
                  <Btn small onClick={handleExportCsv}>Xuất CSV</Btn>
                  {c.capabilities.can_manage && (
                    <Btn small variant="primary" onClick={() => setImportOpen(true)} icon={<IconPlus size={14} />}>Thêm học viên</Btn>
                  )}
                </div>
              }
            >
              <div className="m-semantic-notice" style={{ marginBottom: 16 }}>
                {c.statistics.no_double_counting_note}
              </div>
              {c.students.length === 0 ? (
                <EmptyState
                  title="Chưa có học viên nào trong khóa học"
                  text="Chọn từ danh sách học viên hoặc import mã học viên / email tại đây — các Lớp môn học trực thuộc sẽ tự động dùng chung danh sách này."
                  action={
                    c.capabilities.can_manage ? (
                      <Btn variant="primary" onClick={() => setImportOpen(true)} icon={<IconPlus size={16} />}>Thêm học viên</Btn>
                    ) : undefined
                  }
                />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table t-sub-compact">
                    <thead>
                      <tr>
                        <th>Học viên</th>
                        <th>Trạng thái</th>
                        <th className="t-num-col">Chuyên cần</th>
                        <th>Tiến độ tổng</th>
                        <th>Ngày vào</th>
                        <th className="t-actions-col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.students.map((s) => (
                        <tr key={s.student_id}>
                          <td style={{ minWidth: 190 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="t-code-plain tabular-nums">{s.code}</span>
                              <strong className="t-nowrap">{s.full_name}</strong>
                            </div>
                            <div className="t-sub t-nowrap" style={{ margin: '2px 0 0' }}>{s.email}</div>
                          </td>
                          <td><Badge kind="cohortStudent" value={s.status} /></td>
                          <td className="t-num-col tabular-nums">{s.attendance_rate !== null ? `${s.attendance_rate}%` : '—'}</td>
                          <td style={{ minWidth: 112 }}><ProgressMeter value={s.completed_lessons} total={Math.max(1, s.total_lessons)} /></td>
                          <td className="tabular-nums t-nowrap">{fmtDate(s.enrolled_at)}</td>
                          <td className="t-actions-col">
                            {c.capabilities.can_manage && s.status === 'ACTIVE' && (
                              <div className="t-actions">
                                <Btn small onClick={() => { setTransferTarget(s); setTargetCohortId(otherCohorts[0]?.id || ''); }}>
                                  Chuyển khóa
                                </Btn>
                                <Btn small variant="ghost" onClick={() => setWithdrawTarget(s)} title="Rút khỏi khóa">
                                  Rút khỏi khóa
                                </Btn>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'curriculum' && (
            <Card
              title="Môn học thuộc Khung chương trình (Snapshot đã ghim)"
              actions={
                c.pinned_curriculum_version ? (
                  <span className="edu-code">
                    Phiên bản {c.pinned_curriculum_version.version_label}
                  </span>
                ) : (
                  <span className="t-badge t-badge--warning">Dữ liệu cũ chưa ghim snapshot</span>
                )
              }
              padded={false}
            >
              {c.curriculum_subjects.length === 0 ? (
                <div style={{ padding: 24 }}>
                  <EmptyState title="Khung chương trình chưa có môn học" />
                </div>
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table t-course-table">
                    <thead>
                      <tr>
                        <th>Giai đoạn / Học kỳ</th>
                        <th>Mã môn</th>
                        <th>Tên môn</th>
                        <th className="t-num-col">Số tiết</th>
                        <th className="t-num-col">Số giờ</th>
                        <th>Phiên bản</th>
                        <th>Trạng thái</th>
                        <th>Loại</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.curriculum_subjects.map((cs) => {
                        const stageText = cs.stage_title
                          ? (cs.stage_code ? `${cs.stage_code} · ${cs.stage_title}` : cs.stage_title)
                          : `Học kỳ ${cs.semester_order}`;
                        const verText =
                          cs.course_version_label ||
                          cs.course_version_code ||
                          (cs.course_version_number ? `v${cs.course_version_number}.0` : null) ||
                          (cs.latest_version_number ? `v${cs.latest_version_number}.0` : 'v2026.1');
                        return (
                          <tr key={cs.id}>
                            <td>
                              <strong>{stageText}</strong>
                            </td>
                            <td>
                              <span className="t-code-plain tabular-nums">{cs.course_code}</span>
                            </td>
                            <td>
                              <Link to={`/teaching/courses/${cs.course_id}`} className="t-course-table__link">
                                <strong>{cs.course_title}</strong>
                              </Link>
                            </td>
                            <td className="t-num-col tabular-nums t-nowrap">{cs.planned_periods} tiết</td>
                            <td className="t-num-col tabular-nums t-nowrap">{cs.planned_hours} giờ</td>
                            <td>
                              <span className="t-version-pill tabular-nums">{verText}</span>
                            </td>
                            <td>
                              {cs.course_status ? <Badge kind="course" value={cs.course_status} /> : '—'}
                            </td>
                            <td className="t-nowrap">{cs.is_mandatory ? 'Bắt buộc' : 'Tự chọn'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'outcomes' && <CohortOutcomesSection cohort={c} />}

          {tab === 'classes' && (
            <Card
              title={`Lớp môn học theo Khung chương trình (${c.subject_classes.length}/${c.curriculum_subjects.length} môn)`}
              actions={
                c.capabilities.can_manage && c.subject_classes.length < c.curriculum_subjects.length ? (
                  <Btn small variant="primary" loading={busyAction} onClick={handleSyncMissingClasses} icon={<IconPlus size={14} />}>
                    Sinh đủ {c.curriculum_subjects.length} lớp môn từ Khung
                  </Btn>
                ) : undefined
              }
            >
              <div className="m-semantic-notice" style={{ marginBottom: 16 }}>
                Mỗi môn học được đóng gói trong Khung chương trình tương ứng với đúng 1 lớp môn học của khóa (không tạo lẻ hoặc xóa bớt từng lớp).
              </div>
              {c.subject_classes.length === 0 ? (
                <EmptyState
                  title="Chưa đồng bộ lớp môn học nào từ Khung chương trình"
                  text="Khóa học này chưa có lớp môn đồng bộ từ khung chương trình. Nhấn nút bên dưới để khởi tạo đủ lớp môn theo khung."
                  action={
                    c.capabilities.can_manage && c.curriculum_subjects.length > 0 ? (
                      <Btn variant="primary" loading={busyAction} onClick={handleSyncMissingClasses} icon={<IconPlus size={16} />}>
                        Sinh đủ {c.curriculum_subjects.length} lớp môn từ Khung
                      </Btn>
                    ) : undefined
                  }
                />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Mã lớp</th>
                        <th>Môn học &amp; Lớp môn</th>
                        <th>Phiên bản gắn (Snapshot)</th>
                        <th className="t-nowrap">Ngày bắt đầu</th>
                        <th className="t-nowrap">Ngày kết thúc</th>
                        <th>Trạng thái</th>
                        {c.capabilities.can_manage && <th className="t-actions-col">Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {c.subject_classes.map((sc) => {
                        const isDraft = sc.status === 'DRAFT';
                        return (
                          <tr key={sc.id}>
                            <td><span className="t-code-plain tabular-nums">{sc.code}</span></td>
                            <td>
                              <Link to={`/teaching/classes/${sc.id}`} className="t-row-link"><strong>{sc.title}</strong></Link>
                              <div className="t-muted t-small">{sc.course_code} · GV: {sc.instructor_name}</div>
                            </td>
                            <td>
                              <span className="t-code-plain tabular-nums">{sc.pinned_version_label}</span>
                              {sc.has_newer_version && <div className="t-small t-muted">Đã có bản v{sc.latest_version_number}.0 mới hơn</div>}
                            </td>
                            <td className="tabular-nums t-nowrap">{sc.start_date ? fmtDate(sc.start_date) : '—'}</td>
                            <td className="tabular-nums t-nowrap">{sc.end_date ? fmtDate(sc.end_date) : '—'}</td>
                            <td><Badge kind="class" value={sc.status} /></td>
                            {c.capabilities.can_manage && (
                              <td className="t-actions-col">
                                <div className="t-actions" style={{ justifyContent: 'flex-end' }}>
                                  <button
                                    type="button"
                                    className="t-icon-btn"
                                    title="Sửa lớp môn học"
                                    aria-label={`Sửa lớp ${sc.code}`}
                                    onClick={() => setEditingClass(sc)}
                                  >
                                    <IconEdit size={16} />
                                  </button>
                                  {isDraft && (
                                    <button
                                      type="button"
                                      className="t-icon-btn"
                                      title="Mở lớp (chuyển sang Đang học)"
                                      aria-label={`Mở lớp ${sc.code}`}
                                      onClick={() => setOpeningClass(sc)}
                                    >
                                      <IconRocket size={16} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'instructors' && (
            <Card title="Đội ngũ giảng viên giảng dạy trong khóa">
              {c.instructors.length === 0 ? (
                <EmptyState title="Chưa phân công giảng viên" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Họ tên giảng viên</th>
                        <th>Email</th>
                        <th>Vai trò</th>
                        <th>Các lớp môn phụ trách</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(c.instructors || []).map((ins) => {
                        const codes = Array.isArray(ins.class_codes)
                          ? ins.class_codes
                          : (ins as { class_code?: string }).class_code
                            ? [(ins as { class_code?: string }).class_code!]
                            : [];
                        return (
                          <tr key={`${ins.id}-${ins.staff_role}`}>
                            <td><strong>{ins.full_name}</strong></td>
                            <td>{ins.email}</td>
                            <td><Badge kind="staffRole" value={ins.staff_role} /></td>
                            <td>{codes.length > 0 ? codes.join(', ') : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'schedule' && (
            <Card title="Lịch học hợp nhất của toàn bộ Lớp môn học trong khóa">
              {c.schedule.length === 0 ? (
                <EmptyState title="Chưa có buổi học nào được lên lịch" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Lớp môn học</th>
                        <th>Buổi học</th>
                        <th>Hình thức</th>
                        <th>Phòng / Link</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.schedule.map((ses) => (
                        <tr key={ses.id}>
                          <td className="tabular-nums">{fmtDateTime(ses.start_at)}</td>
                          <td><Link to={`/teaching/classes/${ses.class_id}`} className="t-row-link"><span className="t-code-plain tabular-nums">{ses.class_code}</span></Link></td>
                          <td>{ses.title}</td>
                          <td><Badge kind="delivery" value={ses.delivery_mode} /></td>
                          <td>{ses.room_or_link || '—'}</td>
                          <td><Badge kind="sessionStatus" value={ses.session_status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'progress' && (
            <Card title="Tiến độ học tập từng học viên trên toàn Khóa">
              {c.progress.length === 0 ? (
                <EmptyState title="Chưa có học viên đang theo học" />
              ) : (
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Mã HV</th>
                        <th>Học viên</th>
                        <th>Bài đã hoàn thành</th>
                        <th>Tỷ lệ hoàn thành</th>
                        <th>Chuyên cần</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.progress.map((p) => (
                        <tr key={p.student_id}>
                          <td><span className="t-code-plain tabular-nums">{p.code}</span></td>
                          <td><strong className="t-nowrap">{p.full_name}</strong></td>
                          <td className="tabular-nums">{p.completed_lessons}/{p.total_lessons}</td>
                          <td><ProgressMeter value={p.completion_pct} /></td>
                          <td className="tabular-nums">{p.attendance_rate !== null ? `${p.attendance_rate}%` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'statistics' && (
            <div className="t-stats">
              <StatCard label="Sĩ số thực tế" value={c.statistics.distinct_active_students} hint="Không đếm trùng giữa các lớp môn" tone="success" />
              <StatCard label="Đã đồng bộ xuống lớp môn" value={c.statistics.distinct_synced_to_classes} />
              <StatCard label="Học bù / Bổ sung riêng" value={c.statistics.distinct_extra_subject_students} tone="warning" />
              <StatCard label="Lớp môn học trực thuộc" value={c.statistics.subject_classes_count} />
              <StatCard label="Hoàn thành trung bình" value={`${c.statistics.avg_completion_pct}%`} />
              <StatCard label="Đã chuyển / rút" value={`${c.statistics.transferred_count} chuyển · ${c.statistics.withdrawn_count} rút`} />
            </div>
          )}

          {tab === 'audit' && (
            <Card title="Nhật ký vận hành khóa học">
              {c.audit_logs.length === 0 ? (
                <EmptyState title="Chưa có nhật ký thao tác" />
              ) : (
                <ul className="t-list">
                  {c.audit_logs.map((l) => (
                    <li key={l.id} className="t-list-item">
                      <div>
                        <strong>{l.action}</strong>
                        <div className="t-muted t-small">{l.actor_name} · {fmtDateTime(l.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>

      {importOpen && (
        <AddCohortStudentsModal
          cohort={c}
          onClose={() => setImportOpen(false)}
          onAdded={() => {
            setImportOpen(false);
            detail.reload();
          }}
        />
      )}

      {withdrawTarget && (
        <Modal
          title={`Rút học viên ${withdrawTarget.full_name} khỏi khóa`}
          onClose={() => setWithdrawTarget(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setWithdrawTarget(null)} disabled={busyAction}>Hủy</Btn>
              <Btn
                variant="danger"
                loading={busyAction}
                onClick={async () => {
                  setBusyAction(true);
                  try {
                    await masterApi.withdrawCohortStudent(c.id, withdrawTarget.student_id, withdrawReason);
                    push('Đã rút học viên khỏi khóa', 'Các lớp môn học trực thuộc khóa đã tự động cập nhật.', 'info');
                    setWithdrawTarget(null);
                    setWithdrawReason('');
                    detail.reload();
                  } catch (ex) {
                    push('Thao tác thất bại', errMsg(ex), 'error');
                  } finally {
                    setBusyAction(false);
                  }
                }}
              >
                Xác nhận rút học viên
              </Btn>
            </>
          }
        >
          <p>Các lớp môn học dùng chung danh sách từ khóa sẽ tự động chuyển trạng thái học viên sang Rút khỏi lớp (không xóa lịch sử điểm danh hay tiến độ cũ). Ghi danh học bù/bổ sung riêng vẫn được giữ nguyên.</p>
          <Field label="Lý do rút khỏi khóa" wide>
            <input className="t-input" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} maxLength={300} placeholder="Nhập lý do rút học viên..." />
          </Field>
        </Modal>
      )}

      {transferTarget && (
        <Modal
          title={`Chuyển ${transferTarget.full_name} sang khóa học khác`}
          onClose={() => setTransferTarget(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setTransferTarget(null)} disabled={busyAction}>Hủy</Btn>
              <Btn
                variant="primary"
                loading={busyAction}
                disabled={!targetCohortId}
                onClick={async () => {
                  setBusyAction(true);
                  try {
                    await masterApi.transferCohortStudent(c.id, transferTarget.student_id, targetCohortId, transferReason);
                    push('Đã chuyển khóa học', '', 'success');
                    setTransferTarget(null);
                    setTransferReason('');
                    detail.reload();
                  } catch (ex) {
                    push('Chuyển khóa thất bại', errMsg(ex), 'error');
                  } finally {
                    setBusyAction(false);
                  }
                }}
              >
                Xác nhận chuyển khóa
              </Btn>
            </>
          }
        >
          {otherCohorts.length === 0 ? (
            <EmptyState title="Không có khóa học đích khác" text="Vui lòng tạo ít nhất một khóa học khác trước khi chuyển." />
          ) : (
            <div className="t-form-grid">
              <Field label="Chọn khóa học đích" required wide>
                <UiSelect className="t-input" value={targetCohortId} onChange={(e) => setTargetCohortId(e.target.value)}>
                  {otherCohorts.map((o) => (
                    <option key={o.id} value={o.id}>{o.code} - {o.title}</option>
                  ))}
                </UiSelect>
              </Field>
              <Field label="Lý do chuyển khóa" wide>
                <input className="t-input" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} maxLength={300} placeholder="Nhập lý do chuyển khóa..." />
              </Field>
            </div>
          )}
        </Modal>
      )}

      {editingCohort && (
        <EditCohortModal
          cohort={c}
          onClose={() => setEditingCohort(false)}
          onSaved={() => {
            setEditingCohort(false);
            detail.reload();
          }}
        />
      )}

      {editingClass && (
        <EditCohortSubjectClassModal
          cohort={c}
          subjectClass={editingClass}
          onClose={() => setEditingClass(null)}
          onSaved={() => {
            setEditingClass(null);
            detail.reload();
          }}
        />
      )}

      {openingClass && (
        <ConfirmDialog
          title={`Mở lớp môn học ${openingClass.code}?`}
          message={`Lớp "${openingClass.title}" sẽ chuyển từ trạng thái Nháp sang Đang học và đồng bộ danh sách học viên của khóa ${c.code}.`}
          confirmLabel="Mở lớp"
          onCancel={() => setOpeningClass(null)}
          onConfirm={async () => {
            try {
              await teachingApi.updateClass(openingClass.id, { status: 'ACTIVE' });
              push('Đã mở lớp môn học', openingClass.title, 'success');
              setOpeningClass(null);
              detail.reload();
            } catch (ex) {
              push('Không thể mở lớp môn học', errMsg(ex), 'error');
            }
          }}
        />
      )}
    </div>
  );
};
