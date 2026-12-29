import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Btn,
  Card,
  CodeChip,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  ProgressMeter,
  SegmentedControl,
  StatCard,
  Tone,
  ViewModeToggle,
  errMsg,
  fmtDateTime,
  fmtDecimal,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconArrowRight, IconCalendar, IconClock, IconPlay, IconPlus } from '../../teaching/components/Icons';
import { FlexibleSessionItem, PersonalClassItem, personalApi } from '../api';

type DashTab = 'classes' | 'courses' | 'today' | 'unscheduled';

export const PersonalDashboardPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  const [tab, setTab] = useState<DashTab>('classes');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const dashReq = useAsync(() => personalApi.dashboard(), []);
  const classesReq = useAsync(() => personalApi.listClasses(), []);
  const coursesReq = useAsync(() => personalApi.listCourses(), []);

  const data = dashReq.data;
  const classes = classesReq.data?.items || [];
  const courses = coursesReq.data?.items || [];

  const handleInstantLive = async (lessonId?: string) => {
    setStarting(true);
    try {
      const res = await personalApi.instantSession({
        lesson_id: lessonId || undefined,
        idempotency_key: `instant_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      });
      toast({ tone: 'success', title: 'Đã mở buổi học trực tiếp', detail: `Mã tham gia: ${res.session.join_code || ''}` });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
      setStarting(false);
    }
  };

  const launchClassSession = async (cls: PersonalClassItem) => {
    try {
      const res = await personalApi.launchClassSession(cls.id, { mode: 'LIVE' });
      toast({ tone: 'success', title: 'Đã mở buổi học trực tiếp', detail: `Mã tham gia: ${res.session.join_code || ''}` });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  if (dashReq.loading && !data) return <div className="t-page"><Loading rows={6} /></div>;
  if (dashReq.error) return <div className="t-page"><ErrorState error={dashReq.error} onRetry={dashReq.reload} /></div>;

  const stats = data?.stats || { active_students: 0, sessions_this_month: 0, taught_hours_this_month: 0, live_count: 0, unscheduled_count: 0 };
  const todaySessions = data?.today_sessions || [];
  const unscheduledSessions = data?.unscheduled_sessions || [];
  const liveSession = todaySessions.find((s) => s.lifecycle_status === 'LIVE') || null;
  const taughtHoursText = `${fmtDecimal(stats.taught_hours_this_month, 1)} giờ`;

  return (
    <div className="t-page">
      <PageHeader
        title="Tổng quan giảng dạy"
        subtitle={data?.workspace?.name || 'Không gian giảng dạy cá nhân'}
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <Link className="t-btn t-btn--secondary" to="/personal/courses">
              <IconPlus size={15} /> Tạo môn
            </Link>
            <Link className="t-btn t-btn--secondary" to="/personal/classes?create=1">
              <IconPlus size={15} /> Tạo lớp
            </Link>
            <Btn variant="primary" loading={starting} icon={<IconPlay size={15} />} onClick={() => void handleInstantLive()}>
              Mở buổi ngay
            </Btn>
          </div>
        }
      />

      {/* Live Session Banner (hiển thị nổi bật khi có buổi học đang diễn ra) */}
      {liveSession && (
        <div
          role="region"
          aria-label="Buổi học đang diễn ra"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            padding: '14px 18px',
            marginBottom: 16,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-danger)',
            background: 'var(--status-danger-bg)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 260px' }}>
            <span
              aria-hidden="true"
              style={{
                width: 10,
                height: 10,
                borderRadius: 'var(--radius-pill)',
                background: 'var(--status-danger)',
                flexShrink: 0,
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--status-danger)' }}>
                  ĐANG DIỄN RA
                </span>
                {liveSession.join_code && (
                  <CodeChip>Mã: {liveSession.join_code}</CodeChip>
                )}
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                {liveSession.title}
              </div>
              <div className="t-small t-muted tabular-nums" style={{ marginTop: 2 }}>
                {liveSession.group_name ? `${liveSession.group_name} · ` : ''}
                {liveSession.participants_count} học viên · {liveSession.completed_items_count}/{liveSession.items_count} nội dung
              </div>
            </div>
          </div>
          <Link
            className="t-btn t-btn--primary"
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            to={`/personal/sessions/${liveSession.session_id}/room`}
          >
            <IconPlay size={14} /> Vào phòng dạy
          </Link>
        </div>
      )}

      {/* KPI Strip phẳng 4 ô kèm ContentTypeSymbol */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Lớp đang dạy"
          value={classes.length}
          hint="Lớp cá nhân đang hoạt động"
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
        <StatCard
          label="Môn học"
          value={courses.length}
          hint="Chương trình riêng của bạn"
          icon={<ContentTypeSymbol kind="course" size="sm" />}
        />
        <StatCard
          label="Học viên đang học"
          value={stats.active_students}
          hint="Trong không gian cá nhân"
          icon={<ContentTypeSymbol kind="cohort" size="sm" />}
        />
        <StatCard
          label="Giờ giảng tháng này"
          value={taughtHoursText}
          hint={`${stats.sessions_this_month} buổi · ${stats.live_count} đang diễn ra`}
          tone={stats.live_count > 0 ? 'warning' : 'default'}
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
      </div>

      {/* Khu vực tab chính: Lớp học, Môn học, Buổi hôm nay, Buổi chưa xếp lịch */}
      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 16,
            paddingBottom: 12,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <SegmentedControl
            size="sm"
            ariaLabel="Danh mục tổng quan giảng viên độc lập"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'classes', label: 'Lớp học', count: classes.length },
              { value: 'courses', label: 'Môn học', count: courses.length },
              { value: 'today', label: 'Buổi hôm nay', count: todaySessions.length },
              { value: 'unscheduled', label: 'Chưa xếp lịch', count: unscheduledSessions.length },
            ]}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {(tab === 'classes' || tab === 'courses') && (
              <ViewModeToggle mode={viewMode} onChange={setViewMode} />
            )}
            {tab === 'classes' && (
              <Link className="t-btn t-btn--small t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/classes">
                Quản lý lớp <IconArrowRight size={13} />
              </Link>
            )}
            {tab === 'courses' && (
              <Link className="t-btn t-btn--small t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/courses">
                Quản lý môn <IconArrowRight size={13} />
              </Link>
            )}
            {(tab === 'today' || tab === 'unscheduled') && (
              <Link
                className="t-btn t-btn--small t-btn--ghost"
                style={{ whiteSpace: 'nowrap' }}
                to={tab === 'unscheduled' ? '/personal/sessions?tab=UNSCHEDULED' : '/personal/sessions'}
              >
                Xem tất cả <IconArrowRight size={13} />
              </Link>
            )}
          </div>
        </div>

        {/* Tab: Lớp học */}
        {tab === 'classes' && (
          classes.length === 0 ? (
            <EmptyState
              title="Chưa có lớp học nào"
              text="Tạo lớp dạy kèm, lớp nhóm hoặc lớp theo môn để quản lý học viên và mở buổi giảng dạy."
              action={<Link className="t-btn t-btn--primary" to="/personal/classes?create=1">Tạo lớp đầu tiên</Link>}
            />
          ) : viewMode === 'grid' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
              {classes.map((cls) => (
                <article
                  key={cls.id}
                  className="edu-card-hover"
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 16,
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <ContentTypeSymbol kind="class" size="sm" />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <CodeChip>{cls.code}</CodeChip>
                        </div>
                        {cls.course_title && (
                          <div className="t-small t-muted" style={{ marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cls.course_title}
                          </div>
                        )}
                      </div>
                    </div>
                    <Tone tone="neutral">{cls.sessions_count} buổi</Tone>
                  </div>

                  <strong style={{ fontSize: 15, color: 'var(--text-primary)', lineHeight: 1.35 }}>
                    {cls.title}
                  </strong>

                  <div className="t-small t-muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <IconCalendar size={14} />
                    <span>
                      {cls.schedule_text || 'Lịch học linh hoạt'}
                      {cls.room ? ` · ${cls.room}` : ''}
                    </span>
                  </div>

                  {cls.max_students ? (
                    <ProgressMeter
                      value={cls.student_count}
                      total={cls.max_students}
                      label={`Sĩ số ${cls.student_count}/${cls.max_students} học viên`}
                    />
                  ) : (
                    <div className="t-small t-muted tabular-nums">
                      {cls.student_count} học viên đang tham gia
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                    <Link
                      className="t-btn t-btn--small t-btn--secondary"
                      style={{ flex: 1, justifyContent: 'center' }}
                      to="/personal/classes"
                    >
                      Chi tiết
                    </Link>
                    <Btn
                      small
                      variant="primary"
                      icon={<IconPlay size={12} />}
                      onClick={() => void launchClassSession(cls)}
                    >
                      Dạy ngay
                    </Btn>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Mã lớp</th>
                    <th>Tên lớp học</th>
                    <th>Môn học</th>
                    <th>Lịch / Phòng</th>
                    <th className="t-num-col">Học viên</th>
                    <th className="t-num-col">Buổi học</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((cls) => (
                    <tr key={cls.id}>
                      <td><CodeChip>{cls.code}</CodeChip></td>
                      <td><strong>{cls.title}</strong></td>
                      <td className="t-small">{cls.course_title || '—'}</td>
                      <td className="t-sub t-small">{[cls.schedule_text, cls.room].filter(Boolean).join(' · ') || 'Linh hoạt'}</td>
                      <td className="t-num-col tabular-nums">{cls.student_count}{cls.max_students ? `/${cls.max_students}` : ''}</td>
                      <td className="t-num-col tabular-nums">{cls.sessions_count}</td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <Link className="t-btn t-btn--small t-btn--secondary" to="/personal/classes">
                            Chi tiết
                          </Link>
                          <Btn small variant="primary" onClick={() => void launchClassSession(cls)}>Dạy ngay</Btn>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Tab: Môn học */}
        {tab === 'courses' && (
          courses.length === 0 ? (
            <EmptyState
              title="Chưa có môn học nào"
              text="Tự tạo các môn học của bạn để gom bài giảng và mở lớp nhanh chóng."
              action={<Link className="t-btn t-btn--primary" to="/personal/courses">Tạo môn học đầu tiên</Link>}
            />
          ) : viewMode === 'grid' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
              {courses.map((c) => (
                <article
                  key={c.id}
                  className="edu-card-hover"
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 16,
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <ContentTypeSymbol kind="course" size="sm" />
                      <CodeChip>{c.code}</CodeChip>
                    </div>
                    <Tone tone="neutral">{c.classes_count} lớp</Tone>
                  </div>

                  <strong style={{ fontSize: 15, color: 'var(--text-primary)', lineHeight: 1.35 }}>
                    {c.title}
                  </strong>

                  <div className="t-small t-muted" style={{ minHeight: 36, lineHeight: 1.45 }}>
                    {c.description || c.subject || 'Môn học cá nhân'}
                  </div>

                  <div className="t-small t-muted tabular-nums" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <IconClock size={14} />
                    <span>{c.lessons_count} bài giảng · {c.theory_periods + c.practice_periods} tiết</span>
                  </div>

                  <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                    <Link
                      className="t-btn t-btn--small t-btn--secondary"
                      style={{ flex: 1, justifyContent: 'center' }}
                      to={`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`}
                    >
                      Bài giảng
                    </Link>
                    <Link
                      className="t-btn t-btn--small t-btn--primary"
                      to={`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`}
                    >
                      <IconPlus size={12} /> Mở lớp
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="t-table-wrap">
              <table className="t-table">
                <thead>
                  <tr>
                    <th>Mã môn</th>
                    <th>Tên môn học</th>
                    <th>Lĩnh vực</th>
                    <th className="t-num-col">Số lớp</th>
                    <th className="t-num-col">Bài giảng</th>
                    <th className="t-num-col">Số tiết</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td><CodeChip>{c.code}</CodeChip></td>
                      <td><strong>{c.title}</strong></td>
                      <td className="t-small">{c.subject || '—'}</td>
                      <td className="t-num-col tabular-nums">{c.classes_count}</td>
                      <td className="t-num-col tabular-nums">{c.lessons_count}</td>
                      <td className="t-num-col tabular-nums">{c.theory_periods + c.practice_periods}</td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <Link
                            className="t-btn t-btn--small t-btn--secondary"
                            to={`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`}
                          >
                            Bài giảng
                          </Link>
                          <Link
                            className="t-btn t-btn--small t-btn--primary"
                            to={`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`}
                          >
                            + Mở lớp
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Tab: Buổi học hôm nay */}
        {tab === 'today' && (
          todaySessions.length === 0 ? (
            <EmptyState
              title="Chưa có buổi học hôm nay"
              text="Nhấn Mở buổi ngay để bắt đầu giảng dạy và lấy mã QR mời học viên."
              action={<Btn variant="primary" loading={starting} onClick={() => void handleInstantLive()}>Mở buổi ngay</Btn>}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {todaySessions.map((s: FlexibleSessionItem) => (
                <div
                  key={s.session_id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    border: `1px solid ${s.lifecycle_status === 'LIVE' ? 'var(--border-danger)' : 'var(--border-subtle)'}`,
                    borderRadius: 'var(--radius-md)',
                    background: s.lifecycle_status === 'LIVE' ? 'var(--status-danger-bg)' : 'var(--bg-surface)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{s.title}</strong>
                      <Tone tone={s.lifecycle_status === 'LIVE' ? 'danger' : 'info'}>
                        {s.lifecycle_status === 'LIVE' ? 'Đang diễn ra' : 'Đã lên lịch'}
                      </Tone>
                      {s.join_code && <CodeChip>{s.join_code}</CodeChip>}
                    </div>
                    <div className="t-sub t-small tabular-nums" style={{ marginTop: 4 }}>
                      {s.scheduled_start_at ? fmtDateTime(s.scheduled_start_at) : 'Mở ngay'}
                      {s.group_name ? ` · ${s.group_name}` : ''}
                      {` · ${s.participants_count} học viên · ${s.completed_items_count}/${s.items_count} nội dung`}
                    </div>
                  </div>
                  <Link className="t-btn t-btn--small t-btn--primary" style={{ whiteSpace: 'nowrap' }} to={`/personal/sessions/${s.session_id}/room`}>
                    <IconPlay size={12} /> Vào phòng dạy
                  </Link>
                </div>
              ))}
            </div>
          )
        )}

        {/* Tab: Chưa xếp lịch */}
        {tab === 'unscheduled' && (
          unscheduledSessions.length === 0 ? (
            <EmptyState
              title="Chưa có buổi chờ xếp lịch"
              text="Chuẩn bị trước bài giảng và nội dung mà không cần chọn ngày giờ."
              action={<Link className="t-btn t-btn--secondary" to="/personal/sessions">Chuẩn bị buổi học</Link>}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {unscheduledSessions.map((s: FlexibleSessionItem) => (
                <div
                  key={s.session_id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-surface)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{s.title}</strong>
                    <div className="t-sub t-small tabular-nums" style={{ marginTop: 2 }}>
                      {s.items_count} nội dung · {s.duration_minutes} phút
                    </div>
                  </div>
                  <Link className="t-btn t-btn--small t-btn--secondary" style={{ whiteSpace: 'nowrap' }} to={`/personal/sessions/${s.session_id}/room`}>
                    Mở buổi
                  </Link>
                </div>
              ))}
            </div>
          )
        )}
      </Card>

      {/* Hàng dưới 2 cột cân đối */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, marginTop: 16 }}>
        <Card
          title="Bài giảng gần đây"
          actions={
            <Link className="t-btn t-btn--small t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/lessons">
              Thư viện <IconArrowRight size={13} />
            </Link>
          }
        >
          {(!data?.recent_lessons || data.recent_lessons.length === 0) ? (
            <EmptyState
              title="Chưa có bài giảng độc lập"
              text="Chỉ cần nhập tên bài giảng để bắt đầu soạn ngay."
              action={<Link className="t-btn t-btn--primary" to="/personal/lessons?create=1">Tạo bài giảng</Link>}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {data.recent_lessons.map((l, idx) => (
                <div
                  key={l.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '10px 4px',
                    borderBottom: idx === data.recent_lessons.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <ContentTypeSymbol kind="lesson" size="sm" />
                    <div style={{ minWidth: 0 }}>
                      <Link
                        to={`/personal/lessons/${l.id}`}
                        style={{
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          textDecoration: 'none',
                          display: 'block',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {l.title}
                      </Link>
                      <div className="t-sub t-small tabular-nums" style={{ marginTop: 2 }}>
                        {[l.subject_label, l.topic_label].filter(Boolean).join(' · ') || 'Bài giảng độc lập'} · {l.duration_minutes} phút · {l.blocks_count} khối
                      </div>
                    </div>
                  </div>
                  <Btn small variant="secondary" icon={<IconPlay size={12} />} onClick={() => void handleInstantLive(l.id)}>
                    Dạy ngay
                  </Btn>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Học viên cần quan tâm"
          actions={
            <Link className="t-btn t-btn--small t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/intelligence">
              Phân tích <IconArrowRight size={13} />
            </Link>
          }
        >
          {(!data?.students_needing_attention || data.students_needing_attention.length === 0) ? (
            <EmptyState
              title="Chưa có cảnh báo học viên"
              text="Khi có đủ dữ liệu bài làm thực tế (< 60%), hệ thống sẽ tự động gợi ý học viên cần củng cố."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.students_needing_attention.map((st) => {
                const severe = st.accuracy_pct < 50;
                return (
                  <div
                    key={st.student_id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: '12px 14px',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: 14, color: 'var(--text-primary)' }}>{st.display_name}</strong>
                        <div className="t-sub t-small" style={{ marginTop: 2 }}>{st.reason}</div>
                      </div>
                      <Tone tone={severe ? 'danger' : 'warning'}>
                        <span className="tabular-nums">{st.accuracy_pct}%</span>
                      </Tone>
                    </div>
                    <ProgressMeter value={st.accuracy_pct} total={100} />
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
