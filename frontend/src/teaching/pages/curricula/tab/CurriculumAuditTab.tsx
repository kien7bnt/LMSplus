import React from 'react';
import { CurriculumDetail } from '../../../api';
import { Card, EmptyState, fmtDateTime } from '../../../ui';

export const CurriculumAuditTab: React.FC<{
  auditLogs: CurriculumDetail['audit_logs'];
}> = ({ auditLogs }) => (
  <Card title="Nhật ký chỉnh sửa khung chương trình">
    {auditLogs.length === 0 ? (
      <EmptyState title="Chưa có nhật ký thay đổi" />
    ) : (
      <ul className="t-list">
        {auditLogs.map((log) => (
          <li key={log.id} className="t-list-item">
            <div>
              <strong>{log.action}</strong>
              <div className="t-muted t-small tabular-nums">
                Thực hiện bởi {log.actor_name} · {fmtDateTime(log.created_at)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    )}
  </Card>
);
