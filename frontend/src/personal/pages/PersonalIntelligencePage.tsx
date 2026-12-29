import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ApexOptions } from 'apexcharts';
import {
  Btn,
  Card,
  CodeChip,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  FilterChipBar,
  Loading,
  PageHeader,
  ProgressMeter,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  StatCard,
  Tone,
  errMsg,
  useAsync,
  useToast,
} from '../../teaching/ui';
import { ApexChart, getChartPalette } from '../../teaching/components/ApexChart';
import { IconArrowRight, IconClock, IconPlay, IconSparkles } from '../../teaching/components/Icons';
import { personalApi } from '../api';

type SkillStatusKey = 'ALL' | 'WEAKNESS' | 'DEVELOPING' | 'STRENGTH' | 'INSUFFICIENT_DATA';
type SkillSortKey = 'accuracy_asc' | 'accuracy_desc' | 'attempts_desc' | 'time_desc';

const SKILL_STATUS_META: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  STRENGTH: { label: 'Điểm mạnh', tone: 'success' },
  DEVELOPING: { label: 'Đang tiến bộ', tone: 'warning' },
  WEAKNESS: { label: 'Cần củng cố', tone: 'danger' },
  INSUFFICIENT_DATA: { label: 'Chưa đủ dữ liệu', tone: 'neutral' },
};

const SUFFICIENCY_TONE: Record<string, 'success' | 'warning' | 'neutral'> = {
  SUFFICIENT: 'success',
  LOW_DATA: 'warning',
  VERY_LOW: 'neutral',
  NO_DATA: 'neutral',
};

const getAccuracyTone = (pct: number | null): 'success' | 'warning' | 'danger' | 'default' => {
  if (pct === null) return 'default';
  if (pct >= 80) return 'success';
  if (pct >= 60) return 'warning';
  return 'danger';
};

