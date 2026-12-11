import React from 'react';
import { CourseDetail } from '../../../api';
import { Card, SmartImage } from '../../../ui';

export const CourseGeneralInfoPanel: React.FC<{ course: CourseDetail }> = ({ course: c }) => {
  const authorInstructors =
    Array.isArray(c.author_instructors) && c.author_instructors.length > 0
      ? c.author_instructors.filter((u) => u?.full_name)
      : c.instructor_name
        ? [{ id: c.instructor_id, code: '', full_name: c.instructor_name }]
        : [];
  const authorIdSet = new Set(authorInstructors.map((u) => u.id).filter(Boolean));
  const extraTeachingInstructors = (Array.isArray(c.teaching_instructors) ? c.teaching_instructors : []).filter(
    (u) => u?.full_name && (!u.id || !authorIdSet.has(u.id))
  );

  return (
    <Card title="Thông tin chung">
      {c.thumbnail_url && (
        <div className="t-img-preview t-course-cover-preview" style={{ marginBottom: 16 }}>
          <SmartImage src={c.thumbnail_url} alt={c.title} />
          {c.thumbnail_url.startsWith('data:image/') && (
            <div className="t-course-cover-scrim">
              <span className="t-course-cover-scrim__code tabular-nums">{c.code}</span>
              <strong>{c.title}</strong>
            </div>
          )}
        </div>
      )}
      <dl className="t-dl t-dl--course-info">
        <dt>Mã môn học</dt>
        <dd className="tabular-nums">{c.code}</dd>
        {c.subject && (
          <>
            <dt>Lĩnh vực / Bộ môn</dt>
            <dd>{c.subject}</dd>
          </>
        )}
        <dt>Khoa / Đơn vị chủ quản</dt>
        <dd>{c.department_name || <span className="t-sub">Chưa phân đơn vị</span>}</dd>
        {Array.isArray(c.department_relations) &&
          c.department_relations.filter((r) => r.relation_type === 'CO_TEACHING').length > 0 && (
            <>
              <dt>Đơn vị phối hợp</dt>
              <dd>
                {c.department_relations
                  .filter((r) => r.relation_type === 'CO_TEACHING')
                  .map((r) => r.department_name || r.department_code)
                  .filter(Boolean)
                  .join(', ')}
              </dd>
            </>
          )}
        <dt>Đội ngũ giảng viên biên soạn</dt>
        <dd>
          {authorInstructors.length > 0 ? (
            authorInstructors
              .map((u, idx) => `${u.full_name}${idx === 0 && authorInstructors.length > 1 ? ' (Chính)' : ''}`)
              .join(', ')
          ) : c.instructor_name ? (
            c.instructor_name
          ) : (
            <span className="t-sub">Chưa cập nhật</span>
          )}
        </dd>
        {(Array.isArray(c.teaching_instructors) && c.teaching_instructors.length > 0) || extraTeachingInstructors.length > 0 ? (
          <>
            <dt>Giảng viên đứng lớp (theo Lớp môn học)</dt>
            <dd>
              {(c.teaching_instructors && c.teaching_instructors.length > 0
                ? c.teaching_instructors
                : extraTeachingInstructors
              )
                .map((u) => u.full_name)
                .filter(Boolean)
                .join(', ')}
            </dd>
          </>
        ) : null}
        {[
          ['Mô tả / Mục tiêu học tập', c.description],
          ['Đối tượng học', c.target_audience],
        ].map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd style={{ whiteSpace: 'pre-line' }}>{v || <span className="t-sub">Chưa cập nhật</span>}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Card>
  );
};
