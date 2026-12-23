import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApexOptions } from 'apexcharts';
import {
  TeachingHoursAnalytics,
  TeachingTimesheetItem,
  TeachingTimesheetLineItem,
  masterApi,
  saveBlob,
  teachingApi,
} from '../../api';
import { ApexChart, getChartPalette } from '../../components/ApexChart';
import { Badge,
  Btn,
  Card,
  CodeChip,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  Modal,
  PageHeader,
  SearchableSelect,
  StatCard,
  Tabs,
  Tone,
  errMsg,
  fmtDateTime,
  fmtDecimal,
  label,
  todayVn,
  useAsync,
  useToast, UiSelect } from '../../ui';
import { IconBolt, IconCheck, IconCheckSquare, IconDownload, IconEdit, IconEye, IconHelpCircle, IconLock } from '../../components/Icons';

export const TeachingHoursPage: React.FC = () => {
  const [sp, setSp] = useSearchParams();
  const toast = useToast();
  const currentMonth = todayVn().slice(0, 7);
  const [periodMonth, setPeriodMonth] = useState(currentMonth);
  const rawTab = sp.get('tab');
  const tab: 'analytics' | 'timesheets' | 'quotas' =
    rawTab === 'timesheets' || rawTab === 'quotas' ? rawTab : 'analytics';
  const setTab = (nextTab: 'analytics' | 'timesheets' | 'quotas') => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'analytics') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };

  const [instructorId, setInstructorId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [includeFuture, setIncludeFuture] = useState(false);
  const [timesheetStatusFilter, setTimesheetStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'LOCKED'>('ALL');

  const meReq = useAsync(() => teachingApi.me(), []);
  const coursesReq = useAsync(() => teachingApi.courses({ page_size: 100 }), []);
  const facilitiesReq = useAsync(() => masterApi.getFacilitiesOverview(), []);

  const isStaffOrAdmin = Boolean(
    meReq.data?.user.roles.some((r) => r === 'ADMIN' || r === 'ACADEMIC_STAFF')
  );

  const analyticsReq = useAsync(
    () =>
      masterApi.getTeachingHoursAnalytics({
        period_month: periodMonth,
        instructor_id: isStaffOrAdmin && instructorId ? instructorId : undefined,
        course_id: courseId || undefined,
        include_future: includeFuture ? 'true' : undefined,
      }),
    [periodMonth, instructorId, courseId, includeFuture, isStaffOrAdmin]
  );

  const timesheetsReq = useAsync(
    () => masterApi.listTeachingTimesheets({ period_month: periodMonth }),
    [periodMonth]
  );

  const quotasReq = useAsync(
    () => (tab === 'quotas' ? masterApi.listInstructorQuotas({ period_key: periodMonth }) : Promise.resolve(null)),
    [tab, periodMonth]
  );

  // Modals
  const [recordTarget, setRecordTarget] = useState<TeachingHoursAnalytics['sessions'][number] | null>(null);
  const [reviewSheet, setReviewSheet] = useState<{ sheet: TeachingTimesheetItem; mode: 'CONFIRM' | 'DISPUTE' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [detailSheet, setDetailSheet] = useState<(TeachingTimesheetItem & { items: TeachingTimesheetLineItem[] }) | null>(null);
  const [busy, setBusy] = useState(false);

  const handleGenerateTimesheets = async () => {
    setBusy(true);
    try {
      const r = await masterApi.generateTeachingTimesheets({ period_month: periodMonth });
      toast({
        tone: 'success',
        title: `Đã tổng hợp ${r.generated_count} bảng giờ giảng kỳ ${periodMonth}`,
        detail: r.skipped_locked_ids.length ? `Giữ nguyên ${r.skipped_locked_ids.length} bảng đã khóa sổ.` : 'Đã gửi thông báo để giảng viên kiểm tra xác nhận.',
      });
      timesheetsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể tổng hợp bảng giờ giảng', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleExportFinanceCsv = async () => {
    try {
      const res = await masterApi.exportFinanceTimesheetsCsv(periodMonth);
      saveBlob(res);
      toast({ tone: 'success', title: `Đã xuất tệp CSV chuyển Tài chính kỳ ${periodMonth}` });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể xuất dữ liệu Tài chính', detail: errMsg(ex) });
    }
  };

  const submitTeacherReview = async () => {
    if (!reviewSheet) return;
    setBusy(true);
    try {
      await masterApi.teacherReviewTimesheet(reviewSheet.sheet.id, {
        decision: reviewSheet.mode,
        teacher_note: reviewNote.trim() || undefined,
      });
      toast({
        tone: 'success',
        title: reviewSheet.mode === 'CONFIRM' ? 'Đã xác nhận bảng giờ giảng' : 'Đã gửi phản hồi sai sót tới Giáo vụ',
      });
      setReviewSheet(null);
      setReviewNote('');
      timesheetsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể gửi phản hồi', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (id: string) => {
    setBusy(true);
    try {
      await masterApi.approveTimesheet(id, { review_note: `Duyệt bảng giờ giảng kỳ ${periodMonth}` });
      toast({ tone: 'success', title: 'Đã duyệt bảng giờ giảng' });
      timesheetsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Chưa thể duyệt bảng giờ giảng', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async (id: string) => {
    setBusy(true);
    try {
      const locked = await masterApi.lockTimesheet(id);
      toast({
        tone: 'success',
        title: 'Đã khóa sổ & chuyển Tài chính tính thù lao',
        detail: `Mã lô Tài chính: ${locked.finance_batch_code}`,
      });
      timesheetsReq.reload();
      analyticsReq.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể khóa sổ', detail: errMsg(ex) });
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const d = await masterApi.getTeachingTimesheetDetail(id);
      setDetailSheet(d);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tải được chi tiết bảng công', detail: errMsg(ex) });
    }
  };

  const stats = analyticsReq.data;

  const hoursChartOptions = useMemo<ApexOptions>(() => {
    const p = getChartPalette();
    const rows = stats?.by_instructor || [];
    return {
      chart: { type: 'bar', stacked: true },
      colors: [p.chart1, p.chart2, p.chart3],
      plotOptions: {
        bar: {
          horizontal: false,
          columnWidth: rows.length <= 3 ? '36%' : '52%',
          borderRadius: 4,
          borderRadiusApplication: 'end',
        },
      },
      dataLabels: { enabled: false },
      legend: {
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '12px',
        labels: { colors: p.textSecondary },
      },
      xaxis: {
        categories: rows.map((r) => r.instructor_name),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: { colors: p.textPrimary, fontSize: '12px', fontWeight: 500 },
          trim: true,
          maxHeight: 60,
        },
      },
      yaxis: {
        labels: {
          style: { colors: p.textMuted, fontSize: '11px' },
          formatter: (v: number) => `${Math.round(v)}`,
        },
        title: { text: 'Số tiết', style: { color: p.textMuted, fontSize: '11px', fontWeight: 500 } },
      },
      tooltip: {
        shared: true,
        intersect: false,
        y: { formatter: (v: number) => `${fmtDecimal(v, 1)} tiết` },
      },
    };
  }, [stats?.by_instructor]);

  const hoursChartSeries = useMemo(() => {
    const rows = stats?.by_instructor || [];
    return [
      { name: 'Lý thuyết', data: rows.map((r) => r.theory_periods) },
      { name: 'Thực hành', data: rows.map((r) => r.practice_periods) },
      { name: 'Trực tuyến', data: rows.map((r) => r.online_periods) },
    ];
  }, [stats?.by_instructor]);

  const analyticsFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (instructorId) {
      const ins = (facilitiesReq.data?.instructors || []).find((x) => x.id === instructorId);
      chips.push({ key: 'ins', label: 'Giảng viên', valueLabel: ins ? ins.full_name : instructorId, onRemove: () => setInstructorId('') });
    }
    if (courseId) {
      const cr = (coursesReq.data?.items || []).find((x) => x.id === courseId);
      chips.push({ key: 'course', label: 'Môn học', valueLabel: cr ? `${cr.code} - ${cr.title}` : courseId, onRemove: () => setCourseId('') });
    }
    return chips;
  }, [instructorId, courseId, facilitiesReq.data?.instructors, coursesReq.data?.items]);

  const timesheetItems = timesheetsReq.data?.items || [];
  const filteredTimesheets = useMemo(() => {
    return timesheetItems.filter((ts) => {
      if (timesheetStatusFilter === 'PENDING') return ts.status === 'PENDING_TEACHER' || ts.status === 'DISPUTED';
      if (timesheetStatusFilter === 'APPROVED') return ts.status === 'TEACHER_CONFIRMED' || ts.status === 'APPROVED';
      if (timesheetStatusFilter === 'LOCKED') return ts.status === 'LOCKED';
      return true;
    });
  }, [timesheetItems, timesheetStatusFilter]);

  return (
    <div className="t-page">
      <PageHeader
        title="Giờ dạy & Định mức"
        actions={
          <div className="t-actions">
            <input
              className="t-input tabular-nums"
              type="month"
              style={{ width: 'auto', minWidth: 168, maxWidth: 200 }}
              aria-label="Chọn tháng thống kê"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
            />
            {isStaffOrAdmin && (
              <>
                <Btn loading={busy} title="Tổng hợp bảng công tháng" onClick={handleGenerateTimesheets}>
                  <IconBolt size={15} /> Tổng hợp công
                </Btn>
                <Btn variant="primary" title="Xuất CSV đối soát tài chính" onClick={handleExportFinanceCsv}>
                  <IconDownload size={15} /> Xuất CSV
                </Btn>
              </>
            )}
          </div>
        }
      />

      <Tabs
        active={tab}
        onChange={(v) => setTab(v as 'analytics' | 'timesheets' | 'quotas')}
        tabs={[
          { id: 'analytics', label: 'Thống kê & Ghi nhận buổi dạy' },
          { id: 'timesheets', label: 'Chốt bảng giờ giảng tháng (4 bước)', badge: timesheetsReq.data?.items.length || undefined },
          ...(isStaffOrAdmin ? [{ id: 'quotas', label: 'Định mức giờ giảng' }] : []),
        ]}
      />

      {tab === 'analytics' && (
        <>
          <div className="t-toolbar">
            {isStaffOrAdmin && (
              <UiSelect className="t-input" aria-label="Lọc giảng viên" value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
                <option value="">Tất cả giảng viên trong phạm vi</option>
                {(facilitiesReq.data?.instructors || []).map((ins) => (
                  <option key={ins.id} value={ins.id}>{ins.full_name} ({ins.code})</option>
                ))}
              </UiSelect>
            )}
            <UiSelect className="t-input" aria-label="Lọc môn học" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Tất cả môn học</option>
              {(coursesReq.data?.items || []).map((c) => (
                <option key={c.id} value={c.id}>{c.code} - {c.title}</option>
              ))}
            </UiSelect>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 32, cursor: 'pointer' }}>
              <input type="checkbox" checked={includeFuture} onChange={(e) => setIncludeFuture(e.target.checked)} />
              <span>Tính cả các buổi sắp diễn ra trong tháng</span>
            </label>
            <FilterChipBar
              inline
              chips={analyticsFilterChips}
              onResetAll={() => {
                setInstructorId('');
                setCourseId('');
              }}
            />
          </div>

          {analyticsReq.loading && !stats && <Loading rows={5} />}
          {analyticsReq.error && <ErrorState error={analyticsReq.error} onRetry={analyticsReq.reload} />}

          {stats && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
              <div className="t-stats">
                <StatCard
                  label="Số buổi đã mở / Đã xác nhận"
                  value={`${stats.totals.total_sessions} buổi`}
                  hint={`${stats.totals.confirmed_sessions} buổi đã xác nhận nhật ký`}
                />
                <StatCard
                  label="Tổng số tiết & giờ quy đổi"
                  value={`${stats.totals.total_periods} tiết (${stats.totals.total_hours}h)`}
                  hint={`LT: ${stats.totals.theory_periods} · TH: ${stats.totals.practice_periods} · Online: ${stats.totals.online_periods}`}
                />
                <StatCard
                  label="Dạy thay · Dạy bù · Buổi nghỉ"
                  value={`${stats.totals.substitute_sessions} thay · ${stats.totals.makeup_sessions} bù`}
                  hint={`${stats.totals.cancelled_sessions} buổi báo nghỉ`}
                />
                <StatCard
                  label="Giờ vượt định mức"
                  value={`${stats.totals.overtime_hours} giờ`}
                  tone={stats.totals.overtime_hours > 0 ? 'success' : 'default'}
                  hint="Tính trên định mức chuẩn từng GV"
                />
              </div>

              {/* Biểu đồ phân bổ tiết giảng theo Giảng viên */}
              {stats.by_instructor.length > 0 && (
                <Card title="Biểu đồ cơ cấu tiết giảng theo Giảng viên (LT · TH · Online)">
                  <ApexChart
                    type="bar"
                    series={hoursChartSeries}
                    options={hoursChartOptions}
                    height={260}
                    ariaLabel="Biểu đồ cơ cấu tiết giảng theo giảng viên"
                  />
                </Card>
              )}

              {/* Tổng hợp theo Giảng viên & Định mức */}
              <Card title="Tổng hợp giờ dạy theo Giảng viên & Đối chiếu định mức" padded={false}>
                {stats.by_instructor.length === 0 ? (
                  <EmptyState title="Chưa có dữ liệu giờ dạy trong kỳ này" />
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th>Giảng viên</th>
                          <th className="num">Buổi chính</th>
                          <th className="num">Thay / Bù / Nghỉ</th>
                          <th className="num">LT / TH / Online (tiết)</th>
                          <th className="num">Tổng tiết</th>
                          <th className="num">Tổng giờ (h)</th>
                          <th className="num">Định mức (h)</th>
                          <th className="num">Vượt định mức (h)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.by_instructor.map((row) => (
                          <tr key={row.instructor_id}>
                            <td><strong>{row.instructor_name}</strong></td>
                            <td className="num tabular-nums">{row.regular_sessions}</td>
                            <td className="num tabular-nums">
                              {row.substitute_sessions} / {row.makeup_sessions} / {row.cancelled_sessions}
                            </td>
                            <td className="num tabular-nums">{row.theory_periods} / {row.practice_periods} / {row.online_periods}</td>
                            <td className="num tabular-nums">{fmtDecimal(row.total_periods, 1)}</td>
                            <td className="num tabular-nums"><strong>{fmtDecimal(row.total_hours, 1)}</strong></td>
                            <td className="num tabular-nums">{fmtDecimal(row.quota_hours, 1)}</td>
                            <td className="num tabular-nums">
                              {row.overtime_hours > 0 ? (
                                <Tone tone="success">+{fmtDecimal(row.overtime_hours, 1)}</Tone>
                              ) : (
                                fmtDecimal(0, 1)
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* Phân rã theo Môn & Lớp môn học */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
                <Card title="Chi tiết theo Môn học" padded={false}>
                  {stats.by_course.length === 0 ? (
                    <EmptyState title="Chưa có dữ liệu theo môn" />
                  ) : (
                    <div className="t-table-wrap">
                      <table className="t-table">
                        <thead>
                          <tr>
                            <th className="t-code-col">Mã môn</th>
                            <th>Tên môn học</th>
                            <th className="num">Số buổi</th>
                            <th className="num">LT / TH / Online (tiết)</th>
                            <th className="num">Tổng giờ (h)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.by_course.map((c, idx) => (
                            <tr key={c.course_id || idx}>
                              <td className="t-code-col">{c.course_code}</td>
                              <td>{c.course_title}</td>
                              <td className="num tabular-nums">{c.sessions_count}</td>
                              <td className="num tabular-nums">{c.theory_periods}/{c.practice_periods}/{c.online_periods}</td>
                              <td className="num tabular-nums"><strong>{fmtDecimal(c.total_hours, 1)}</strong></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                <Card title="Chi tiết theo Lớp môn học" padded={false}>
                  {stats.by_class.length === 0 ? (
                    <EmptyState title="Chưa có dữ liệu theo lớp" />
                  ) : (
                    <div className="t-table-wrap">
                      <table className="t-table">
                        <thead>
                          <tr>
                            <th className="t-code-col">Mã lớp</th>
                            <th>Lớp môn học</th>
                            <th className="num">Số buổi</th>
                            <th className="num">Thay / Bù</th>
                            <th className="num">Số tiết</th>
                            <th className="num">Tổng giờ (h)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.by_class.map((cl) => (
                            <tr key={cl.class_id}>
                              <td className="t-code-col">{cl.class_code}</td>
                              <td>{cl.class_title}</td>
                              <td className="num tabular-nums">{cl.sessions_count}</td>
                              <td className="num tabular-nums">{cl.substitute_sessions} / {cl.makeup_sessions}</td>
                              <td className="num tabular-nums">{fmtDecimal(cl.total_periods, 1)}</td>
                              <td className="num tabular-nums"><strong>{fmtDecimal(cl.total_hours, 1)}</strong></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              {/* Sổ cái từng buổi dạy thực tế */}
              <Card title="Sổ ghi nhận từng buổi dạy thực tế (Tự mở khi đến giờ · Ghi nhận GV dạy thay)" padded={false}>
                {stats.sessions.length === 0 ? (
                  <EmptyState title="Chưa có buổi học nào trong khoảng lọc" />
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table">
                      <thead>
                        <tr>
                          <th className="t-date-col">Thời gian thực tế</th>
                          <th className="t-code-col">Mã lớp</th>
                          <th>Buổi học</th>
                          <th>Người dạy thực tế</th>
                          <th>Loại giờ</th>
                          <th className="num">Số tiết</th>
                          <th className="num">Giờ (h)</th>
                          <th>Nhật ký</th>
                          <th className="t-actions-col">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.sessions.map((s) => (
                          <tr key={s.session_id}>
                            <td className="t-date-col">
                              <strong>{fmtDateTime(s.actual_start_at)}</strong>
                            </td>
                            <td className="t-code-col">{s.class_code}</td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span>{s.session_title}</span>
                                {s.session_kind === 'MAKEUP' && <Badge kind="sessionKind" value="MAKEUP" />}
                              </div>
                            </td>
                            <td>
                              <div className="trn-cell-stack">
                                <strong>{s.actual_instructor_name || '—'}</strong>
                                {s.is_substitute && (
                                  <span className="t-sub">Dạy thay {s.scheduled_instructor_name}</span>
                                )}
                              </div>
                            </td>
                            <td><Badge kind="hourCategory" value={s.hour_category} /></td>
                            <td className="num tabular-nums">{fmtDecimal(s.periods, 1)}</td>
                            <td className="num tabular-nums">{fmtDecimal(s.hours, 1)}</td>
                            <td>
                              {s.timesheet_locked_id ? (
                                <Tone tone="success">
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <IconLock size={13} /> Đã khóa sổ
                                  </span>
                                </Tone>
                              ) : (
                                <Badge kind="log" value={s.confirmation_status} />
                              )}
                            </td>
                            <td className="t-actions-col">
                              <div className="t-course-row-actions">
                                {!s.timesheet_locked_id && s.session_status !== 'CANCELLED' ? (
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--primary"
                                    onClick={() => setRecordTarget(s)}
                                    aria-label={`Cập nhật giờ dạy ${s.session_title}`}
                                    title="Cập nhật thực tế giảng dạy"
                                  >
                                    <IconEdit size={15} />
                                  </button>
                                ) : (
                                  <span className="t-sub">—</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB 2: QUY TRÌNH CHỐT BẢNG GIỜ GIẢNG 4 BƯỚC */}
      {tab === 'timesheets' && (
        <Card
          title={`Bảng chốt giờ giảng tháng ${periodMonth} (Tổng hợp → GV xác nhận → Giáo vụ/TBM duyệt → Khóa chuyển Tài chính)`}
          padded={false}
          actions={
            timesheetItems.length > 0 ? (
              <div style={{ width: 220 }}>
                <SearchableSelect
                  size="sm"
                  searchable={false}
                  ariaLabel="Lọc trạng thái bảng giờ giảng"
                  value={timesheetStatusFilter}
                  onChange={(v) => setTimesheetStatusFilter(v as 'ALL' | 'PENDING' | 'APPROVED' | 'LOCKED')}
                  options={[
                    { value: 'ALL', label: `Tất cả trạng thái (${timesheetItems.length})` },
                    {
                      value: 'PENDING',
                      label: `Chờ GV xác nhận (${timesheetItems.filter((x) => x.status === 'PENDING_TEACHER' || x.status === 'DISPUTED').length})`,
                    },
                    {
                      value: 'APPROVED',
                      label: `Đã xác nhận / Duyệt (${timesheetItems.filter((x) => x.status === 'TEACHER_CONFIRMED' || x.status === 'APPROVED').length})`,
                    },
                    {
                      value: 'LOCKED',
                      label: `Đã khóa sổ (${timesheetItems.filter((x) => x.status === 'LOCKED').length})`,
                    },
                  ]}
                />
              </div>
            ) : undefined
          }
        >
          {timesheetsReq.loading && !timesheetsReq.data && <Loading rows={4} />}
          {timesheetsReq.data && filteredTimesheets.length === 0 && (
            <EmptyState
              title={
                timesheetItems.length === 0
                  ? `Chưa có bảng tổng hợp giờ giảng cho kỳ ${periodMonth}`
                  : 'Không có bảng giờ giảng khớp trạng thái đang lọc'
              }
              text={
                timesheetItems.length === 0
                  ? "Giáo vụ nhấn 'Tổng hợp bảng công tháng' để gom các buổi dạy đã xác nhận của từng giảng viên."
                  : 'Thử chọn trạng thái khác để xem toàn bộ bảng giờ giảng.'
              }
            />
          )}
          {timesheetsReq.data && filteredTimesheets.length > 0 && (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Giảng viên</th>
                    <th className="num">Số buổi</th>
                    <th className="num">LT / TH / Online (tiết)</th>
                    <th className="num">Giờ dạy (h)</th>
                    <th className="num">Định mức (h)</th>
                    <th>Trạng thái</th>
                    <th>Ghi chú &amp; Tài chính</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTimesheets.map((ts) => {
                    const isMine = meReq.data?.user.id === ts.instructor_id;
                    return (
                      <tr key={ts.id}>
                        <td><strong>{ts.instructor_name}</strong></td>
                        <td className="num tabular-nums">
                          <strong>{ts.total_sessions}</strong>
                          <div className="t-muted t-small">{ts.substitute_sessions} thay · {ts.makeup_sessions} bù</div>
                        </td>
                        <td className="num tabular-nums">{ts.theory_periods} / {ts.practice_periods} / {ts.online_periods}</td>
                        <td className="num tabular-nums">
                          <strong>{fmtDecimal(ts.total_hours, 1)}</strong>
                          {ts.overtime_hours > 0 && (
                            <div className="t-muted t-small">+{fmtDecimal(ts.overtime_hours, 1)} vượt</div>
                          )}
                        </td>
                        <td className="num tabular-nums">{fmtDecimal(ts.quota_hours, 1)}</td>
                        <td><Badge kind="timesheetStatus" value={ts.status} /></td>
                        <td>
                          {ts.finance_batch_code || ts.teacher_note || ts.review_note ? (
                            <div className="trn-cell-stack">
                              {ts.finance_batch_code && <span className="tabular-nums">{ts.finance_batch_code}</span>}
                              {ts.teacher_note && <span className="t-sub">GV: {ts.teacher_note}</span>}
                              {ts.review_note && <span className="t-sub">GVụ: {ts.review_note}</span>}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => openDetail(ts.id)}
                              aria-label={`Xem chi tiết bảng công ${ts.instructor_name}`}
                              title="Xem chi tiết bảng công"
                            >
                              <IconEye size={15} />
                            </button>
                            {(isMine || meReq.data?.user.roles.includes('ADMIN')) &&
                              (ts.status === 'PENDING_TEACHER' || ts.status === 'DISPUTED') && (
                                <>
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--success"
                                    onClick={() => { setReviewSheet({ sheet: ts, mode: 'CONFIRM' }); setReviewNote(''); }}
                                    aria-label={`Xác nhận bảng công ${ts.instructor_name}`}
                                    title="Xác nhận số giờ giảng"
                                  >
                                    <IconCheck size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="t-icon-action t-icon-action--warning"
                                    onClick={() => { setReviewSheet({ sheet: ts, mode: 'DISPUTE' }); setReviewNote(''); }}
                                    aria-label={`Báo sai sót bảng công ${ts.instructor_name}`}
                                    title="Báo sai sót số liệu"
                                  >
                                    <IconHelpCircle size={15} />
                                  </button>
                                </>
                              )}
                            {isStaffOrAdmin && ts.status === 'TEACHER_CONFIRMED' && (
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--primary"
                                disabled={busy}
                                onClick={() => handleApprove(ts.id)}
                                aria-label={`Duyệt bảng công ${ts.instructor_name}`}
                                title="Duyệt bảng công"
                              >
                                <IconCheckSquare size={15} />
                              </button>
                            )}
                            {isStaffOrAdmin && ts.status === 'APPROVED' && (
                              <button
                                type="button"
                                className="t-icon-action t-icon-action--primary"
                                disabled={busy}
                                onClick={() => handleLock(ts.id)}
                                aria-label={`Khóa & chuyển Tài chính cho ${ts.instructor_name}`}
                                title="Khóa & Chuyển Tài chính"
                              >
                                <IconLock size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: ĐỊNH MỨC GIỜ GIẢNG */}
      {tab === 'quotas' && quotasReq.data && (
        <InstructorQuotasPanel periodKey={periodMonth} items={quotasReq.data.items} onSaved={() => { quotasReq.reload(); analyticsReq.reload(); }} />
      )}

      {recordTarget && (
        <RecordSessionModal
          session={recordTarget}
          instructors={facilitiesReq.data?.instructors || []}
          canAssignSubstitute={isStaffOrAdmin}
          onClose={() => setRecordTarget(null)}
          onSaved={() => {
            setRecordTarget(null);
            analyticsReq.reload();
          }}
        />
      )}

      {reviewSheet && (
        <Modal
          title={reviewSheet.mode === 'CONFIRM' ? 'Xác nhận bảng tổng hợp giờ giảng' : 'Phản hồi sai sót bảng giờ giảng'}
          onClose={() => setReviewSheet(null)}
          footer={
            <>
              <Btn onClick={() => setReviewSheet(null)}>Hủy</Btn>
              <Btn variant={reviewSheet.mode === 'CONFIRM' ? 'primary' : 'danger'} loading={busy} onClick={submitTeacherReview}>
                {reviewSheet.mode === 'CONFIRM' ? <><IconCheck size={14} /> Đồng ý xác nhận</> : 'Gửi phản hồi sai sót'}
              </Btn>
            </>
          }
        >
          <Field
            label={reviewSheet.mode === 'CONFIRM' ? 'Ghi chú xác nhận (tùy chọn)' : 'Mô tả chi tiết buổi/số tiết bị sai sót'}
            required={reviewSheet.mode === 'DISPUTE'}
          >
            <textarea className="t-input" rows={3} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
          </Field>
        </Modal>
      )}

      {detailSheet && (
        <Modal
          title={`Chi tiết bảng giờ giảng — ${detailSheet.instructor_name} (${detailSheet.period_month})`}
          width={780}
          onClose={() => setDetailSheet(null)}
          footer={<Btn onClick={() => setDetailSheet(null)}>Đóng</Btn>}
        >
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th className="t-date-col">Ngày</th>
                  <th className="t-code-col">Mã lớp</th>
                  <th>Buổi học</th>
                  <th>Vai trò</th>
                  <th>Loại giờ</th>
                  <th className="num">Số tiết</th>
                  <th className="num">Giờ (h)</th>
                </tr>
              </thead>
              <tbody>
                {detailSheet.items.map((li) => (
                  <tr key={li.id}>
                    <td className="t-date-col">{li.session_date}</td>
                    <td className="t-code-col">{li.class_code}</td>
                    <td>{li.session_title}</td>
                    <td>{li.role_kind === 'SUBSTITUTE' ? 'Dạy thay' : li.role_kind === 'MAKEUP' ? 'Dạy bù' : 'Giảng viên chính'}</td>
                    <td><Badge kind="hourCategory" value={li.hour_category} /></td>
                    <td className="num tabular-nums">{fmtDecimal(li.periods, 1)}</td>
                    <td className="num tabular-nums">{fmtDecimal(li.hours, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}
    </div>
  );
};

const RecordSessionModal: React.FC<{
  session: TeachingHoursAnalytics['sessions'][number];
  instructors: Array<{ id: string; code: string; full_name: string }>;
  canAssignSubstitute: boolean;
  onClose: () => void;
  onSaved: () => void;
}> = ({ session, instructors, canAssignSubstitute, onClose, onSaved }) => {
  const toast = useToast();
  const [actualPeriods, setActualPeriods] = useState(session.periods || 2);
  const [hourCategory, setHourCategory] = useState<'THEORY' | 'PRACTICE' | 'ONLINE'>(session.hour_category || 'THEORY');
  const [actualInstructorId, setActualInstructorId] = useState(session.actual_instructor_id || '');
  const [subReason, setSubReason] = useState(session.substitute_reason || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await masterApi.recordSessionActualHours(session.session_id, {
        actual_periods: actualPeriods,
        hour_category: hourCategory,
        actual_instructor_id: canAssignSubstitute && actualInstructorId ? actualInstructorId : undefined,
        substitute_reason: subReason || undefined,
      });
      toast({ tone: 'success', title: 'Đã lưu thông tin thực dạy của buổi học' });
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thể cập nhật buổi dạy', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Ghi nhận thực dạy — ${session.class_code}: ${session.session_title}`}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="rec-hr-form" loading={busy}>Lưu ghi nhận</Btn>
        </>
      }
    >
      <form id="rec-hr-form" className="t-form-grid" onSubmit={submit}>
        <Field label="Số tiết thực dạy">
          <input className="t-input tabular-nums" type="number" step="0.5" min={0.5} max={12} value={actualPeriods} onChange={(e) => setActualPeriods(Number(e.target.value))} />
        </Field>
        <Field label="Loại giờ giảng">
          <UiSelect className="t-input" value={hourCategory} onChange={(e) => setHourCategory(e.target.value as 'THEORY' | 'PRACTICE' | 'ONLINE')}>
            <option value="THEORY">Lý thuyết</option>
            <option value="PRACTICE">Thực hành / Phòng máy</option>
            <option value="ONLINE">Trực tuyến</option>
          </UiSelect>
        </Field>
        {canAssignSubstitute && (
          <>
            <Field label="Người dạy thực tế (mặc định GV lớp môn; đổi nếu dạy thay)" wide>
              <UiSelect className="t-input" value={actualInstructorId} onChange={(e) => setActualInstructorId(e.target.value)}>
                {instructors.map((ins) => (
                  <option key={ins.id} value={ins.id}>{ins.full_name} ({ins.code})</option>
                ))}
              </UiSelect>
            </Field>
            <Field label="Ghi chú dạy thay (nếu có)" wide>
              <input className="t-input" value={subReason} onChange={(e) => setSubReason(e.target.value)} placeholder="VD: Dạy thay theo phiếu điều động của Bộ môn" />
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
};

const InstructorQuotasPanel: React.FC<{
  periodKey: string;
  items: Array<{ instructor_id: string; instructor_code: string; instructor_name: string; standard_periods: number; standard_hours: number; note: string }>;
  onSaved: () => void;
}> = ({ periodKey, items, onSaved }) => {
  const toast = useToast();
  const [rows, setRows] = useState(items);
  const [minsPerPeriod, setMinsPerPeriod] = useState(45);

  useEffect(() => {
    setRows(items);
  }, [items, periodKey]);

  return (
    <Card
      title={`Định mức giờ giảng chuẩn kỳ ${periodKey}`}
      actions={
        <label className="t-small" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span className="t-muted">Quy đổi (phút/tiết):</span>
          <input
            type="number"
            min={15}
            max={180}
            className="t-input tabular-nums"
            style={{ width: 84 }}
            aria-label="Số phút mỗi tiết quy đổi định mức"
            value={minsPerPeriod}
            onChange={(e) => setMinsPerPeriod(Math.max(15, Math.min(180, Number(e.target.value) || 45)))}
          />
        </label>
      }
      padded={false}
    >
      <div className="t-table-wrap">
        <table className="t-table">
          <thead>
            <tr>
              <th>Giảng viên</th>
              <th className="num">Định mức tiết / tháng</th>
              <th className="num">Định mức giờ / tháng</th>
              <th className="t-actions-col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => (
              <tr key={r.instructor_id}>
                <td><strong>{r.instructor_name}</strong> ({r.instructor_code})</td>
                <td className="num" style={{ width: 160 }}>
                  <input
                    className="t-input tabular-nums"
                    type="number"
                    min={0}
                    aria-label={`Định mức tiết ${r.instructor_name}`}
                    value={r.standard_periods}
                    onChange={(e) => {
                      const p = Number(e.target.value);
                      const next = [...rows];
                      next[idx] = { ...r, standard_periods: p, standard_hours: Math.round(((p * minsPerPeriod) / 60) * 10) / 10 };
                      setRows(next);
                    }}
                  />
                </td>
                <td className="num" style={{ width: 160 }}>
                  <input
                    className="t-input tabular-nums"
                    type="number"
                    step="0.5"
                    min={0}
                    aria-label={`Định mức giờ ${r.instructor_name}`}
                    value={r.standard_hours}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx] = { ...r, standard_hours: Number(e.target.value) };
                      setRows(next);
                    }}
                  />
                </td>
                <td className="t-actions-col">
                  <div className="t-course-row-actions">
                    <button
                      type="button"
                      className="t-icon-action t-icon-action--primary"
                      onClick={async () => {
                        try {
                          await masterApi.saveInstructorQuota({
                            instructor_id: r.instructor_id,
                            period_key: periodKey,
                            standard_periods: r.standard_periods,
                            standard_hours: r.standard_hours,
                          });
                          toast({ tone: 'success', title: `Đã lưu định mức của ${r.instructor_name}` });
                          onSaved();
                        } catch (ex) {
                          toast({ tone: 'error', title: 'Không lưu được định mức', detail: errMsg(ex) });
                        }
                      }}
                      aria-label={`Lưu định mức của ${r.instructor_name}`}
                      title="Lưu định mức giảng viên"
                    >
                      <IconCheck size={15} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
};
