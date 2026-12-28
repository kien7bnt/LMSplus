import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  SegmentedControl,
  StatCard,
  ViewModeToggle,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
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

      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard label="Lớp đang dạy" value={classes.length} hint="Lớp cá nhân đã tạo" />
        <StatCard label="Môn học" value={courses.length} hint="Môn riêng của bạn" />
        <StatCard label="Học viên đang học" value={stats.active_students} hint="Trong không gian cá nhân" />
        <StatCard
          label="Giờ giảng tháng này"
          value={`${stats.taught_hours_this_month} giờ`}
          hint={`${stats.sessions_this_month} buổi · ${stats.live_count} đang diễn ra`}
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
            marginBottom: 14,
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
              <Link className="t-btn t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/classes">
                Quản lý lớp →
              </Link>
            )}
            {tab === 'courses' && (
              <Link className="t-btn t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/courses">
                Quản lý môn →
              </Link>
            )}
            {(tab === 'today' || tab === 'unscheduled') && (
              <Link
                className="t-btn t-btn--ghost"
                style={{ whiteSpace: 'nowrap' }}
                to={tab === 'unscheduled' ? '/personal/sessions?tab=UNSCHEDULED' : '/personal/sessions'}
              >
                Xem tất cả →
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
              {classes.map((cls) => (
                <div
                  key={cls.id}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 14,
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand-ink)' }}>
                    {cls.code}
                    {cls.course_title ? ` · ${cls.course_title}` : ''}
                  </div>
                  <strong style={{ fontSize: 15, color: 'var(--text-primary)' }}>{cls.title}</strong>
                  <div className="t-sub t-small">
                    {cls.schedule_text || 'Lịch học linh hoạt'}
                    {cls.room ? ` · ${cls.room}` : ''}
                  </div>
                  <div className="t-sub t-small tabular-nums">
                    {cls.student_count}{cls.max_students ? `/${cls.max_students}` : ''} học viên · {cls.sessions_count} buổi học
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                    <Link className="t-btn t-btn--secondary" style={{ height: 32, padding: '0 10px', fontSize: 12.5 }} to="/personal/classes">
                      Chi tiết
                    </Link>
                    <Btn small variant="primary" icon={<IconPlay size={12} />} onClick={() => void launchClassSession(cls)}>
                      Dạy ngay
                    </Btn>
                  </div>
                </div>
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
                    <th>Học viên</th>
                    <th>Buổi học</th>
                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((cls) => (
                    <tr key={cls.id}>
                      <td style={{ fontWeight: 700, color: 'var(--brand-ink)', whiteSpace: 'nowrap' }}>{cls.code}</td>
                      <td><strong>{cls.title}</strong></td>
                      <td>{cls.course_title || '—'}</td>
                      <td className="t-sub t-small">{[cls.schedule_text, cls.room].filter(Boolean).join(' · ') || 'Linh hoạt'}</td>
                      <td className="tabular-nums">{cls.student_count}{cls.max_students ? `/${cls.max_students}` : ''}</td>
                      <td className="tabular-nums">{cls.sessions_count}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <Link className="t-btn t-btn--secondary" style={{ height: 30, padding: '0 10px', fontSize: 12 }} to="/personal/classes">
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
              {courses.map((c) => (
                <div
                  key={c.id}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 14,
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand-ink)' }}>{c.code}</div>
                  <strong style={{ fontSize: 15, color: 'var(--text-primary)' }}>{c.title}</strong>
                  <div className="t-sub t-small" style={{ minHeight: 32 }}>
                    {c.description || c.subject || 'Môn học cá nhân'}
                  </div>
                  <div className="t-sub t-small tabular-nums">
                    {c.classes_count} lớp · {c.lessons_count} bài giảng · {c.theory_periods + c.practice_periods} tiết
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    <Link
                      className="t-btn t-btn--primary"
                      style={{ height: 32, padding: '0 10px', fontSize: 12.5 }}
                      to={`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`}
                    >
                      + Mở lớp
                    </Link>
                    <Link
                      className="t-btn t-btn--secondary"
                      style={{ height: 32, padding: '0 10px', fontSize: 12.5 }}
                      to={`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`}
                    >
                      Bài giảng
                    </Link>
                  </div>
                </div>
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
                    <th>Số lớp</th>
                    <th>Bài giảng</th>
                    <th>Số tiết</th>
                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td style={{ fontWeight: 700, color: 'var(--brand-ink)', whiteSpace: 'nowrap' }}>{c.code}</td>
                      <td><strong>{c.title}</strong></td>
                      <td>{c.subject || '—'}</td>
                      <td className="tabular-nums">{c.classes_count}</td>
                      <td className="tabular-nums">{c.lessons_count}</td>
                      <td className="tabular-nums">{c.theory_periods + c.practice_periods}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <Link
                            className="t-btn t-btn--primary"
                            style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                            to={`/personal/classes?course_id=${encodeURIComponent(c.id)}&create=1`}
                          >
                            + Mở lớp
                          </Link>
                          <Link
                            className="t-btn t-btn--secondary"
                            style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                            to={`/personal/lessons?subject=${encodeURIComponent(c.subject || c.title)}`}
                          >
                            Bài giảng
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
                    padding: 12,
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14 }}>{s.title}</strong>
                      <span style={{ fontSize: 12, fontWeight: 600, color: s.lifecycle_status === 'LIVE' ? 'var(--status-danger)' : 'var(--brand-ink)' }}>
                        {s.lifecycle_status === 'LIVE' ? '● Đang diễn ra' : 'Đã lên lịch'}
                      </span>
                    </div>
                    <div className="t-sub t-small tabular-nums" style={{ marginTop: 4 }}>
                      {s.scheduled_start_at ? fmtDateTime(s.scheduled_start_at) : 'Mở ngay'}
                      {s.group_name ? ` · ${s.group_name}` : ''}
                      {` · ${s.participants_count} học viên · ${s.completed_items_count}/${s.items_count} nội dung`}
                    </div>
                  </div>
                  <Link className="t-btn t-btn--primary" style={{ whiteSpace: 'nowrap' }} to={`/personal/sessions/${s.session_id}/room`}>
                    Vào phòng dạy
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
                    padding: 12,
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: 14 }}>{s.title}</strong>
                    <div className="t-sub t-small tabular-nums" style={{ marginTop: 2 }}>
                      {s.items_count} nội dung · {s.duration_minutes} phút
                    </div>
                  </div>
                  <Link className="t-btn t-btn--secondary" style={{ whiteSpace: 'nowrap' }} to={`/personal/sessions/${s.session_id}/room`}>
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
          actions={<Link className="t-btn t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/lessons">Thư viện →</Link>}
        >
          {(!data?.recent_lessons || data.recent_lessons.length === 0) ? (
            <EmptyState
              title="Chưa có bài giảng độc lập"
              text="Chỉ cần nhập tên bài giảng để bắt đầu soạn ngay."
              action={<Link className="t-btn t-btn--primary" to="/personal/lessons?create=1">Tạo bài giảng</Link>}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.recent_lessons.map((l) => (
                <div
                  key={l.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 10px',
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <Link to={`/personal/lessons/${l.id}`} style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      {l.title}
                    </Link>
                    <div className="t-sub t-small tabular-nums">
                      {[l.subject_label, l.topic_label].filter(Boolean).join(' · ') || 'Bài giảng độc lập'} · {l.duration_minutes} phút · {l.blocks_count} khối
                    </div>
                  </div>
                  <Btn small variant="secondary" onClick={() => void handleInstantLive(l.id)}>Dạy ngay</Btn>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Học viên cần quan tâm"
          actions={<Link className="t-btn t-btn--ghost" style={{ whiteSpace: 'nowrap' }} to="/personal/intelligence">Phân tích →</Link>}
        >
          {(!data?.students_needing_attention || data.students_needing_attention.length === 0) ? (
            <EmptyState
              title="Chưa có cảnh báo học viên"
              text="Khi có đủ dữ liệu bài làm thực tế (< 60%), hệ thống sẽ tự động gợi ý học viên cần củng cố."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.students_needing_attention.map((st) => (
                <div
                  key={st.student_id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                  }}
                >
                  <div>
                    <strong>{st.display_name}</strong>
                    <div className="t-sub t-small">{st.reason}</div>
                  </div>
                  <span className="tabular-nums" style={{ fontWeight: 700, color: 'var(--status-danger)' }}>
                    {st.accuracy_pct}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
