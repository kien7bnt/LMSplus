import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApexOptions } from 'apexcharts';
import { getSavedAuthUser } from '../../../api/elearningClient';
import { learningIntelligenceApi } from '../../api';
import {
  LearningIntelligenceCourseConfig,
  LearningIntelligenceOverview,
  LearningIntelligencePart,
  LearningIntelligenceReport,
  LearningIntelligenceSettings,
  LearningIntelligenceSkillMode,
} from '../../apiTypes';
import { ApexChart, getChartPalette } from '../../components/ApexChart';
import { Btn, ErrorState, Loading, PageHeader, SegmentedControl, useToast } from '../../ui';

const TARGET_OPTIONS = [550, 650, 700, 750, 800];

function statusToneClass(key?: string | null): string {
  if (key === 'ON_TARGET' || key === 'STRONG') return 'li-tone-success';
  if (key === 'CLOSE' || key === 'ON_TRACK') return 'li-tone-info';
  if (key === 'PRIORITY' || key === 'NEEDS_WORK') return 'li-tone-warning';
  return 'li-tone-muted';
}

function statusShortLabel(status: LearningIntelligencePart['status']): string {
  if (status === 'STRONG') return 'Điểm mạnh';
  if (status === 'ON_TRACK') return 'Bám sát mục tiêu';
  if (status === 'NEEDS_WORK') return 'Cần củng cố';
  return 'Chưa có dữ liệu';
}

