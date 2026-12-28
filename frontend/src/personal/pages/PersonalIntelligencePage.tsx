import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  StatCard,
  errMsg,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { IconPlay } from '../../teaching/components/Icons';
import { personalApi } from '../api';

const SKILL_STATUS_META: Record<string, { label: string; color: string }> = {
  STRENGTH: { label: 'Điểm mạnh', color: 'var(--status-success)' },
  DEVELOPING: { label: 'Đang tiến bộ', color: 'var(--status-warning)' },
  WEAKNESS: { label: 'Cần củng cố', color: 'var(--status-danger)' },
  INSUFFICIENT_DATA: { label: 'Chưa đủ dữ liệu', color: 'var(--text-muted)' },
};

export const PersonalIntelligencePage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();

  const [studentId, setStudentId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [skillFilter, setSkillFilter] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);

  const studentsReq = useAsync(() => personalApi.listStudents(), []);
  const groupsReq = useAsync(() => personalApi.listGroups(), []);
  const sessionsReq = useAsync(() => personalApi.listSessions(), []);
  const lessonsReq = useAsync(() => personalApi.listLessons(), []);

  const intelReq = useAsync(
    () =>
      personalApi.intelligence({
        student_id: studentId || undefined,
        group_id: groupId || undefined,
        session_id: sessionId || undefined,
        lesson_id: lessonId || undefined,
        skill: skillFilter.trim() || undefined,
      }),
    [studentId, groupId, sessionId, lessonId, skillFilter]
  );

  const data = intelReq.data;

  const handleCreateFromRecommendation = async () => {
    const rec = data?.recommendation;
    if (!rec || !rec.has_recommendation) return;
    setCreatingSession(true);
    try {
      const res = await personalApi.createSessionFromRecommendation({
        title: rec.title || 'Buổi học đề xuất củng cố năng lực',
        lesson_ids: rec.items.map((i) => i.lesson_id),
        student_group_id: groupId || null,
        reason: rec.items.map((i) => i.reason).join(' | '),
      });
      toast({ tone: 'success', title: 'Đã tạo buổi học từ đề xuất', detail: 'Buổi được lưu ở trạng thái Chưa xếp lịch.' });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được buổi đề xuất', detail: errMsg(ex) });
    } finally {
      setCreatingSession(false);
    }
  };

  const resetFilters = () => {
    setStudentId('');
    setGroupId('');
    setSessionId('');
    setLessonId('');
    setSkillFilter('');
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Phân tích học tập"
        subtitle="Theo dõi kết quả từ buổi học độc lập, dạy 1-1, nhóm học viên và bài giảng tự học"
        actions={
          <Link className="t-btn t-btn--secondary" to="/personal/sessions">
            Mở buổi học mới
          </Link>
        }
      />

      {/* Context Filter Bar */}
      <Card title="Phạm vi phân tích">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end' }}>
          <Field label="Học viên">
            <select className="t-input" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">Tất cả học viên</option>
              {(studentsReq.data?.items || [])
                .filter((s) => Boolean(s.student_id))
                .map((s) => (
                  <option key={s.id} value={s.student_id!}>{s.display_name}</option>
                ))}
            </select>
          </Field>
          <Field label="Nhóm học viên">
            <select className="t-input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Tất cả nhóm</option>
              {(groupsReq.data?.items || []).map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Buổi học">
            <select className="t-input" value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
              <option value="">Tất cả buổi học</option>
              {(sessionsReq.data?.items || []).map((s) => (
                <option key={s.session_id} value={s.session_id}>{s.title}</option>
              ))}
            </select>
          </Field>
          <Field label="Bài giảng">
            <select className="t-input" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              <option value="">Tất cả bài giảng</option>
              {(lessonsReq.data?.items || []).map((l) => (
                <option key={l.id} value={l.id}>{l.title}</option>
              ))}
            </select>
          </Field>
          <Field label="Lọc kỹ năng">
            <input
              className="t-input"
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              placeholder="vd: Part 5, Grammar, HTML..."
            />
          </Field>
          <Btn variant="secondary" onClick={resetFilters}>Đặt lại</Btn>
        </div>
      </Card>

      {intelReq.loading && !data ? (
        <div style={{ marginTop: 16 }}><Loading rows={5} /></div>
      ) : intelReq.error ? (
        <div style={{ marginTop: 16 }}><ErrorState error={intelReq.error} onRetry={intelReq.reload} /></div>
      ) : data ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 16 }}>
          {/* Summary Stats */}
          <div className="t-stats">
            <StatCard
              label="Hoạt động học tập"
              value={data.summary.total_activities}
              hint={`${data.summary.unique_learners} người học · ${data.summary.unique_sessions} buổi`}
            />
            <StatCard
              label="Lượt trả lời có chấm"
              value={data.summary.scored_attempts}
              hint={`Mức dữ liệu: ${data.summary.sufficiency.label}`}
            />
            <StatCard
              label="Tỷ lệ chính xác"
              value={data.summary.overall_accuracy_pct !== null ? `${data.summary.overall_accuracy_pct}%` : '—'}
              hint={data.summary.scored_attempts === 0 ? 'Chưa đủ lượt làm bài' : 'Trung bình phạm vi đang lọc'}
            />
            <StatCard
              label="Bài giảng đã ghi nhận"
              value={data.lesson_effectiveness.length}
              hint="Theo từng phiên bản nội dung"
            />
          </div>

          {/* Recommendation Panel */}
          <Card
            title="Đề xuất buổi học tiếp theo"
            actions={
              data.recommendation.has_recommendation ? (
                <Btn
                  variant="primary"
                  loading={creatingSession}
                  icon={<IconPlay size={14} />}
                  onClick={() => void handleCreateFromRecommendation()}
                >
                  Tạo buổi từ đề xuất
                </Btn>
              ) : undefined
            }
          >
            {data.recommendation.data_note && (
              <div
                style={{
                  marginBottom: data.recommendation.has_recommendation ? 12 : 0,
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-surface-subtle)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 13,
                  color: 'var(--text-secondary)',
                }}
              >
                {data.recommendation.data_note}
              </div>
            )}

            {data.recommendation.has_recommendation ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {data.recommendation.title} · Tổng thời lượng dự kiến: {data.recommendation.total_duration_minutes} phút
                </div>
                {data.recommendation.items.map((item) => (
                  <div
                    key={item.lesson_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{item.title}</div>
                      <div className="t-sub t-small" style={{ marginTop: 2 }}>{item.reason}</div>
                    </div>
                    <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="tabular-nums" style={{ fontSize: 13, fontWeight: 600 }}>{item.duration_minutes} phút</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{item.sufficiency.label}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              !data.recommendation.data_note && (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Chưa phát hiện kỹ năng nào cần củng cố ưu tiên hoặc chưa có bài giảng gắn nhãn kỹ năng tương ứng trong thư viện.
                </div>
              )
            )}
          </Card>

          {/* Skills Breakdown */}
          <Card title="Năng lực theo kỹ năng / chủ đề">
            {data.skills.length === 0 ? (
              <EmptyState
                title="Chưa có dữ liệu năng lực"
                text="Hãy giao câu hỏi tương tác hoặc quiz trong buổi học để hệ thống tự động thống kê điểm mạnh và điểm cần cải thiện."
              />
            ) : (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Kỹ năng / Chủ đề</th>
                      <th>Tỷ lệ đúng</th>
                      <th>Số lượt</th>
                      <th>Đánh giá</th>
                      <th>Độ đầy đủ dữ liệu</th>
                      <th>TB thời gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.skills.map((sk) => {
                      const meta = SKILL_STATUS_META[sk.status] || { label: sk.status, color: 'var(--text-muted)' };
                      return (
                        <tr key={sk.skill}>
                          <td><strong>{sk.skill}</strong></td>
                          <td style={{ minWidth: 160 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{ flex: 1, height: 8, background: 'var(--bg-surface-subtle)', borderRadius: 9999, overflow: 'hidden' }}>
                                <div
                                  style={{
                                    width: `${Math.min(100, Math.max(0, sk.accuracy_pct))}%`,
                                    height: '100%',
                                    background: meta.color === 'var(--text-muted)' ? 'var(--border-strong)' : meta.color,
                                  }}
                                />
                              </div>
                              <span className="tabular-nums" style={{ fontWeight: 700, minWidth: 38, textAlign: 'right' }}>
                                {sk.accuracy_pct}%
                              </span>
                            </div>
                          </td>
                          <td className="tabular-nums">{sk.correct}/{sk.attempts}</td>
                          <td>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: meta.color }}>{meta.label}</span>
                          </td>
                          <td style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{sk.sufficiency.label}</td>
                          <td className="tabular-nums">{sk.avg_time_sec}s</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Lesson Effectiveness by Version */}
          <Card title="Hiệu quả bài giảng (phân biệt theo phiên bản)">
            {data.lesson_effectiveness.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Chưa có số liệu sử dụng bài giảng trong phạm vi lọc.
              </div>
            ) : (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Bài giảng</th>
                      <th>Phiên bản</th>
                      <th>Số buổi</th>
                      <th>Người học</th>
                      <th>Lượt trả lời</th>
                      <th>Tỷ lệ đúng</th>
                      <th>Hoàn thành</th>
                      <th>TB thời gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lesson_effectiveness.map((row) => (
                      <tr key={`${row.lesson_id}-v${row.version_number || 0}`}>
                        <td>
                          <Link to={`/personal/lessons/${row.lesson_id}`} style={{ fontWeight: 600, color: 'var(--brand-ink)', textDecoration: 'none' }}>
                            {row.lesson_title}
                          </Link>
                        </td>
                        <td className="tabular-nums">{row.version_number ? `v${row.version_number}` : 'Bản nháp'}</td>
                        <td className="tabular-nums">{row.sessions_count}</td>
                        <td className="tabular-nums">{row.learners_count}</td>
                        <td className="tabular-nums">{row.attempts}</td>
                        <td className="tabular-nums">{row.accuracy_pct !== null ? `${row.accuracy_pct}%` : '—'}</td>
                        <td className="tabular-nums">{row.completions}</td>
                        <td className="tabular-nums">{row.avg_time_sec}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
};
