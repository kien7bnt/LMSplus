import React from 'react';
import { Link } from 'react-router-dom';
import { CohortSummary } from '../../../api';
import { Badge, Card, EmptyState } from '../../../ui';
import { IconEye } from '../../../components/Icons';

export const CurriculumCohortsTab: React.FC<{
  cohorts: CohortSummary[];
}> = ({ cohorts }) => (
  <Card
    title="Các Khóa học đang áp dụng khung chương trình này"
    actions={
      <Link className="t-btn t-btn--secondary t-btn--small" to="/teaching/cohorts">
        Quản lý khóa học
      </Link>
    }
  >
    {cohorts.length === 0 ? (
      <EmptyState
        title="Chưa có khóa học nào"
        text="Tạo một khóa học mới từ mục Khóa học và chọn khung chương trình này."
      />
    ) : (
      <div className="t-table-wrap">
        <table
          className="t-table t-course-table t-sub-compact"
          style={{ tableLayout: 'fixed', width: '100%', minWidth: 920 }}
        >
          <colgroup>
            <col style={{ width: '13%' }} />
            <col style={{ width: '28%' }} />
            <col style={{ width: '17%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '8%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="t-code-col">Mã khóa</th>
              <th>Tên khóa học</th>
              <th>Niên khóa / Kỳ</th>
              <th className="t-num-col">Học viên</th>
              <th className="t-num-col">Số môn</th>
              <th>Trạng thái</th>
              <th className="t-actions-col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map((ch) => (
              <tr key={ch.id}>
                <td className="t-code-col">{ch.code}</td>
                <td>
                  <Link to={`/teaching/cohorts/${ch.id}`} className="t-row-link">
                    <strong>{ch.title}</strong>
                  </Link>
                </td>
                <td className="tabular-nums">
                  {[ch.academic_year, ch.semester].filter(Boolean).join(' · ') || '—'}
                </td>
                <td className="t-num-col tabular-nums">{ch.active_students_count}</td>
                <td className="t-num-col tabular-nums">{ch.subject_classes_count}</td>
                <td>
                  <Badge kind="cohort" value={ch.status} />
                </td>
                <td className="t-actions-col">
                  <div className="t-course-row-actions">
                    <Link
                      to={`/teaching/cohorts/${ch.id}`}
                      className="t-icon-action"
                      aria-label={`Xem chi tiết khóa học ${ch.title}`}
                      title="Xem chi tiết khóa học"
                    >
                      <IconEye size={15} />
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Card>
);
