import React from 'react';
import { Link } from 'react-router-dom';
import { CourseDetail } from '../../../api';
import { IconEye } from '../../../components/Icons';
import { Badge, Card, EmptyState } from '../../../ui';

export const CourseClassesTab: React.FC<{ course: CourseDetail }> = ({ course: c }) => (
  <Card
    title="Lớp học đang sử dụng môn học"
    actions={
      <Link className="t-btn t-btn--secondary t-btn--small" to="/teaching/curricula">
        Mở Khung chương trình
      </Link>
    }
  >
    <div className="m-semantic-notice" data-tone="info">
      Môn học luôn được đóng gói vào <strong>Khung chương trình</strong>. Khi tạo <strong>Khóa học</strong> từ khung đã ban hành, hệ thống tự động tạo lớp môn học tương ứng.
    </div>
    {c.classes.length === 0 ? (
      <EmptyState
        title="Chưa có lớp môn học nào áp dụng môn học này"
        text="Hãy đưa môn học này vào một Khung chương trình, ban hành khung rồi tạo Khóa học để tự động sinh lớp môn học."
      />
    ) : (
      <div className="t-table-wrap">
        <table
          className="t-table t-course-table t-sub-compact"
          style={{ tableLayout: 'fixed', width: '100%', minWidth: 760 }}
        >
          <colgroup>
            <col style={{ width: '16%' }} />
            <col style={{ width: '44%' }} />
            <col style={{ width: '18%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '10%' }} />
          </colgroup>
          <thead>
            <tr>
              <th className="t-code-col">Mã lớp</th>
              <th>Tên lớp môn học</th>
              <th>Trạng thái</th>
              <th className="t-num-col">Học viên</th>
              <th className="t-actions-col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {c.classes.map((k) => (
              <tr key={k.id}>
                <td className="t-code-col">{k.code}</td>
                <td>
                  <Link className="t-row-link" to={`/teaching/classes/${k.id}`}>{k.title}</Link>
                </td>
                <td><Badge kind="class" value={k.status} /></td>
                <td className="t-num-col tabular-nums">{k.student_count}</td>
                <td className="t-actions-col">
                  <div className="t-course-row-actions">
                    <Link
                      to={`/teaching/classes/${k.id}`}
                      className="t-icon-action"
                      aria-label={`Xem chi tiết lớp ${k.code}`}
                      title="Xem chi tiết lớp môn học"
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
