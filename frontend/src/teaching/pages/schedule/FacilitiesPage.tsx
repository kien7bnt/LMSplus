import React, { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getSavedAuthUser } from '../../../api/elearningClient';
import { masterApi } from '../../api';
import { ErrorState, Loading, PageHeader, SegmentedControl, StatCard, useAsync } from '../../ui';
import { FacilitiesSection, TimetableFacilitiesPanel } from './TimetableFacilitiesPanel';

type FacilityTab = Extract<FacilitiesSection, 'campuses' | 'classrooms' | 'shifts'>;

function resolveTab(raw: string | null): FacilityTab {
  if (raw === 'classrooms' || raw === 'shifts') return raw;
  return 'campuses';
}

export const FacilitiesPage: React.FC = () => {
  const [sp, setSp] = useSearchParams();
  const tab: FacilityTab = resolveTab(sp.get('tab'));
  const setTab = (nextTab: FacilityTab) => {
    const next = new URLSearchParams(sp);
    if (nextTab === 'campuses') next.delete('tab');
    else next.set('tab', nextTab);
    setSp(next, { replace: true });
  };

  const user = getSavedAuthUser();
  const roles = user?.roles || [];
  const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');

  const req = useAsync(() => masterApi.getFacilitiesOverview(), []);
  const data = req.data;

  const summary = useMemo(() => {
    const campuses = data?.campuses || [];
    const rooms = data?.classrooms || [];
    const totalCapacity = rooms.reduce((acc, r) => acc + Number(r.capacity || 0), 0);
    const theoryCount = rooms.filter((r) => r.room_type === 'THEORY_ROOM').length;
    const labCount = rooms.filter((r) => r.room_type === 'COMPUTER_LAB').length;
    const onlineCount = rooms.filter((r) => r.room_type === 'ONLINE').length;
    return {
      campusCount: campuses.length,
      roomCount: rooms.length,
      shiftCount: (data?.shifts || []).length,
      totalCapacity,
      theoryCount,
      labCount,
      onlineCount,
    };
  }, [data]);

  return (
    <div className="t-page">
      <PageHeader
        title="Cơ sở & Phòng học"
        subtitle="Khai báo cơ sở đào tạo, danh sách phòng học, sức chứa và ca học chuẩn theo phạm vi đơn vị và tài khoản của bạn."
        actions={
          <div className="t-actions">
            {isAdmin && (
              <Link className="t-btn t-btn--secondary" to="/admin/centers">
                Trung tâm đào tạo
              </Link>
            )}
            <Link className="t-btn t-btn--ghost" to="/teaching/timetable">
              Xếp thời khóa biểu →
            </Link>
          </div>
        }
      />

      {req.loading && !data && <Loading rows={5} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="t-stats">
            <StatCard
              label="Cơ sở đào tạo"
              value={summary.campusCount}
              hint="Thuộc phạm vi tài khoản"
            />
            <StatCard
              label="Tổng số phòng học"
              value={summary.roomCount}
              hint={`LT: ${summary.theoryCount} · TH/Lab: ${summary.labCount} · Online: ${summary.onlineCount}`}
            />
            <StatCard
              label="Tổng sức chứa"
              value={`${summary.totalCapacity.toLocaleString('vi-VN')} chỗ`}
              hint="Tính trên tất cả phòng đang khai báo"
            />
            <StatCard
              label="Ca học chuẩn"
              value={summary.shiftCount}
              hint="Dùng khi xếp thời khóa biểu"
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <SegmentedControl
              size="md"
              ariaLabel="Danh mục khai báo cơ sở vật chất"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'campuses', label: 'Cơ sở đào tạo', count: summary.campusCount },
                { value: 'classrooms', label: 'Phòng học', count: summary.roomCount },
                { value: 'shifts', label: 'Ca học chuẩn', count: summary.shiftCount },
              ]}
            />
          </div>

          <TimetableFacilitiesPanel section={tab} data={data} onChanged={req.reload} />
        </div>
      )}
    </div>
  );
};