export const PersonalIntelligencePage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();

  const [studentId, setStudentId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [skillFilter, setSkillFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<SkillStatusKey>('ALL');
  const [sortBy, setSortBy] = useState<SkillSortKey>('accuracy_asc');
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

  const studentOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả học viên' },
      ...(studentsReq.data?.items || [])
        .filter((s) => Boolean(s.student_id))
        .map((s) => ({ value: s.student_id!, label: s.display_name })),
    ],
    [studentsReq.data]
  );

  const groupOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả nhóm' },
      ...(groupsReq.data?.items || []).map((g) => ({ value: g.id, label: g.name })),
    ],
    [groupsReq.data]
  );

  const sessionOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả buổi học' },
      ...(sessionsReq.data?.items || []).map((s) => ({ value: s.session_id, label: s.title })),
    ],
    [sessionsReq.data]
  );

  const lessonOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả bài giảng' },
      ...(lessonsReq.data?.items || []).map((l) => ({ value: l.id, label: l.title })),
    ],
    [lessonsReq.data]
  );

  const activeChips = useMemo(() => {
    const out: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (studentId) {
      out.push({
        key: 'student',
        label: 'Học viên',
        valueLabel: studentOptions.find((o) => o.value === studentId)?.label || studentId,
        onRemove: () => setStudentId(''),
      });
    }
    if (groupId) {
      out.push({
        key: 'group',
        label: 'Nhóm',
        valueLabel: groupOptions.find((o) => o.value === groupId)?.label || groupId,
        onRemove: () => setGroupId(''),
      });
    }
    if (sessionId) {
      out.push({
        key: 'session',
        label: 'Buổi học',
        valueLabel: sessionOptions.find((o) => o.value === sessionId)?.label || sessionId,
        onRemove: () => setSessionId(''),
      });
    }
    if (lessonId) {
      out.push({
        key: 'lesson',
        label: 'Bài giảng',
        valueLabel: lessonOptions.find((o) => o.value === lessonId)?.label || lessonId,
        onRemove: () => setLessonId(''),
      });
    }
    if (skillFilter.trim()) {
      out.push({
        key: 'skill',
        label: 'Kỹ năng',
        valueLabel: skillFilter.trim(),
        onRemove: () => setSkillFilter(''),
      });
    }
    return out;
  }, [studentId, groupId, sessionId, lessonId, skillFilter, studentOptions, groupOptions, sessionOptions, lessonOptions]);

  const resetFilters = () => {
    setStudentId('');
    setGroupId('');
    setSessionId('');
    setLessonId('');
    setSkillFilter('');
    setStatusFilter('ALL');
  };

  const skillCounts = useMemo(() => {
    const skills = data?.skills || [];
    return {
      all: skills.length,
      weak: skills.filter((s) => s.status === 'WEAKNESS').length,
      dev: skills.filter((s) => s.status === 'DEVELOPING').length,
      strong: skills.filter((s) => s.status === 'STRENGTH').length,
      low: skills.filter((s) => s.status === 'INSUFFICIENT_DATA').length,
    };
  }, [data?.skills]);

  const filteredSortedSkills = useMemo(() => {
    const list = (data?.skills || []).filter((sk) =>
      statusFilter === 'ALL' ? true : sk.status === statusFilter
    );
    const copy = [...list];
    if (sortBy === 'accuracy_asc') copy.sort((a, b) => a.accuracy_pct - b.accuracy_pct);
    else if (sortBy === 'accuracy_desc') copy.sort((a, b) => b.accuracy_pct - a.accuracy_pct);
    else if (sortBy === 'attempts_desc') copy.sort((a, b) => b.attempts - a.attempts);
    else if (sortBy === 'time_desc') copy.sort((a, b) => b.avg_time_sec - a.avg_time_sec);
    return copy;
  }, [data?.skills, statusFilter, sortBy]);

  const skillBarChart = useMemo(() => {
    const skills = [...(data?.skills || [])].sort((a, b) => a.accuracy_pct - b.accuracy_pct).slice(0, 12);
    const palette = getChartPalette();
    const categories = skills.map((s) => s.skill);
    const values = skills.map((s) => s.accuracy_pct);
    const barColors = skills.map((s) => {
      if (s.status === 'STRENGTH') return palette.success;
      if (s.status === 'DEVELOPING') return palette.warningBar;
      if (s.status === 'WEAKNESS') return palette.danger;
      return palette.borderStrong;
    });
    const options: ApexOptions = {
      plotOptions: {
        bar: {
          horizontal: true,
          distributed: true,
          borderRadius: 6,
          barHeight: '58%',
          dataLabels: { position: 'top' },
        },
      },
      colors: barColors,
      legend: { show: false },
      dataLabels: {
        enabled: true,
        textAnchor: 'start',
        offsetX: 6,
        formatter: (val: number) => `${val}%`,
        style: { fontSize: '12px', fontWeight: 700, colors: [palette.textPrimary] },
      },
      xaxis: {
        categories,
        min: 0,
        max: 100,
        labels: {
          formatter: (val: string) => `${val}%`,
          style: { colors: palette.textMuted, fontSize: '11.5px' },
        },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: {
        labels: {
          maxWidth: 160,
          style: { colors: palette.textPrimary, fontSize: '12.5px', fontWeight: 600 },
        },
      },
      grid: {
        borderColor: palette.borderSubtle,
        strokeDashArray: 4,
        xaxis: { lines: { show: true } },
        yaxis: { lines: { show: false } },
      },
      annotations: {
        xaxis: [
          {
            x: 80,
            borderColor: palette.success,
            strokeDashArray: 4,
            label: {
              text: 'Mục tiêu 80%',
              orientation: 'horizontal',
              position: 'top',
              style: {
                color: palette.success,
                background: palette.surface,
                fontSize: '11px',
                fontWeight: 600,
              },
            },
          },
        ],
      },
      tooltip: {
        y: {
          formatter: (val: number, opts) => {
            const idx = opts?.dataPointIndex ?? -1;
            const sk = idx >= 0 ? skills[idx] : undefined;
            return sk ? `${val}% (${sk.correct}/${sk.attempts} lượt · TB ${sk.avg_time_sec}s)` : `${val}%`;
          },
        },
      },
    };
    return {
      hasData: skills.length > 0,
      height: Math.max(220, skills.length * 46 + 44),
      series: [{ name: 'Tỷ lệ chính xác', data: values }],
      options,
    };
  }, [data?.skills]);

  const statusDonutChart = useMemo(() => {
    const palette = getChartPalette();
    const raw = [
      { label: 'Điểm mạnh', value: skillCounts.strong, color: palette.success },
      { label: 'Đang tiến bộ', value: skillCounts.dev, color: palette.warningBar },
      { label: 'Cần củng cố', value: skillCounts.weak, color: palette.danger },
      { label: 'Chưa đủ dữ liệu', value: skillCounts.low, color: palette.borderStrong },
    ].filter((d) => d.value > 0);
    const options: ApexOptions = {
      labels: raw.map((d) => d.label),
      colors: raw.map((d) => d.color),
      stroke: { width: 2, colors: [palette.surface] },
      dataLabels: { enabled: false },
      legend: {
        position: 'bottom',
        fontSize: '12px',
        labels: { colors: palette.textSecondary },
        markers: { size: 6 },
      },
      plotOptions: {
        pie: {
          donut: {
            size: '68%',
            labels: {
              show: true,
              name: { show: true, fontSize: '12px', color: palette.textMuted },
              value: {
                show: true,
                fontSize: '22px',
                fontWeight: 700,
                color: palette.textPrimary,
              },
              total: {
                show: true,
                label: 'Tổng kỹ năng',
                fontSize: '11.5px',
                color: palette.textMuted,
                formatter: () => String(skillCounts.all),
              },
            },
          },
        },
      },
      tooltip: {
        y: { formatter: (val: number) => `${val} kỹ năng` },
      },
    };
    return {
      hasData: raw.length > 0,
      series: raw.map((d) => d.value),
      options,
    };
  }, [skillCounts]);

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
      toast({
        tone: 'success',
        title: 'Đã tạo buổi học từ đề xuất',
        detail: 'Buổi được lưu ở trạng thái Chưa xếp lịch.',
      });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được buổi đề xuất', detail: errMsg(ex) });
    } finally {
      setCreatingSession(false);
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Phân tích học tập"
        subtitle="Theo dõi mức độ nắm vững kiến thức từ buổi dạy 1-1, nhóm học viên và bài giảng tự học"
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <Link className="t-btn t-btn--secondary" to="/personal/sessions">
              Mở buổi học mới
            </Link>
            {data?.recommendation.has_recommendation && (
              <Btn
                variant="primary"
                loading={creatingSession}
                icon={<IconPlay size={14} />}
                onClick={() => void handleCreateFromRecommendation()}
              >
                Tạo buổi củng cố
              </Btn>
            )}
          </div>
        }
      />

      {/* Bộ lọc ngữ cảnh gọn nhẹ */}
      <div className="p-intel-filter-bar">
        <div className="p-intel-filter-grid">
          <SearchableSelect
            ariaLabel="Lọc theo học viên"
            value={studentId}
            onChange={setStudentId}
            options={studentOptions}
          />
          <SearchableSelect
            ariaLabel="Lọc theo nhóm học viên"
            value={groupId}
            onChange={setGroupId}
            options={groupOptions}
          />
          <SearchableSelect
            ariaLabel="Lọc theo buổi học"
            value={sessionId}
            onChange={setSessionId}
            options={sessionOptions}
          />
          <SearchableSelect
            ariaLabel="Lọc theo bài giảng"
            value={lessonId}
            onChange={setLessonId}
            options={lessonOptions}
          />
          <SearchInput
            value={skillFilter}
            onChange={setSkillFilter}
            placeholder="Lọc kỹ năng (vd: Part 5, Grammar)…"
            label="Lọc theo kỹ năng"
          />
        </div>
        <FilterChipBar inline chips={activeChips} onResetAll={resetFilters} />
      </div>

      {intelReq.loading && !data ? (
        <div style={{ marginTop: 16 }}>
          <Loading rows={5} />
        </div>
      ) : intelReq.error ? (
        <div style={{ marginTop: 16 }}>
          <ErrorState error={intelReq.error} onRetry={intelReq.reload} />
        </div>
      ) : data ? (
        <div className={`p-intel-stack${intelReq.loading ? ' em-refreshing' : ''}`}>
          {/* KPI Strip phẳng 4 ô */}
          <div className="t-stats">
            <StatCard
              label="Hoạt động học tập"
              value={data.summary.total_activities}
              hint={`${data.summary.unique_learners} người học · ${data.summary.unique_sessions} buổi`}
              icon={<ContentTypeSymbol kind="class" size="sm" />}
            />
            <StatCard
              label="Lượt trả lời có chấm"
              value={data.summary.scored_attempts}
              hint={
                <span className="p-intel-kpi-hint">
                  <Tone tone={SUFFICIENCY_TONE[data.summary.sufficiency.key] || 'neutral'}>
                    {data.summary.sufficiency.label}
                  </Tone>
                </span>
              }
              icon={<ContentTypeSymbol kind="assignment" size="sm" />}
            />
            <StatCard
              label="Tỷ lệ chính xác"
              value={
                data.summary.overall_accuracy_pct !== null
                  ? `${data.summary.overall_accuracy_pct}%`
                  : '—'
              }
              hint={
                data.summary.scored_attempts === 0
                  ? 'Chưa đủ lượt làm bài'
                  : 'Mục tiêu đạt tốt ≥ 80%'
              }
              tone={getAccuracyTone(data.summary.overall_accuracy_pct)}
              icon={<ContentTypeSymbol kind="quiz" size="sm" />}
            />
            <StatCard
              label="Bài giảng đã ghi nhận"
              value={data.lesson_effectiveness.length}
              hint="Theo từng phiên bản nội dung"
              icon={<ContentTypeSymbol kind="lesson" size="sm" />}
            />
          </div>

          {/* Charts Row (8/4): Horizontal Bar + Status Donut */}
          {skillBarChart.hasData && (
            <div className="p-intel-charts-grid">
              <Card title="Tỷ lệ chính xác theo kỹ năng">
                <p className="p-intel-card-sub">
                  So sánh trực tiếp với ngưỡng mục tiêu 80% để xác định nội dung ưu tiên ôn tập
                </p>
                <ApexChart
                  type="bar"
                  height={skillBarChart.height}
                  series={skillBarChart.series}
                  options={skillBarChart.options}
                  ariaLabel="Biểu đồ tỷ lệ chính xác theo từng kỹ năng"
                />
              </Card>

              <Card title="Phân bố mức năng lực">
                <p className="p-intel-card-sub">Tổng hợp theo ngưỡng đánh giá</p>
                <div className="p-intel-donut-wrap">
                  <ApexChart
                    type="donut"
                    height={250}
                    series={statusDonutChart.series}
                    options={statusDonutChart.options}
                    ariaLabel="Biểu đồ phân bố mức năng lực các kỹ năng"
                  />
                </div>
              </Card>
            </div>
          )}

          {/* Recommendation Panel */}
          <Card
            title={
              <span className="p-intel-card-title">
                <IconSparkles size={16} />
                Đề xuất buổi học tiếp theo
              </span>
            }
            actions={
              data.recommendation.has_recommendation ? (
                <Btn
                  small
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
            <p className="p-intel-card-sub">
              {data.recommendation.has_recommendation
                ? `${data.recommendation.title} · Tổng thời lượng dự kiến ${data.recommendation.total_duration_minutes} phút`
                : 'Tự động tổng hợp từ các kỹ năng có tỷ lệ đúng thấp trong phạm vi đang lọc'}
            </p>
            {data.recommendation.data_note && (
              <div className="p-intel-note">{data.recommendation.data_note}</div>
            )}

            {data.recommendation.has_recommendation ? (
              <div className="p-intel-rec-list">
                {data.recommendation.items.map((item, idx) => (
                  <div key={item.lesson_id} className="p-intel-rec-item edu-card-hover">
                    <div className="p-intel-rec-idx tabular-nums" aria-hidden="true">
                      {idx + 1}
                    </div>
                    <div className="p-intel-rec-body">
                      <div className="p-intel-rec-head">
                        <Link
                          to={`/personal/lessons/${item.lesson_id}`}
                          className="p-intel-rec-title"
                        >
                          {item.title}
                        </Link>
                        <Tone tone="danger">{item.skill}</Tone>
                      </div>
                      <div className="p-intel-rec-reason">{item.reason}</div>
                    </div>
                    <div className="p-intel-rec-meta">
                      <span className="p-intel-rec-dur tabular-nums">
                        <IconClock size={13} />
                        {item.duration_minutes} phút
                      </span>
                      <Tone tone={SUFFICIENCY_TONE[item.sufficiency.key] || 'neutral'}>
                        {item.sufficiency.label}
                      </Tone>
                    </div>
                    <Link
                      to={`/personal/lessons/${item.lesson_id}`}
                      className="p-intel-rec-go"
                      aria-label={`Mở bài giảng ${item.title}`}
                    >
                      <IconArrowRight size={15} />
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              !data.recommendation.data_note && (
                <div className="p-intel-muted">
                  Chưa phát hiện kỹ năng nào cần củng cố ưu tiên hoặc chưa có bài giảng gắn nhãn kỹ năng tương ứng trong thư viện.
                </div>
              )
            )}
          </Card>

          {/* Skills Breakdown */}
          <Card
            title="Năng lực theo kỹ năng / chủ đề"
            actions={
              data.skills.length > 0 ? (
                <SearchableSelect
                  searchable={false}
                  ariaLabel="Sắp xếp danh sách kỹ năng"
                  value={sortBy}
                  onChange={(v) => setSortBy(v as SkillSortKey)}
                  options={[
                    { value: 'accuracy_asc', label: 'Tỷ lệ đúng: Thấp → Cao' },
                    { value: 'accuracy_desc', label: 'Tỷ lệ đúng: Cao → Thấp' },
                    { value: 'attempts_desc', label: 'Nhiều lượt làm nhất' },
                    { value: 'time_desc', label: 'Thời gian TB cao nhất' },
                  ]}
                />
              ) : undefined
            }
          >
            <p className="p-intel-card-sub">
              Dữ liệu chi tiết dùng cho theo dõi và đối chiếu cùng biểu đồ phía trên
            </p>
            {data.skills.length === 0 ? (
              <EmptyState
                title="Chưa có dữ liệu năng lực"
                text="Hãy giao câu hỏi tương tác hoặc quiz trong buổi học để hệ thống tự động thống kê điểm mạnh và điểm cần cải thiện."
                action={
                  <Link className="t-btn t-btn--primary t-btn--small" to="/personal/sessions">
                    Mở buổi học mới
                  </Link>
                }
              />
            ) : (
              <div className="p-intel-table-stack">
                <SegmentedControl<SkillStatusKey>
                  ariaLabel="Lọc kỹ năng theo mức năng lực"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: 'ALL', label: 'Tất cả', count: skillCounts.all },
                    { value: 'WEAKNESS', label: 'Cần củng cố', count: skillCounts.weak },
                    { value: 'DEVELOPING', label: 'Đang tiến bộ', count: skillCounts.dev },
                    { value: 'STRENGTH', label: 'Điểm mạnh', count: skillCounts.strong },
                    ...(skillCounts.low > 0
                      ? [{ value: 'INSUFFICIENT_DATA' as SkillStatusKey, label: 'Chưa đủ DL', count: skillCounts.low }]
                      : []),
                  ]}
                />

                {filteredSortedSkills.length === 0 ? (
                  <EmptyState
                    title="Không có kỹ năng ở mức đánh giá này"
                    text="Chọn tab Tất cả để xem lại toàn bộ danh sách kỹ năng."
                    action={
                      <Btn small variant="secondary" onClick={() => setStatusFilter('ALL')}>
                        Xem tất cả kỹ năng
                      </Btn>
                    }
                  />
                ) : (
                  <div className="t-table-wrap">
                    <table className="t-table p-intel-table">
                      <thead>
                        <tr>
                          <th>Kỹ năng / Chủ đề</th>
                          <th style={{ width: 220 }}>Tỷ lệ đúng</th>
                          <th style={{ width: 96, textAlign: 'right' }}>Số lượt</th>
                          <th style={{ width: 136 }}>Đánh giá</th>
                          <th style={{ width: 148 }}>Độ đầy đủ dữ liệu</th>
                          <th style={{ width: 108, textAlign: 'right' }}>TB thời gian</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSortedSkills.map((sk) => {
                          const meta = SKILL_STATUS_META[sk.status] || {
                            label: sk.status,
                            tone: 'neutral' as const,
                          };
                          return (
                            <tr key={sk.skill}>
                              <td>
                                <strong>{sk.skill}</strong>
                              </td>
                              <td>
                                <div className="p-intel-meter-cell" data-tone={meta.tone}>
                                  <ProgressMeter
                                    value={sk.accuracy_pct}
                                    total={100}
                                    label={`${sk.accuracy_pct}% (${sk.correct}/${sk.attempts} lượt)`}
                                  />
                                  <span className="tabular-nums p-intel-meter-pct">
                                    {sk.accuracy_pct}%
                                  </span>
                                </div>
                              </td>
                              <td className="tabular-nums" style={{ textAlign: 'right' }}>
                                {sk.correct}/{sk.attempts}
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <Tone tone={meta.tone}>{meta.label}</Tone>
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <Tone tone={SUFFICIENCY_TONE[sk.sufficiency.key] || 'neutral'}>
                                  {sk.sufficiency.label}
                                </Tone>
                              </td>
                              <td className="tabular-nums" style={{ textAlign: 'right' }}>
                                {sk.avg_time_sec}s
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Lesson Effectiveness by Version */}
          <Card title="Hiệu quả bài giảng">
            <p className="p-intel-card-sub">
              Thống kê tách biệt theo từng phiên bản nội dung đã giảng dạy
            </p>
            {data.lesson_effectiveness.length === 0 ? (
              <div className="p-intel-muted">
                Chưa có số liệu sử dụng bài giảng trong phạm vi lọc.
              </div>
            ) : (
              <div className="t-table-wrap">
                <table className="t-table p-intel-table">
                  <thead>
                    <tr>
                      <th>Bài giảng</th>
                      <th style={{ width: 96 }}>Phiên bản</th>
                      <th style={{ width: 84, textAlign: 'right' }}>Số buổi</th>
                      <th style={{ width: 96, textAlign: 'right' }}>Người học</th>
                      <th style={{ width: 96, textAlign: 'right' }}>Lượt làm</th>
                      <th style={{ width: 168 }}>Tỷ lệ đúng</th>
                      <th style={{ width: 104, textAlign: 'right' }}>Hoàn thành</th>
                      <th style={{ width: 104, textAlign: 'right' }}>TB thời gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lesson_effectiveness.map((row) => {
                      const accTone =
                        row.accuracy_pct === null
                          ? 'neutral'
                          : row.accuracy_pct >= 80
                            ? 'success'
                            : row.accuracy_pct >= 60
                              ? 'warning'
                              : 'danger';
                      return (
                        <tr key={`${row.lesson_id}-v${row.version_number || 0}`}>
                          <td>
                            <Link
                              to={`/personal/lessons/${row.lesson_id}`}
                              className="p-intel-lesson-link"
                            >
                              {row.lesson_title}
                            </Link>
                          </td>
                          <td className="tabular-nums">
                            <CodeChip>{row.version_number ? `v${row.version_number}` : 'Nháp'}</CodeChip>
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {row.sessions_count}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {row.learners_count}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {row.attempts}
                          </td>
                          <td>
                            {row.accuracy_pct !== null ? (
                              <div className="p-intel-meter-cell" data-tone={accTone}>
                                <ProgressMeter value={row.accuracy_pct} total={100} />
                                <span className="tabular-nums p-intel-meter-pct">
                                  {row.accuracy_pct}%
                                </span>
                              </div>
                            ) : (
                              <span className="p-intel-muted">—</span>
                            )}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {row.completions}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>
                            {row.avg_time_sec}s
                          </td>
                        </tr>
                      );
                    })}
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
