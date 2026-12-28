import React, { useMemo, useState } from 'react';
import { getSavedAuthUser } from '../../../api/elearningClient';
import {
  AcademicHolidayItem,
  CampusItem,
  ClassroomItem,
  FacilitiesOverview,
  InstructorAvailabilityItem,
  RoomType,
  ShiftPresetItem,
  masterApi,
  teachingApi,
} from '../../api';
import {
  Badge,
  Btn,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  UiSelect,
  errMsg,
  fmtDate,
  todayVn,
  useAsync,
  useToast,
  NumberInput,
} from '../../ui';
import { IconEdit, IconPlus, IconTrash } from '../../components/Icons';

export type FacilitiesSection = 'campuses' | 'classrooms' | 'shifts' | 'holidays' | 'availability';

const WEEKDAYS = [
  { v: 1, l: 'Thứ 2' },
  { v: 2, l: 'Thứ 3' },
  { v: 3, l: 'Thứ 4' },
  { v: 4, l: 'Thứ 5' },
  { v: 5, l: 'Thứ 6' },
  { v: 6, l: 'Thứ 7' },
  { v: 0, l: 'Chủ nhật' },
];

export const TimetableFacilitiesPanel: React.FC<{
  section: FacilitiesSection;
  data: FacilitiesOverview;
  onChanged: () => void;
}> = ({ section, data, onChanged }) => {
  const toast = useToast();
  const canManage = Boolean(data.capabilities?.can_manage_facilities);
  const [confirmRemove, setConfirmRemove] = useState<{ title: string; onConfirm: () => Promise<void> } | null>(null);

  // Modal states
  const [campusModal, setCampusModal] = useState<{ open: boolean; editing: CampusItem | null }>({ open: false, editing: null });
  const [roomModal, setRoomModal] = useState<{ open: boolean; editing: ClassroomItem | null }>({ open: false, editing: null });
  const [shiftModal, setShiftModal] = useState<{ open: boolean; editing: ShiftPresetItem | null }>({ open: false, editing: null });
  const [holidayModal, setHolidayModal] = useState<{ open: boolean; editing: AcademicHolidayItem | null }>({ open: false, editing: null });
  const [availModal, setAvailModal] = useState<{ open: boolean; editing: InstructorAvailabilityItem | null }>({ open: false, editing: null });

  const roomCountByCampus = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of data.classrooms) {
      map[r.campus_id] = (map[r.campus_id] || 0) + 1;
    }
    return map;
  }, [data.classrooms]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ==================== TAB: CƠ SỞ ==================== */}
      {section === 'campuses' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Danh mục Cơ sở đào tạo</h3>
              <p className="t-sub tabular-nums" style={{ margin: '4px 0 0' }}>Tổng {data.campuses.length.toLocaleString('vi-VN')} cơ sở</p>
            </div>
            {canManage && (
              <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setCampusModal({ open: true, editing: null })}>
                Thêm cơ sở
              </Btn>
            )}
          </div>

          {data.campuses.length === 0 ? (
            <EmptyState
              title="Chưa có cơ sở đào tạo nào"
              text="Thêm cơ sở đào tạo đầu tiên để quản lý phòng học và lịch giảng dạy."
              action={
                canManage ? (
                  <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setCampusModal({ open: true, editing: null })}>
                    Thêm cơ sở
                  </Btn>
                ) : undefined
              }
            />
          ) : (
            <div className="t-table-card t-table-wrap">
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 960 }}
              >
                <colgroup>
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '20%' }} />
                  <col style={{ width: '18%' }} />
                  <col style={{ width: canManage ? '23%' : '32%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '7%' }} />
                  {canManage && <col style={{ width: '9%' }} />}
                </colgroup>
                <thead>
                  <tr>
                    <th className="t-code-col">Mã cơ sở</th>
                    <th>Tên cơ sở</th>
                    <th>Đơn vị / Phụ trách</th>
                    <th>Địa chỉ</th>
                    <th className="t-date-col">Giờ hoạt động</th>
                    <th className="t-num-col">Số phòng</th>
                    {canManage && <th className="t-actions-col">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.campuses.map((cp: CampusItem) => {
                    const roomCnt = cp.classrooms_count ?? (roomCountByCampus[cp.id] || 0);
                    const canDeleteCampus = roomCnt === 0;
                    const ownerLabel = cp.department_name
                      ? cp.department_name
                      : cp.department_code
                        ? cp.department_code
                        : cp.created_by_name
                          ? cp.created_by_name
                          : 'Dùng chung toàn trung tâm';
                    return (
                    <tr key={cp.id}>
                      <td className="t-code-col">{cp.code}</td>
                      <td><strong>{cp.name}</strong></td>
                      <td className="t-sub">{ownerLabel}</td>
                      <td className="t-sub">{cp.address || '—'}</td>
                      <td className="t-date-col">{cp.open_time || '07:00'} – {cp.close_time || '21:30'}</td>
                      <td className="t-num-col tabular-nums">{roomCnt}</td>
                      {canManage && (
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => setCampusModal({ open: true, editing: cp })}
                              aria-label={`Chỉnh sửa cơ sở ${cp.name}`}
                              title="Chỉnh sửa cơ sở"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              disabled={!canDeleteCampus}
                              onClick={() =>
                                setConfirmRemove({
                                  title: `Xóa cơ sở "${cp.code} - ${cp.name}"?`,
                                  onConfirm: async () => {
                                    try {
                                      await masterApi.deleteCampus(cp.id);
                                      setConfirmRemove(null);
                                      toast({ tone: 'success', title: 'Đã xóa cơ sở đào tạo' });
                                      onChanged();
                                    } catch (ex) {
                                      toast({ tone: 'error', title: 'Không xóa được cơ sở', detail: errMsg(ex) });
                                    }
                                  },
                                })
                              }
                              aria-label={`Xóa cơ sở ${cp.name}`}
                              title={canDeleteCampus ? 'Xóa cơ sở' : `Không thể xóa cơ sở đang có ${roomCnt} phòng học`}
                            >
                              <IconTrash size={16} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB: PHÒNG HỌC ==================== */}
      {section === 'classrooms' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Danh mục Phòng học</h3>
              <p className="t-sub tabular-nums" style={{ margin: '4px 0 0' }}>Tổng {data.classrooms.length.toLocaleString('vi-VN')} phòng học</p>
            </div>
            {canManage && (
              <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setRoomModal({ open: true, editing: null })}>
                Thêm phòng học
              </Btn>
            )}
          </div>

          {data.classrooms.length === 0 ? (
            <EmptyState
              title="Chưa có phòng học nào"
              text="Thêm phòng học thuộc cơ sở để gán vào các buổi học trên thời khóa biểu."
              action={
                canManage ? (
                  <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setRoomModal({ open: true, editing: null })}>
                    Thêm phòng học
                  </Btn>
                ) : undefined
              }
            />
          ) : (
            <div className="t-table-card t-table-wrap">
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 1020 }}
              >
                <colgroup>
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: canManage ? '16%' : '25%' }} />
                  {canManage && <col style={{ width: '9%' }} />}
                </colgroup>
                <thead>
                  <tr>
                    <th>Cơ sở</th>
                    <th className="t-code-col">Mã phòng</th>
                    <th>Tên phòng học</th>
                    <th>Tầng</th>
                    <th>Loại phòng</th>
                    <th className="t-num-col">Sức chứa (chỗ)</th>
                    <th>Thiết bị</th>
                    {canManage && <th className="t-actions-col">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.classrooms.map((r: ClassroomItem) => {
                    const usedSessions = Number(r.scheduled_sessions_count || 0);
                    const canDeleteRoom = usedSessions === 0;
                    return (
                    <tr key={r.id}>
                      <td>
                        <span className="t-code-plain tabular-nums">{r.campus_code}</span>{' '}
                        <span className="t-nowrap">{r.campus_name}</span>
                      </td>
                      <td className="t-code-col">{r.code}</td>
                      <td><strong>{r.name}</strong></td>
                      <td className="t-nowrap">{r.floor || '—'}</td>
                      <td><Badge kind="roomType" value={r.room_type} /></td>
                      <td className="t-num-col tabular-nums">{r.capacity}</td>
                      <td className="t-sub">{r.equipment_note || '—'}</td>
                      {canManage && (
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => setRoomModal({ open: true, editing: r })}
                              aria-label={`Chỉnh sửa phòng học ${r.name}`}
                              title="Chỉnh sửa phòng học"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              disabled={!canDeleteRoom}
                              onClick={() =>
                                setConfirmRemove({
                                  title: `Xóa phòng học "${r.code} - ${r.name}"?`,
                                  onConfirm: async () => {
                                    try {
                                      await masterApi.deleteClassroom(r.id);
                                      setConfirmRemove(null);
                                      toast({ tone: 'success', title: 'Đã xóa phòng học' });
                                      onChanged();
                                    } catch (ex) {
                                      toast({ tone: 'error', title: 'Không xóa được phòng học', detail: errMsg(ex) });
                                    }
                                  },
                                })
                              }
                              aria-label={`Xóa phòng học ${r.name}`}
                              title={canDeleteRoom ? 'Xóa phòng học' : `Không thể xóa phòng đang có ${usedSessions} buổi học được xếp lịch`}
                            >
                              <IconTrash size={16} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB: CA HỌC ==================== */}
      {section === 'shifts' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Danh mục Ca học &amp; Khung giờ</h3>
              <p className="t-sub tabular-nums" style={{ margin: '4px 0 0' }}>Tổng {data.shifts.length.toLocaleString('vi-VN')} ca học</p>
            </div>
            {canManage && (
              <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setShiftModal({ open: true, editing: null })}>
                Thêm ca học
              </Btn>
            )}
          </div>

          {data.shifts.length === 0 ? (
            <EmptyState
              title="Chưa có ca học nào"
              text="Thêm các khung giờ / ca học để hiển thị trên lưới xếp thời khóa biểu."
              action={
                canManage ? (
                  <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setShiftModal({ open: true, editing: null })}>
                    Thêm ca học
                  </Btn>
                ) : undefined
              }
            />
          ) : (
            <div className="t-table-card t-table-wrap">
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 780 }}
              >
                <colgroup>
                  <col style={{ width: '14%' }} />
                  <col style={{ width: canManage ? '34%' : '44%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '12%' }} />
                  {canManage && <col style={{ width: '10%' }} />}
                </colgroup>
                <thead>
                  <tr>
                    <th className="t-code-col">Mã ca</th>
                    <th>Tên ca học</th>
                    <th className="t-date-col">Giờ bắt đầu</th>
                    <th className="t-date-col">Giờ kết thúc</th>
                    <th className="t-num-col">Số tiết</th>
                    {canManage && <th className="t-actions-col">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.shifts.map((sh: ShiftPresetItem) => {
                    const usedSessions = Number(sh.scheduled_sessions_count || 0);
                    const canDeleteShift = usedSessions === 0;
                    return (
                    <tr key={sh.id}>
                      <td className="t-code-col">{sh.code}</td>
                      <td><strong>{sh.title}</strong></td>
                      <td className="t-date-col">{sh.start_time}</td>
                      <td className="t-date-col">{sh.end_time}</td>
                      <td className="t-num-col tabular-nums">{sh.periods_count}</td>
                      {canManage && (
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => setShiftModal({ open: true, editing: sh })}
                              aria-label={`Chỉnh sửa ca học ${sh.code}`}
                              title="Chỉnh sửa ca học"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              disabled={!canDeleteShift}
                              onClick={() =>
                                setConfirmRemove({
                                  title: `Xóa ca học "${sh.code} - ${sh.title}"?`,
                                  onConfirm: async () => {
                                    try {
                                      await masterApi.deleteShiftPreset(sh.id);
                                      setConfirmRemove(null);
                                      toast({ tone: 'success', title: 'Đã xóa ca học' });
                                      onChanged();
                                    } catch (ex) {
                                      toast({ tone: 'error', title: 'Không xóa được ca học', detail: errMsg(ex) });
                                    }
                                  },
                                })
                              }
                              aria-label={`Xóa ca học ${sh.code}`}
                              title={canDeleteShift ? 'Xóa ca học' : `Không thể xóa ca học đang có ${usedSessions} buổi học được xếp lịch`}
                            >
                              <IconTrash size={16} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB: NGÀY NGHỈ ==================== */}
      {section === 'holidays' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Lịch nghỉ chung của Trung tâm</h3>
              <p className="t-sub tabular-nums" style={{ margin: '4px 0 0' }}>Tổng {data.holidays.length.toLocaleString('vi-VN')} kỳ nghỉ</p>
            </div>
            {canManage && (
              <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setHolidayModal({ open: true, editing: null })}>
                Thêm ngày nghỉ
              </Btn>
            )}
          </div>

          {data.holidays.length === 0 ? (
            <EmptyState
              title="Chưa có lịch nghỉ lễ nào"
              text="Thêm các ngày nghỉ lễ để hệ thống tự động né khi xếp lịch tự động hoặc tạo mẫu lặp."
              action={
                canManage ? (
                  <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setHolidayModal({ open: true, editing: null })}>
                    Thêm ngày nghỉ
                  </Btn>
                ) : undefined
              }
            />
          ) : (
            <div className="t-table-card t-table-wrap">
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 700 }}
              >
                <colgroup>
                  <col style={{ width: canManage ? '50%' : '62%' }} />
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '19%' }} />
                  {canManage && <col style={{ width: '12%' }} />}
                </colgroup>
                <thead>
                  <tr>
                    <th>Kỳ nghỉ lễ / Sự kiện</th>
                    <th className="t-date-col">Từ ngày</th>
                    <th className="t-date-col">Đến ngày</th>
                    {canManage && <th className="t-actions-col">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.holidays.map((h: AcademicHolidayItem) => (
                    <tr key={h.id}>
                      <td><strong>{h.title}</strong></td>
                      <td className="t-date-col">{fmtDate(h.start_date)}</td>
                      <td className="t-date-col">{fmtDate(h.end_date)}</td>
                      {canManage && (
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => setHolidayModal({ open: true, editing: h })}
                              aria-label={`Chỉnh sửa kỳ nghỉ ${h.title}`}
                              title="Chỉnh sửa ngày nghỉ"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action t-icon-action--danger"
                              onClick={() =>
                                setConfirmRemove({
                                  title: `Xóa kỳ nghỉ "${h.title}"?`,
                                  onConfirm: async () => {
                                    try {
                                      await masterApi.deleteHoliday(h.id);
                                      setConfirmRemove(null);
                                      toast({ tone: 'success', title: 'Đã xóa lịch nghỉ lễ' });
                                      onChanged();
                                    } catch (ex) {
                                      toast({ tone: 'error', title: 'Không xóa được lịch nghỉ', detail: errMsg(ex) });
                                    }
                                  },
                                })
                              }
                              aria-label={`Xóa kỳ nghỉ ${h.title}`}
                              title="Xóa kỳ nghỉ"
                            >
                              <IconTrash size={16} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB: LỊCH BẬN GV ==================== */}
      {section === 'availability' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Lịch bận / Lịch rảnh Giảng viên</h3>
              <p className="t-sub tabular-nums" style={{ margin: '4px 0 0' }}>Tổng {data.availabilities.length.toLocaleString('vi-VN')} lịch bận</p>
            </div>
            <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setAvailModal({ open: true, editing: null })}>
              Đăng ký lịch bận
            </Btn>
          </div>

          {data.availabilities.length === 0 ? (
            <EmptyState
              title="Chưa có khung giờ bận nào được đăng ký"
              text="Thêm khung giờ bận cố định của giảng viên để tránh xếp trùng lịch."
              action={
                <Btn variant="primary" icon={<IconPlus size={16} />} onClick={() => setAvailModal({ open: true, editing: null })}>
                  Đăng ký lịch bận
                </Btn>
              }
            />
          ) : (
            <div className="t-table-card t-table-wrap">
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 820 }}
              >
                <colgroup>
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '33%' }} />
                  <col style={{ width: '10%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Giảng viên</th>
                    <th className="t-date-col">Thứ / Ngày</th>
                    <th className="t-date-col">Khung giờ bận</th>
                    <th>Lý do</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.availabilities.map((av: InstructorAvailabilityItem) => (
                    <tr key={av.id}>
                      <td>
                        <span className="t-code-plain tabular-nums">{av.instructor_code}</span>{' '}
                        <strong>{av.instructor_name}</strong>
                      </td>
                      <td className="t-date-col">{av.rule_type === 'WEEKLY' ? WEEKDAYS.find((w) => w.v === av.weekday)?.l : fmtDate(av.specific_date)}</td>
                      <td className="t-date-col">{av.start_time} – {av.end_time}</td>
                      <td className="t-sub">{av.note || '—'}</td>
                      <td className="t-actions-col">
                        <div className="t-course-row-actions">
                          <button
                            type="button"
                            className="t-icon-action"
                            onClick={() => setAvailModal({ open: true, editing: av })}
                            aria-label={`Chỉnh sửa lịch bận của ${av.instructor_name}`}
                            title="Chỉnh sửa lịch bận"
                          >
                            <IconEdit size={16} />
                          </button>
                          <button
                            type="button"
                            className="t-icon-action t-icon-action--danger"
                            onClick={() =>
                              setConfirmRemove({
                                title: 'Xóa lịch bận giảng viên?',
                                onConfirm: async () => {
                                  try {
                                    await masterApi.deleteInstructorAvailability(av.id);
                                    setConfirmRemove(null);
                                    toast({ tone: 'success', title: 'Đã xóa khung giờ bận' });
                                    onChanged();
                                  } catch (ex) {
                                    toast({ tone: 'error', title: 'Không xóa được khung giờ bận', detail: errMsg(ex) });
                                  }
                                },
                              })
                            }
                            aria-label={`Xóa lịch bận của ${av.instructor_name}`}
                            title="Xóa khung giờ bận"
                          >
                            <IconTrash size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ==================== MODALS ==================== */}
      {campusModal.open && (
        <CampusFormModal
          initial={campusModal.editing}
          onClose={() => setCampusModal({ open: false, editing: null })}
          onSaved={() => {
            setCampusModal({ open: false, editing: null });
            onChanged();
          }}
        />
      )}

      {roomModal.open && (
        <ClassroomFormModal
          initial={roomModal.editing}
          campuses={data.campuses}
          onClose={() => setRoomModal({ open: false, editing: null })}
          onSaved={() => {
            setRoomModal({ open: false, editing: null });
            onChanged();
          }}
        />
      )}

      {shiftModal.open && (
        <ShiftFormModal
          initial={shiftModal.editing}
          onClose={() => setShiftModal({ open: false, editing: null })}
          onSaved={() => {
            setShiftModal({ open: false, editing: null });
            onChanged();
          }}
        />
      )}

      {holidayModal.open && (
        <HolidayFormModal
          initial={holidayModal.editing}
          onClose={() => setHolidayModal({ open: false, editing: null })}
          onSaved={() => {
            setHolidayModal({ open: false, editing: null });
            onChanged();
          }}
        />
      )}

      {availModal.open && (
        <AvailabilityFormModal
          initial={availModal.editing}
          canManage={canManage}
          instructors={data.instructors}
          onClose={() => setAvailModal({ open: false, editing: null })}
          onSaved={() => {
            setAvailModal({ open: false, editing: null });
            onChanged();
          }}
        />
      )}

      {confirmRemove && (
        <ConfirmDialog
          title={confirmRemove.title}
          message="Thao tác này sẽ xóa cấu hình khỏi cơ sở dữ liệu xếp lịch."
          confirmLabel="Xóa"
          danger
          onCancel={() => setConfirmRemove(null)}
          onConfirm={confirmRemove.onConfirm}
        />
      )}
    </div>
  );
};

// -------------------- Modal Cơ sở --------------------
const CampusFormModal: React.FC<{
  initial: CampusItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, onClose, onSaved }) => {
  const toast = useToast();
  const isEdit = Boolean(initial);
  const currentUser = getSavedAuthUser();
  const userRoles = currentUser?.roles || [];
  const isAdminUser = userRoles.includes('ADMIN') || userRoles.includes('SUPER_ADMIN');
  const deptsReq = useAsync(() => teachingApi.listDepartments({ active_only: 0 }), []);
  const deptOptions = deptsReq.data?.items || [];

  const [code, setCode] = useState(initial?.code || '');
  const [name, setName] = useState(initial?.name || '');
  const [address, setAddress] = useState(initial?.address || '');
  const [openTime, setOpenTime] = useState(initial?.open_time || '07:00');
  const [closeTime, setCloseTime] = useState(initial?.close_time || '21:30');
  const [departmentId, setDepartmentId] = useState<string>(initial?.department_id || '');
  const [busy, setBusy] = useState(false);

  const showDeptSelect = isAdminUser || deptOptions.length > 1;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isEdit && initial) {
        await masterApi.updateCampus(initial.id, {
          code: code.trim(),
          name: name.trim(),
          address: address.trim(),
          open_time: openTime,
          close_time: closeTime,
          ...(showDeptSelect ? { department_id: departmentId || null } : {}),
        });
        toast({ tone: 'success', title: 'Đã cập nhật cơ sở đào tạo' });
      } else {
        await masterApi.createCampus({
          code: code.trim(),
          name: name.trim(),
          address: address.trim() || undefined,
          open_time: openTime || undefined,
          close_time: closeTime || undefined,
          ...(showDeptSelect && departmentId ? { department_id: departmentId } : {}),
        });
        toast({ tone: 'success', title: 'Đã thêm cơ sở đào tạo mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: isEdit ? 'Không cập nhật được cơ sở' : 'Không thêm được cơ sở', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEdit ? `Chỉnh sửa cơ sở — ${initial?.code}` : 'Thêm cơ sở đào tạo mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="tt-campus-form" loading={busy}>
            {isEdit ? 'Lưu thay đổi' : 'Thêm cơ sở'}
          </Btn>
        </>
      }
    >
      <form id="tt-campus-form" onSubmit={submit} className="t-form-grid">
        <Field label="Mã cơ sở" required>
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: CS3-TX" maxLength={32} required />
        </Field>
        <Field label="Tên cơ sở" required>
          <input className="t-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Cơ sở 3 — Thanh Xuân" maxLength={200} required />
        </Field>
        <Field label="Giờ mở cửa">
          <input className="t-input tabular-nums" type="time" value={openTime} onChange={(e) => setOpenTime(e.target.value)} />
        </Field>
        <Field label="Giờ đóng cửa">
          <input className="t-input tabular-nums" type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} />
        </Field>
        {showDeptSelect && (
          <Field label="Đơn vị quản lý" wide>
            <UiSelect className="t-input" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              {isAdminUser && <option value="">Dùng chung toàn trung tâm (Chỉ Admin xem mặc định)</option>}
              {deptOptions.map((d) => (
                <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
              ))}
            </UiSelect>
          </Field>
        )}
        <Field label="Địa chỉ cơ sở" wide>
          <input className="t-input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Số nhà, đường, quận/huyện..." maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
};

// -------------------- Modal Phòng học --------------------
const ClassroomFormModal: React.FC<{
  initial: ClassroomItem | null;
  campuses: CampusItem[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, campuses, onClose, onSaved }) => {
  const toast = useToast();
  const isEdit = Boolean(initial);
  const [campusId, setCampusId] = useState(initial?.campus_id || campuses[0]?.id || '');
  const [code, setCode] = useState(initial?.code || '');
  const [name, setName] = useState(initial?.name || '');
  const [floor, setFloor] = useState(initial?.floor || '');
  const [roomType, setRoomType] = useState<RoomType>(initial?.room_type || 'THEORY_ROOM');
  const [capacity, setCapacity] = useState(initial?.capacity ?? 35);
  const [equipmentNote, setEquipmentNote] = useState(initial?.equipment_note || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campusId) {
      toast({ tone: 'error', title: 'Vui lòng tạo ít nhất 1 cơ sở trước khi thêm phòng' });
      return;
    }
    setBusy(true);
    try {
      if (isEdit && initial) {
        await masterApi.updateClassroom(initial.id, {
          campus_id: campusId,
          code: code.trim(),
          name: name.trim(),
          floor: floor.trim(),
          room_type: roomType,
          capacity: Number(capacity) || 35,
          equipment_note: equipmentNote.trim(),
        });
        toast({ tone: 'success', title: 'Đã cập nhật phòng học' });
      } else {
        await masterApi.createClassroom({
          campus_id: campusId,
          code: code.trim(),
          name: name.trim(),
          floor: floor.trim() || undefined,
          room_type: roomType,
          capacity: Number(capacity) || 35,
          equipment_note: equipmentNote.trim() || undefined,
        });
        toast({ tone: 'success', title: 'Đã thêm phòng học mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: isEdit ? 'Không cập nhật được phòng' : 'Không thêm được phòng', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEdit ? `Chỉnh sửa phòng học — ${initial?.code}` : 'Thêm phòng học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="tt-room-form" loading={busy}>
            {isEdit ? 'Lưu thay đổi' : 'Thêm phòng'}
          </Btn>
        </>
      }
    >
      <form id="tt-room-form" onSubmit={submit} className="t-form-grid">
        <Field label="Cơ sở" required>
          <UiSelect className="t-input" value={campusId} onChange={(e) => setCampusId(e.target.value)}>
            {campuses.map((c: CampusItem) => (
              <option key={c.id} value={c.id}>{c.code} - {c.name}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Tầng">
          <input className="t-input" value={floor} onChange={(e) => setFloor(e.target.value)} placeholder="VD: Tầng 2" maxLength={40} />
        </Field>
        <Field label="Mã phòng" required>
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: LAB-302" maxLength={32} required />
        </Field>
        <Field label="Tên phòng" required>
          <input className="t-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Phòng thực hành AI" maxLength={200} required />
        </Field>
        <Field label="Loại phòng">
          <UiSelect className="t-input" value={roomType} onChange={(e) => setRoomType(e.target.value as RoomType)}>
            <option value="THEORY_ROOM">Phòng lý thuyết</option>
            <option value="COMPUTER_LAB">Phòng máy</option>
            <option value="ONLINE">Trực tuyến</option>
          </UiSelect>
        </Field>
        <Field label="Sức chứa (chỗ)" required>
          <NumberInput className="t-input tabular-nums" min={1} max={2000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} required />
        </Field>
        <Field label="Ghi chú thiết bị" wide>
          <input className="t-input" value={equipmentNote} onChange={(e) => setEquipmentNote(e.target.value)} placeholder="VD: Máy chiếu, 35 máy tính, bảng tương tác..." maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
};

// -------------------- Modal Ca học --------------------
const ShiftFormModal: React.FC<{
  initial: ShiftPresetItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, onClose, onSaved }) => {
  const toast = useToast();
  const isEdit = Boolean(initial);
  const [code, setCode] = useState(initial?.code || '');
  const [title, setTitle] = useState(initial?.title || '');
  const [startTime, setStartTime] = useState(initial?.start_time || '07:30');
  const [endTime, setEndTime] = useState(initial?.end_time || '09:00');
  const [periodsCount, setPeriodsCount] = useState(initial?.periods_count ?? 2);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isEdit && initial) {
        await masterApi.updateShiftPreset(initial.id, {
          code: code.trim(),
          title: title.trim(),
          start_time: startTime,
          end_time: endTime,
          periods_count: Number(periodsCount) || 2,
        });
        toast({ tone: 'success', title: 'Đã cập nhật ca học' });
      } else {
        await masterApi.createShiftPreset({
          code: code.trim(),
          title: title.trim(),
          start_time: startTime,
          end_time: endTime,
          periods_count: Number(periodsCount) || 2,
        });
        toast({ tone: 'success', title: 'Đã thêm ca học mới' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: isEdit ? 'Không cập nhật được ca học' : 'Không thêm được ca học', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEdit ? `Chỉnh sửa ca học — ${initial?.code}` : 'Thêm ca học mới'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="tt-shift-form" loading={busy}>
            {isEdit ? 'Lưu thay đổi' : 'Thêm ca học'}
          </Btn>
        </>
      }
    >
      <form id="tt-shift-form" onSubmit={submit} className="t-form-grid">
        <Field label="Mã ca học" required>
          <input className="t-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: CA5" maxLength={32} required />
        </Field>
        <Field label="Số tiết" required>
          <NumberInput className="t-input tabular-nums" min={0.5} max={20} step={0.5} value={periodsCount} onChange={(e) => setPeriodsCount(Number(e.target.value))} required />
        </Field>
        <Field label="Tên ca học" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Ca 5 Chiều muộn (16:00 – 17:30)" maxLength={200} required />
        </Field>
        <Field label="Giờ bắt đầu" required>
          <input className="t-input tabular-nums" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
        </Field>
        <Field label="Giờ kết thúc" required>
          <input className="t-input tabular-nums" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
        </Field>
      </form>
    </Modal>
  );
};

// -------------------- Modal Ngày nghỉ --------------------
const HolidayFormModal: React.FC<{
  initial: AcademicHolidayItem | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, onClose, onSaved }) => {
  const toast = useToast();
  const isEdit = Boolean(initial);
  const [title, setTitle] = useState(initial?.title || '');
  const [startDate, setStartDate] = useState(initial?.start_date || todayVn(10));
  const [endDate, setEndDate] = useState(initial?.end_date || todayVn(10));
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isEdit && initial) {
        await masterApi.updateHoliday(initial.id, {
          title: title.trim(),
          start_date: startDate,
          end_date: endDate,
        });
        toast({ tone: 'success', title: 'Đã cập nhật lịch nghỉ lễ' });
      } else {
        await masterApi.createHoliday({
          title: title.trim(),
          start_date: startDate,
          end_date: endDate,
          is_recurring_yearly: false,
        });
        toast({ tone: 'success', title: 'Đã thêm lịch nghỉ trung tâm' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: isEdit ? 'Không cập nhật được ngày nghỉ' : 'Không thêm được ngày nghỉ', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEdit ? 'Chỉnh sửa ngày nghỉ lễ' : 'Thêm ngày nghỉ lễ / sự kiện'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="tt-holiday-form" loading={busy}>
            {isEdit ? 'Lưu thay đổi' : 'Thêm ngày nghỉ'}
          </Btn>
        </>
      }
    >
      <form id="tt-holiday-form" onSubmit={submit} className="t-form-grid">
        <Field label="Tên kỳ nghỉ lễ" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Nghỉ lễ Quốc khánh 2/9" maxLength={200} required />
        </Field>
        <Field label="Từ ngày" required>
          <input className="t-input tabular-nums" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
        </Field>
        <Field label="Đến ngày" required>
          <input className="t-input tabular-nums" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
        </Field>
      </form>
    </Modal>
  );
};

// -------------------- Modal Lịch bận GV --------------------
const AvailabilityFormModal: React.FC<{
  initial: InstructorAvailabilityItem | null;
  canManage: boolean;
  instructors: FacilitiesOverview['instructors'];
  onClose: () => void;
  onSaved: () => void;
}> = ({ initial, canManage, instructors, onClose, onSaved }) => {
  const toast = useToast();
  const isEdit = Boolean(initial);
  const [instructorId, setInstructorId] = useState(initial?.instructor_id || instructors[0]?.id || '');
  const [weekday, setWeekday] = useState(initial?.weekday ?? 1);
  const [startTime, setStartTime] = useState(initial?.start_time || '18:00');
  const [endTime, setEndTime] = useState(initial?.end_time || '21:00');
  const [note, setNote] = useState(initial?.note || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (isEdit && initial) {
        await masterApi.updateInstructorAvailability(initial.id, {
          instructor_id: canManage ? (instructorId || undefined) : undefined,
          rule_type: 'WEEKLY',
          weekday,
          start_time: startTime,
          end_time: endTime,
          status: 'BUSY',
          note: note.trim(),
        });
        toast({ tone: 'success', title: 'Đã cập nhật khung giờ bận giảng viên' });
      } else {
        await masterApi.createInstructorAvailability({
          instructor_id: canManage ? (instructorId || undefined) : undefined,
          rule_type: 'WEEKLY',
          weekday,
          start_time: startTime,
          end_time: endTime,
          status: 'BUSY',
          note: note.trim(),
        });
        toast({ tone: 'success', title: 'Đã đăng ký khung giờ bận giảng viên' });
      }
      onSaved();
    } catch (ex) {
      toast({ tone: 'error', title: isEdit ? 'Không cập nhật được lịch bận' : 'Không lưu được lịch bận', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isEdit ? 'Chỉnh sửa khung giờ bận giảng viên' : 'Đăng ký khung giờ bận giảng viên'}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="tt-avail-form" loading={busy}>
            {isEdit ? 'Lưu thay đổi' : 'Đăng ký bận'}
          </Btn>
        </>
      }
    >
      <form id="tt-avail-form" onSubmit={submit} className="t-form-grid">
        {canManage && (
          <Field label="Giảng viên" required wide>
            <UiSelect className="t-input" value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
              {instructors.map((ins) => (
                <option key={ins.id} value={ins.id}>{ins.code} - {ins.full_name}</option>
              ))}
            </UiSelect>
          </Field>
        )}
        <Field label="Thứ cố định hàng tuần" required wide={!canManage}>
          <UiSelect className="t-input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
            {WEEKDAYS.map((w) => (
              <option key={w.v} value={w.v}>{w.l}</option>
            ))}
          </UiSelect>
        </Field>
        <Field label="Từ giờ" required>
          <input className="t-input tabular-nums" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
        </Field>
        <Field label="Đến giờ" required>
          <input className="t-input tabular-nums" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
        </Field>
        <Field label="Lý do / Ghi chú" wide>
          <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Họp chuyên môn, công tác..." maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
};
