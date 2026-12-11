import React from 'react';
import { Link } from 'react-router-dom';
import { CourseDetail } from '../../../api';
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
    <div className="m-semantic-notice" data-tone="info" style={{ marginBottom: 14 }}>
      Môn học luôn được đóng gói vào <strong>Khung chương trình</strong>. Khi tạo <strong>Khóa học</strong> từ khung đã ban hành, hệ thống tự động tạo lớp môn học tương ứng.
    </div>
    {c.classes.length === 0 ? (
      <EmptyState
        title="Chưa có lớp môn học nào áp dụng môn học này"
        text="Hãy đưa môn học này vào một Khung chương trình, ban hành khung rồi tạo Khóa học để tự động sinh lớp môn học."
      />
    ) : (
      <div className="t-table-wrap">
        <table className="t-table">
          <thead>
            <tr>
              <th>Lớp</th>
              <th>Trạng thái</th>
              <th className="num">Học viên</th>
            </tr>
          </thead>
          <tbody>
            {c.classes.map((k) => (
              <tr key={k.id}>
                <td>
                  <Link className="t-row-link" to={`/teaching/classes/${k.id}`}>{k.code}</Link>
                  <span className="t-sub">{k.title}</span>
                </td>
                <td><Badge kind="class" value={k.status} /></td>
                <td className="num">{k.student_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Card>
);