function formatDateVn(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

interface PartChartDatum {
  label: string;
  accuracy_pct: number | null;
  target_pct: number;
}

const PartAccuracyChart: React.FC<{ items: PartChartDatum[]; targetScore: number }> = ({
  items,
  targetScore,
}) => {
  const options = useMemo<ApexOptions>(() => {
    const p = getChartPalette();
    return {
      chart: { type: 'bar' },
      colors: [p.chart1, p.borderStrong],
      plotOptions: {
        bar: {
          horizontal: false,
          columnWidth: '58%',
          borderRadius: 4,
          borderRadiusApplication: 'end',
        },
      },
      dataLabels: { enabled: false },
      stroke: { show: true, width: 2, colors: ['transparent'] },
      legend: {
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '12px',
        labels: { colors: p.textSecondary },
      },
      xaxis: {
        categories: items.map((it) => it.label),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { style: { colors: p.textPrimary, fontSize: '12px', fontWeight: 600 } },
      },
      yaxis: {
        min: 0,
        max: 100,
        tickAmount: 4,
        labels: {
          style: { colors: p.textMuted, fontSize: '11px' },
          formatter: (v: number) => `${Math.round(v)}%`,
        },
      },
      tooltip: {
        shared: true,
        intersect: false,
        y: { formatter: (v: number) => `${v}%` },
      },
    };
  }, [items]);

  const series = useMemo(
    () => [
      {
        name: 'Tỷ lệ đúng thực tế',
        data: items.map((it) => (it.accuracy_pct !== null ? it.accuracy_pct : 0)),
      },
      {
        name: `Ngưỡng mục tiêu ${targetScore}`,
        data: items.map((it) => it.target_pct),
      },
    ],
    [items, targetScore]
  );

  if (items.length === 0) return null;
  return (
    <div style={{ marginBottom: 16 }}>
      <ApexChart
        type="bar"
        series={series}
        options={options}
        height={240}
        ariaLabel="Biểu đồ so sánh tỷ lệ đúng và mục tiêu theo từng Part TOEIC"
      />
    </div>
  );
};

interface ScoreHeroRowProps {
  report: LearningIntelligenceReport;
}

const ScoreHeroRow: React.FC<ScoreHeroRowProps> = ({ report }) => {
  const summary = report.summary;
  const listening = report.skills?.LISTENING;
  const reading = report.skills?.READING;
  const estTotal = summary?.estimated_total ?? null;
  const targetScore = report.target_score || 700;
  const totalPct = estTotal !== null ? Math.max(2, Math.min(100, (estTotal / 990) * 100)) : 0;
  const targetPct = Math.max(8, Math.min(92, (targetScore / 990) * 100));

  return (
    <section className="li-hero-grid" aria-label="Tổng quan điểm ước lượng TOEIC">
      <article className="li-hero-card li-hero-card-primary">
        <div className="li-hero-label">Tổng điểm ước lượng</div>
        <div className="li-hero-value-row">
          <span className="li-hero-score li-hero-score-primary tabular-nums">
            {estTotal !== null ? estTotal : '—'}
          </span>
          <span className="li-hero-denom tabular-nums">/990</span>
        </div>
        <div className="li-hero-meta tabular-nums">
          {summary?.range_low !== null && summary?.range_high !== null && summary
            ? `Khoảng tham khảo ${summary.range_low}–${summary.range_high}`
            : 'Chưa đủ dữ liệu bài làm để ước lượng'}
        </div>
        <div
          className="li-score-track"
          role="progressbar"
          aria-valuenow={estTotal ?? 0}
          aria-valuemin={0}
          aria-valuemax={990}
          aria-label="Tổng điểm ước lượng so với mục tiêu"
        >
          <div className="li-score-fill" style={{ width: `${totalPct}%` }} />
          <span
            className="li-score-tick"
            style={{ left: `${targetPct}%` }}
            title={`Mục tiêu ${targetScore}`}
          />
        </div>
        <div className="li-hero-foot">
          <span className="li-hero-target tabular-nums">Mục tiêu {targetScore}</span>
          <span className={`li-hero-status ${statusToneClass(summary?.status_key)}`}>
            {summary?.status_label || 'Chưa có dữ liệu'}
          </span>
        </div>
      </article>

      <article className="li-hero-card">
        <div className="li-hero-label">Listening</div>
        <div className="li-hero-value-row">
          <span className="li-hero-score tabular-nums">
            {listening?.estimated_score !== null && listening?.estimated_score !== undefined
              ? listening.estimated_score
              : '—'}
          </span>
          <span className="li-hero-denom tabular-nums">/495</span>
        </div>
        <div className="li-hero-meta tabular-nums">
          {listening && listening.estimated_correct_per_100 !== null
            ? `${listening.estimated_correct_per_100}/100 đúng · ${listening.range_low}–${listening.range_high}`
            : 'Chưa có dữ liệu Listening'}
        </div>
        <div className="li-hero-sub tabular-nums">
          {listening ? `${listening.raw_correct}/${listening.raw_total} câu đã chấm · ${listening.confidence.label}` : ''}
        </div>
      </article>

      <article className="li-hero-card">
        <div className="li-hero-label">Reading</div>
        <div className="li-hero-value-row">
          <span className="li-hero-score tabular-nums">
            {reading?.estimated_score !== null && reading?.estimated_score !== undefined
              ? reading.estimated_score
              : '—'}
          </span>
          <span className="li-hero-denom tabular-nums">/495</span>
        </div>
        <div className="li-hero-meta tabular-nums">
          {reading && reading.estimated_correct_per_100 !== null
            ? `${reading.estimated_correct_per_100}/100 đúng · ${reading.range_low}–${reading.range_high}`
            : 'Chưa có dữ liệu Reading'}
        </div>
        <div className="li-hero-sub tabular-nums">
          {reading ? `${reading.raw_correct}/${reading.raw_total} câu đã chấm · ${reading.confidence.label}` : ''}
        </div>
      </article>
    </section>
  );
};

interface StudentReportViewProps {
  report: LearningIntelligenceReport;
  showStudentHeader?: boolean;
}

const StudentReportView: React.FC<StudentReportViewProps> = ({ report, showStudentHeader = false }) => {
  if (!report.eligible) {
    return (
      <div className="li-panel">
        <h3 className="li-section-title">Chưa có dữ liệu TOEIC Listening &amp; Reading</h3>
        <p className="li-muted-text">{report.scope_notice}</p>
        <p className="li-disclaimer">{report.disclaimer}</p>
      </div>
    );
  }

  const listeningParts = report.parts.filter((p) => p.skill === 'LISTENING');
  const readingParts = report.parts.filter((p) => p.skill === 'READING');
  const att = report.attendance;

  return (
    <div className="li-stack">
      {showStudentHeader && (
        <div className="li-student-banner">
          <div>
            <span className="li-code-text">{report.student.code}</span>
            <h2 className="li-student-name">{report.student.full_name}</h2>
            <p className="li-muted-text">{report.student.email}</p>
          </div>
          <div className="li-student-banner-stats tabular-nums">
            <span>{report.summary?.total_attempts ?? 0} bài kiểm tra</span>
            <span>·</span>
            <span>{report.summary?.total_questions_graded ?? 0} câu đã chấm</span>
          </div>
        </div>
      )}

      <ScoreHeroRow report={report} />

      <div className="li-disclaimer-bar">
        <span>{report.scope_notice}</span>
        <span>{report.disclaimer}</span>
      </div>

      {/* Điểm mạnh & Điểm yếu */}
      <section className="li-two-col" aria-label="Đánh giá điểm mạnh và điểm yếu">
        <article className="li-panel">
          <div className="li-panel-head">
            <h3 className="li-section-title">Điểm mạnh</h3>
            <span className="li-tone-success li-panel-meta">{report.strengths.length} mảng đạt chuẩn</span>
          </div>
          {report.strengths.length === 0 ? (
            <p className="li-muted-text">Cần thêm lượt làm bài đạt từ mục tiêu trở lên để ghi nhận điểm mạnh.</p>
          ) : (
            <ul className="li-sw-list">
              {report.strengths.map((p) => (
                <li key={p.part} className="li-sw-item">
                  <div className="li-sw-main">
                    <span className="li-part-name">{p.label} · {p.title}</span>
                    <span className="li-muted-text tabular-nums">
                      {p.correct}/{p.total} câu đúng · mục tiêu {p.target_pct}%
                    </span>
                  </div>
                  <div className="li-sw-score li-tone-success tabular-nums">{p.accuracy_pct}%</div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="li-panel">
          <div className="li-panel-head">
            <h3 className="li-section-title">Cần ưu tiên củng cố</h3>
            <span className="li-tone-danger li-panel-meta">{report.weaknesses.length} mảng dưới mục tiêu</span>
          </div>
          {report.weaknesses.length === 0 ? (
            <p className="li-muted-text">Tất cả các Part đã có dữ liệu đều đang bám sát hoặc vượt mục tiêu {report.target_score}.</p>
          ) : (
            <ul className="li-sw-list">
              {report.weaknesses.map((p) => (
                <li key={p.part} className="li-sw-item">
                  <div className="li-sw-main">
                    <span className="li-part-name">{p.label} · {p.title}</span>
                    <span className="li-muted-text tabular-nums">
                      {p.correct}/{p.total} câu đúng · thiếu {Math.abs(p.gap_pct ?? 0)}% so với mục tiêu {p.target_pct}%
                      {p.missed_related_session ? ' · Có buổi học vắng' : ''}
                    </span>
                  </div>
                  <div className="li-sw-score li-tone-danger tabular-nums">{p.accuracy_pct}%</div>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>

      {/* Phân tích theo Part 1-7 */}
      <section className="li-panel" aria-label="Phân tích chi tiết theo Part 1 đến Part 7">
        <div className="li-panel-head">
          <h3 className="li-section-title">Phân tích chi tiết theo Part (Listening &amp; Reading)</h3>
          <span className="li-muted-text">Vạch dọc thể hiện ngưỡng độ chính xác cho mục tiêu {report.target_score}</span>
        </div>
        <PartAccuracyChart
          items={[...listeningParts, ...readingParts].map((p) => ({
            label: p.label,
            accuracy_pct: p.accuracy_pct,
            target_pct: p.target_pct,
          }))}
          targetScore={report.target_score}
        />
        <div className="li-two-col-tight">
          <div>
            <h4 className="li-sub-heading">Listening (Part 1–4)</h4>
            <div className="li-part-list">
              {listeningParts.map((p) => (
                <PartRow key={p.part} part={p} />
              ))}
            </div>
          </div>
          <div>
            <h4 className="li-sub-heading">Reading (Part 5–7)</h4>
            <div className="li-part-list">
              {readingParts.map((p) => (
                <PartRow key={p.part} part={p} />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Lộ trình luyện tập cá nhân hóa */}
      <section className="li-panel" aria-label="Lộ trình luyện tập cá nhân hóa">
        <div className="li-panel-head">
          <h3 className="li-section-title">Lộ trình luyện tập cá nhân hóa</h3>
          <span className="li-muted-text">Xếp theo mức ưu tiên dựa trên kết quả làm bài và chuyên cần</span>
        </div>
        <div className="li-rec-grid">
          {report.recommendations.map((rec) => (
            <article key={rec.id} className="li-rec-card">
              <div className="li-rec-head">
                <span className="li-rec-priority tabular-nums">Ưu tiên {rec.priority}</span>
                <span className="li-muted-text">{rec.skill === 'LISTENING' ? 'Listening' : 'Reading'}</span>
              </div>
              <h4 className="li-rec-title">{rec.title}</h4>
              <p className="li-rec-reason">{rec.reason}</p>
              <Link className="li-rec-link" to={rec.action_to}>
                {rec.action_label} →
              </Link>
            </article>
          ))}
        </div>
      </section>

      {/* Buổi học & tiến độ */}
      {att && (
        <section className="li-two-col" aria-label="Đánh giá qua buổi học và tiến độ">
          <article className="li-panel">
            <div className="li-panel-head">
              <h3 className="li-section-title">Buổi học &amp; chuyên cần</h3>
              <span className="li-muted-text tabular-nums">{att.total_sessions} buổi đã diễn ra</span>
            </div>
            <div className="li-att-stats tabular-nums">
              <div className="li-att-stat">
                <span className="li-att-num">{att.attendance_pct !== null ? `${att.attendance_pct}%` : '—'}</span>
                <span className="li-muted-text">Tỷ lệ chuyên cần</span>
              </div>
              <div className="li-att-stat">
                <span className="li-att-num">{att.lessons_completed}/{att.lessons_total}</span>
                <span className="li-muted-text">Bài học hoàn thành ({att.lessons_pct}%)</span>
              </div>
              <div className="li-att-stat">
                <span className="li-att-num li-tone-warning">{att.late_count}</span>
                <span className="li-muted-text">Đi muộn</span>
              </div>
              <div className="li-att-stat">
                <span className="li-att-num li-tone-danger">{att.excused_count + att.unexcused_count}</span>
                <span className="li-muted-text">Vắng mặt</span>
              </div>
            </div>
            {att.missed_sessions.length > 0 && (
              <div className="li-missed-wrap">
                <h4 className="li-sub-heading">Buổi học cần xem lại</h4>
                <ul className="li-sw-list">
                  {att.missed_sessions.map((ms) => (
                    <li key={ms.session_id} className="li-sw-item">
                      <div className="li-sw-main">
                        <span className="li-part-name">{ms.title}</span>
                        <span className="li-muted-text tabular-nums">
                          {formatDateVn(ms.date)} · {ms.skill === 'LISTENING' ? 'Listening' : 'Reading'}
                          {ms.related_part ? ` · Liên quan Part ${ms.related_part}` : ''}
                        </span>
                      </div>
                      {ms.lesson_id ? (
                        <Link className="li-inline-link" to={`/learn/classes/${ms.class_id}/lessons/${ms.lesson_id}`}>
                          Học bù →
                        </Link>
                      ) : (
                        <span className="li-muted-text">{ms.status === 'UNEXCUSED_ABSENCE' ? 'Không phép' : 'Có phép'}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </article>

          <article className="li-panel">
            <div className="li-panel-head">
              <h3 className="li-section-title">Lịch sử bài kiểm tra &amp; luyện tập</h3>
              <span className="li-muted-text tabular-nums">{report.attempts.length} lượt đã chấm</span>
            </div>
            {report.attempts.length === 0 ? (
              <p className="li-muted-text">Chưa có bài kiểm tra Listening/Reading nào được chấm điểm.</p>
            ) : (
              <div className="li-table-wrap">
                <table className="li-table">
                  <thead>
                    <tr>
                      <th>Bài kiểm tra</th>
                      <th>Kỹ năng</th>
                      <th className="li-num-col">Đúng</th>
                      <th className="li-num-col">Ước lượng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...report.attempts].reverse().map((a) => (
                      <tr key={a.attempt_id}>
                        <td>
                          <div className="li-tbl-title">{a.exam_title}</div>
                          <div className="li-muted-text tabular-nums">{formatDateVn(a.submitted_at)}</div>
                        </td>
                        <td>{a.skill === 'LISTENING' ? 'Listening' : 'Reading'}</td>
                        <td className="li-num-col tabular-nums">
                          {a.correct_count}/{a.total_count} ({a.score_pct}%)
                        </td>
                        <td className="li-num-col tabular-nums">
                          {a.estimated_section_score !== null ? `${a.estimated_section_score}/495` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </section>
      )}
    </div>
  );
};

const PartRow: React.FC<{ part: LearningIntelligencePart }> = ({ part }) => {
  const pct = part.accuracy_pct ?? 0;
  return (
    <div className="li-part-row">
      <div className="li-part-top">
        <div className="li-part-label-wrap">
          <span className="li-part-name">{part.label}</span>
          <span className="li-muted-text">{part.title}</span>
        </div>
        <div className="li-part-numbers tabular-nums">
          <span className={statusToneClass(part.status)}>
            {part.accuracy_pct !== null ? `${part.accuracy_pct}%` : '—'}
          </span>
          <span className="li-muted-text">
            {part.total > 0 ? `(${part.correct}/${part.total})` : '(0 câu)'}
          </span>
        </div>
      </div>
      <div className="li-part-track">
        <div
          className={`li-part-fill ${statusToneClass(part.status)}`}
          style={{ width: `${part.total > 0 ? Math.max(2, Math.min(100, pct)) : 0}%` }}
        />
        <span
          className="li-score-tick"
          style={{ left: `${Math.max(5, Math.min(95, part.target_pct))}%` }}
          title={`Ngưỡng mục tiêu ${part.target_pct}%`}
        />
      </div>
      <div className="li-part-foot">
        <span className="li-muted-text tabular-nums">
          Mục tiêu {part.target_pct}% · {part.confidence.label}
          {part.missed_related_session ? ' · Vắng buổi liên quan' : ''}
        </span>
        <span className={`li-part-status ${statusToneClass(part.status)}`}>
          {statusShortLabel(part.status)}
        </span>
      </div>
    </div>
  );
};

const SKILL_MODE_OPTIONS: Array<{ value: LearningIntelligenceSkillMode; label: string }> = [
  { value: 'LISTENING', label: 'Listening (Part 1–4)' },
  { value: 'READING', label: 'Reading (Part 5–7)' },
  { value: 'BOTH', label: 'Cả 2 kỹ năng (L&R)' },
];

interface AdminSettingsPanelProps {
  onSaved: (newDefaultTarget: number) => void;
  onClose?: () => void;
}

const AdminSettingsPanel: React.FC<AdminSettingsPanelProps> = ({ onSaved, onClose }) => {
  const toast = useToast();
  const [settings, setSettings] = useState<LearningIntelligenceSettings | null>(null);
  const [enabled, setEnabled] = useState<boolean>(true);
  const [defaultTarget, setDefaultTarget] = useState<number>(700);
  const [courses, setCourses] = useState<LearningIntelligenceCourseConfig[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await learningIntelligenceApi.getSettings();
      setSettings(res);
      setEnabled(res.enabled);
      setDefaultTarget(res.default_target_score || 700);
      setCourses(res.available_courses || []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const toggleCourse = (courseId: string) => {
    setCourses((prev) =>
      prev.map((c) => (c.course_id === courseId ? { ...c, attached: !c.attached } : c))
    );
  };

  const changeSkillMode = (courseId: string, skillMode: LearningIntelligenceSkillMode) => {
    setCourses((prev) =>
      prev.map((c) => (c.course_id === courseId ? { ...c, skill_mode: skillMode } : c))
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        enabled,
        default_target_score: defaultTarget,
        courses: courses
          .filter((c) => c.attached)
          .map((c) => ({ course_id: c.course_id, skill_mode: c.skill_mode })),
      };
      await learningIntelligenceApi.updateSettings(payload);
      window.dispatchEvent(new Event('lmsplus:li-access-changed'));
      toast({
        tone: 'success',
        title: 'Đã lưu cấu hình Learning Intelligence',
        detail: enabled
          ? `Áp dụng cho ${payload.courses.length} khóa học · mục tiêu mặc định ${defaultTarget}.`
          : 'Đã tạm tắt tính năng Learning Intelligence.',
      });
      await loadSettings();
      onSaved(defaultTarget);
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể lưu cấu hình', detail: String((err as Error)?.message || err) });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="li-panel"><Loading rows={4} /></div>;
  if (error) return <div className="li-panel"><ErrorState error={error} onRetry={loadSettings} /></div>;

  const attachedCount = courses.filter((c) => c.attached).length;

  return (
    <section className="li-panel li-settings-panel" aria-label="Cài đặt hệ thống Learning Intelligence">
      <div className="li-panel-head">
        <div>
          <h3 className="li-section-title">Cài đặt hệ thống — Gắn Learning Intelligence theo khóa học</h3>
          <p className="li-muted-text">
            Quản trị viên chọn chính xác các khóa học được kích hoạt phân tích điểm mạnh/yếu và lộ trình luyện tập.
          </p>
        </div>
        {onClose && (
          <Btn type="button" variant="secondary" onClick={onClose}>
            Đóng cài đặt
          </Btn>
        )}
      </div>

      <div className="li-settings-controls">
        <label className="li-toggle-label">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>Bật tính năng Learning Intelligence cho trung tâm</span>
        </label>

        <div className="li-settings-target">
          <span className="li-muted-text">Mục tiêu mặc định:</span>
          <SegmentedControl
            ariaLabel="Chọn mục tiêu điểm TOEIC mặc định"
            value={String(defaultTarget)}
            onChange={(v) => setDefaultTarget(Number(v))}
            options={TARGET_OPTIONS.map((t) => ({ value: String(t), label: `${t}` }))}
          />
        </div>
      </div>

      <div className="li-table-wrap">
        <table className="li-table">
          <thead>
            <tr>
              <th>Kích hoạt</th>
              <th>Mã</th>
              <th>Khóa học</th>
              <th className="li-num-col">Số bài</th>
              <th className="li-num-col">Lớp mở</th>
              <th>Phạm vi kỹ năng</th>
            </tr>
          </thead>
          <tbody>
            {courses.length === 0 ? (
              <tr>
                <td colSpan={6} className="li-muted-text">Chưa có khóa học nào trong trung tâm.</td>
              </tr>
            ) : (
              courses.map((c) => (
                <tr key={c.course_id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Gắn Learning Intelligence cho ${c.code}`}
                      checked={c.attached}
                      onChange={() => toggleCourse(c.course_id)}
                    />
                  </td>
                  <td className="li-code-text">{c.code}</td>
                  <td>
                    <div className="li-tbl-title">{c.title}</div>
                    {c.subject && <div className="li-muted-text">{c.subject}</div>}
                  </td>
                  <td className="li-num-col tabular-nums">{c.lessons_count}</td>
                  <td className="li-num-col tabular-nums">{c.active_classes_count}</td>
                  <td>
                    <select
                      className="li-select"
                      value={c.skill_mode}
                      disabled={!c.attached}
                      aria-label={`Chọn kỹ năng phân tích cho ${c.code}`}
                      onChange={(e) => changeSkillMode(c.course_id, e.target.value as LearningIntelligenceSkillMode)}
                    >
                      {SKILL_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="li-settings-foot">
        <span className="li-muted-text tabular-nums">
          Đang chọn {attachedCount}/{courses.length} khóa học
          {settings?.updated_at ? ` · Cập nhật lần cuối: ${formatDateVn(settings.updated_at)}` : ' · Đang dùng cấu hình tự động mặc định (TOE101/TOE102)'}
        </span>
        <Btn type="button" variant="primary" loading={saving} onClick={handleSave}>
          Lưu cấu hình
        </Btn>
      </div>
    </section>
  );
};

export interface LearningIntelligencePageProps {
  staffMode?: boolean;
  initialSettingsOpen?: boolean;
}

export const LearningIntelligencePage: React.FC<LearningIntelligencePageProps> = ({
  staffMode = false,
  initialSettingsOpen = false,
}) => {
  const user = getSavedAuthUser();
  const isAdminUser = Boolean(user?.roles?.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN'));

  const [targetScore, setTargetScore] = useState<number>(700);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState<boolean>(initialSettingsOpen && isAdminUser);
  const [report, setReport] = useState<LearningIntelligenceReport | null>(null);
  const [overview, setOverview] = useState<LearningIntelligenceOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setShowSettings(initialSettingsOpen && isAdminUser);
  }, [initialSettingsOpen, isAdminUser]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (staffMode && !selectedStudentId) {
        const res = await learningIntelligenceApi.overview({ target_score: targetScore });
        setOverview(res);
        setReport(null);
      } else {
        const res = await learningIntelligenceApi.me({
          target_score: targetScore,
          ...(selectedStudentId ? { student_id: selectedStudentId } : {}),
        });
        setReport(res);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [staffMode, selectedStudentId, targetScore]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="t-page li-page">
      <PageHeader
        title={showSettings ? 'Cài đặt Learning Intelligence' : 'Phân tích học tập TOEIC'}
        subtitle={
          showSettings
            ? 'Bật/tắt và gắn tính năng Learning Intelligence cho từng khóa học trong trung tâm.'
            : 'Đánh giá điểm mạnh, điểm yếu và lộ trình luyện tập cho 2 kỹ năng Listening & Reading.'
        }
        actions={
          <div className="li-header-actions">
            {staffMode && selectedStudentId && !showSettings && (
              <Btn
                type="button"
                variant="secondary"
                onClick={() => setSelectedStudentId(null)}
              >
                ← Tổng quan lớp
              </Btn>
            )}
            {isAdminUser && (
              <Btn
                type="button"
                variant={showSettings ? 'primary' : 'secondary'}
                onClick={() => setShowSettings((v) => !v)}
              >
                {showSettings ? 'Xem phân tích' : 'Cài đặt khóa học'}
              </Btn>
            )}
            {!showSettings && (
              <div className="li-target-control">
                <span className="li-muted-text">Mục tiêu</span>
                <SegmentedControl
                  size="sm"
                  ariaLabel="Chọn mục tiêu điểm TOEIC"
                  value={String(targetScore)}
                  onChange={(v) => setTargetScore(Number(v))}
                  options={TARGET_OPTIONS.map((t) => ({ value: String(t), label: `${t}` }))}
                />
              </div>
            )}
          </div>
        }
      />

      {showSettings && isAdminUser && (
        <AdminSettingsPanel
          onSaved={(newDefault) => {
            setTargetScore(newDefault);
            loadData();
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showSettings ? null : loading ? (
        <Loading rows={6} />
      ) : error ? (
        <ErrorState error={error} onRetry={loadData} />
      ) : staffMode && !selectedStudentId && overview ? (
        !overview.eligible ? (
          <div className="li-panel">
            <h3 className="li-section-title">Chưa có lớp TOEIC Listening &amp; Reading</h3>
            <p className="li-muted-text">{overview.scope_notice}</p>
          </div>
        ) : (
          <div className="li-stack">
            <section className="li-hero-grid" aria-label="Tổng quan lớp TOEIC">
              <article className="li-hero-card li-hero-card-primary">
                <div className="li-hero-label">Điểm ước lượng trung bình lớp</div>
                <div className="li-hero-value-row">
                  <span className="li-hero-score li-hero-score-primary tabular-nums">
                    {overview.kpis?.avg_total ?? '—'}
                  </span>
                  <span className="li-hero-denom tabular-nums">/990</span>
                </div>
                <div className="li-hero-meta tabular-nums">
                  {overview.kpis?.on_target_count ?? 0}/{overview.kpis?.student_count ?? 0} học viên đạt mục tiêu {targetScore}
                </div>
                <div
                  className="li-score-track"
                  role="progressbar"
                  aria-valuenow={overview.kpis?.avg_total ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={990}
                  aria-label="Điểm trung bình lớp so với mục tiêu"
                >
                  <div
                    className="li-score-fill"
                    style={{
                      width: `${
                        overview.kpis?.avg_total !== null && overview.kpis?.avg_total !== undefined
                          ? Math.max(2, Math.min(100, (overview.kpis.avg_total / 990) * 100))
                          : 0
                      }%`,
                    }}
                  />
                  <span
                    className="li-score-tick"
                    style={{ left: `${Math.max(8, Math.min(92, (targetScore / 990) * 100))}%` }}
                    title={`Mục tiêu ${targetScore}`}
                  />
                </div>
                <div className="li-hero-foot">
                  <span className="li-hero-target tabular-nums">Mục tiêu {targetScore}</span>
                  <span
                    className={`li-hero-status ${
                      overview.kpis?.avg_total === null || overview.kpis?.avg_total === undefined
                        ? 'li-tone-muted'
                        : overview.kpis.avg_total >= targetScore
                          ? 'li-tone-success'
                          : overview.kpis.avg_total >= targetScore - 60
                          ? 'li-tone-info'
                          : 'li-tone-warning'
                    }`}
                  >
                    {overview.kpis?.avg_total === null || overview.kpis?.avg_total === undefined
                      ? 'Chưa đủ dữ liệu'
                      : overview.kpis.avg_total >= targetScore
                        ? 'Đạt mục tiêu'
                        : overview.kpis.avg_total >= targetScore - 60
                          ? 'Đang bám sát'
                          : 'Ưu tiên củng cố'}
                  </span>
                </div>
              </article>
              <article className="li-hero-card">
                <div className="li-hero-label">Trung bình Listening</div>
                <div className="li-hero-value-row">
                  <span className="li-hero-score tabular-nums">{overview.kpis?.avg_listening ?? '—'}</span>
                  <span className="li-hero-denom tabular-nums">/495</span>
                </div>
                <div className="li-hero-meta tabular-nums">
                  {overview.kpis?.student_count ?? 0} học viên đang theo dõi
                </div>
                <div className="li-score-track" aria-hidden="true">
                  <div
                    className="li-score-fill li-score-fill--neutral"
                    style={{
                      width: `${
                        overview.kpis?.avg_listening !== null && overview.kpis?.avg_listening !== undefined
                          ? Math.max(2, Math.min(100, (overview.kpis.avg_listening / 495) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <div className="li-hero-sub tabular-nums">
                  {overview.kpis?.avg_listening !== null && overview.kpis?.avg_listening !== undefined
                    ? `Đạt ${Math.round((overview.kpis.avg_listening / 495) * 100)}% thang điểm Listening`
                    : 'Chưa gắn khóa Listening'}
                </div>
              </article>
              <article className="li-hero-card">
                <div className="li-hero-label">Trung bình Reading</div>
                <div className="li-hero-value-row">
                  <span className="li-hero-score tabular-nums">{overview.kpis?.avg_reading ?? '—'}</span>
                  <span className="li-hero-denom tabular-nums">/495</span>
                </div>
                <div className="li-hero-meta tabular-nums">
                  {overview.kpis?.priority_count ?? 0} học viên cần ưu tiên củng cố
                </div>
                <div className="li-score-track" aria-hidden="true">
                  <div
                    className="li-score-fill li-score-fill--neutral"
                    style={{
                      width: `${
                        overview.kpis?.avg_reading !== null && overview.kpis?.avg_reading !== undefined
                          ? Math.max(2, Math.min(100, (overview.kpis.avg_reading / 495) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <div className="li-hero-sub tabular-nums">
                  {overview.kpis?.avg_reading !== null && overview.kpis?.avg_reading !== undefined
                    ? `Đạt ${Math.round((overview.kpis.avg_reading / 495) * 100)}% thang điểm Reading`
                    : 'Chưa gắn khóa Reading'}
                </div>
              </article>
            </section>

            <div className="li-disclaimer-bar">
              <span>{overview.scope_notice}</span>
              <span>{overview.disclaimer}</span>
            </div>

            <section className="li-panel" aria-label="Độ chính xác trung bình theo Part">
              <div className="li-panel-head">
                <h3 className="li-section-title">Độ chính xác toàn lớp theo Part</h3>
                <span className="li-muted-text tabular-nums">Vạch dọc thể hiện ngưỡng mục tiêu {targetScore}</span>
              </div>
              <PartAccuracyChart
                items={overview.parts_summary.map((ps) => ({
                  label: ps.label,
                  accuracy_pct: ps.accuracy_pct,
                  target_pct: ps.target_pct,
                }))}
                targetScore={targetScore}
              />
              <div className="li-table-wrap">
                <table className="li-table li-table--parts">
                  <thead>
                    <tr>
                      <th>Part</th>
                      <th>Kỹ năng</th>
                      <th className="li-bar-col">Tiến độ so với mục tiêu</th>
                      <th className="li-num-col">Tỷ lệ đúng</th>
                      <th className="li-num-col">Mục tiêu</th>
                      <th className="li-num-col">Chênh lệch</th>
                      <th className="li-num-col">HV yếu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.parts_summary.map((ps) => {
                      const gap = ps.accuracy_pct !== null ? Math.round((ps.accuracy_pct - ps.target_pct) * 10) / 10 : null;
                      const tone =
                        gap === null
                          ? 'muted'
                          : gap >= 0
                            ? 'success'
                            : gap >= -5
                              ? 'info'
                              : gap >= -10
                                ? 'warning'
                                : 'danger';
                      return (
                        <tr key={ps.part}>
                          <td className="li-part-cell">
                            <span className="li-part-name">{ps.label}</span>{' '}
                            <span className="li-muted-text">{ps.title}</span>
                          </td>
                          <td className="li-skill-cell">{ps.skill === 'LISTENING' ? 'Listening' : 'Reading'}</td>
                          <td className="li-bar-col">
                            <div className="li-part-track">
                              <div
                                className={`li-part-fill li-tone-${tone}`}
                                style={{
                                  width: `${ps.accuracy_pct !== null ? Math.max(2, Math.min(100, ps.accuracy_pct)) : 0}%`,
                                }}
                              />
                              <span
                                className="li-score-tick"
                                style={{ left: `${Math.max(5, Math.min(95, ps.target_pct))}%` }}
                                title={`Mục tiêu ${ps.target_pct}%`}
                              />
                            </div>
                          </td>
                          <td className={`li-num-col tabular-nums li-bold li-tone-${tone}`}>
                            {ps.accuracy_pct !== null ? `${ps.accuracy_pct}%` : '—'}
                          </td>
                          <td className="li-num-col tabular-nums">{ps.target_pct}%</td>
                          <td className={`li-num-col tabular-nums li-tone-${tone}`}>
                            {gap === null ? '—' : gap >= 0 ? `+${gap}%` : `${gap}%`}
                          </td>
                          <td className="li-num-col tabular-nums">{ps.students_needing_work}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="li-panel" aria-label="Danh sách học viên TOEIC">
              <div className="li-panel-head">
                <h3 className="li-section-title">Danh sách học viên theo mức độ ưu tiên</h3>
                <span className="li-muted-text">Nhấn vào học viên để xem chẩn đoán và lộ trình cá nhân</span>
              </div>
              <div className="li-table-wrap">
                <table className="li-table">
                  <thead>
                    <tr>
                      <th>Mã</th>
                      <th>Học viên</th>
                      <th className="li-num-col">Tổng /990</th>
                      <th className="li-num-col">L /495</th>
                      <th className="li-num-col">R /495</th>
                      <th className="li-num-col">Chuyên cần</th>
                      <th>Part yếu</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.students.map((st) => (
                      <tr key={st.id} className="li-clickable-row" onClick={() => setSelectedStudentId(st.id)}>
                        <td className="li-code-text">{st.code}</td>
                        <td>
                          <button
                            type="button"
                            className="li-row-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedStudentId(st.id);
                            }}
                          >
                            {st.full_name}
                          </button>
                        </td>
                        <td className="li-num-col tabular-nums li-bold">{st.estimated_total ?? '—'}</td>
                        <td className="li-num-col tabular-nums">{st.listening_score ?? '—'}</td>
                        <td className="li-num-col tabular-nums">{st.reading_score ?? '—'}</td>
                        <td className="li-num-col tabular-nums">{st.attendance_pct !== null ? `${st.attendance_pct}%` : '—'}</td>
                        <td className="li-muted-text">{st.weakest_parts.length > 0 ? st.weakest_parts.join(', ') : '—'}</td>
                        <td className={statusToneClass(st.status_key)}>{st.status_label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )
      ) : report ? (
        <StudentReportView report={report} showStudentHeader={Boolean(staffMode && selectedStudentId)} />
      ) : null}
    </div>
  );
};
