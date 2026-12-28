/**
 * Quản trị Đa Trung tâm Đào tạo Ngắn hạn (Multi-Tenant Training Centers).
 * Cho phép Quản trị tối cao khởi tạo & điều phối nhiều trung tâm vận hành độc lập;
 * Quản trị viên trung tâm tự cấu hình quy định điểm danh, ca học, hình thức dạy & hạn mức riêng.
 */
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getActiveTenantId, setActiveTenantId } from '../../../api/elearningClient';
import {
  DeliveryMode,
  TenantMemberItem,
  TenantSettings,
  TenantSummary,
  TrainingCenterType,
  tenantsApi,
} from '../../api';
import {
  Btn,
  Card,
  CodeChip,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedControl,
  StatCard,
  Tone,
  UiSelect,
  errMsg,
  normalizeViText,
  useAsync,
  useToast,
  NumberInput,
} from '../../ui';
import { IconEdit, IconPlus, IconShield, IconTrash } from '../../components/Icons';

const CENTER_TYPE_LABELS: Record<TrainingCenterType, string> = {
  SHORT_TERM: 'Đào tạo ngắn hạn',
  LANGUAGE: 'Ngoại ngữ',
  IT_BOOTCAMP: 'Tin học & Lập trình',
  VOCATIONAL: 'Đào tạo nghề',
  CORPORATE: 'Đào tạo doanh nghiệp',
};

const CENTER_TYPE_OPTIONS: Array<{ value: TrainingCenterType; label: string }> = [
  { value: 'SHORT_TERM', label: CENTER_TYPE_LABELS.SHORT_TERM },
  { value: 'IT_BOOTCAMP', label: CENTER_TYPE_LABELS.IT_BOOTCAMP },
  { value: 'LANGUAGE', label: CENTER_TYPE_LABELS.LANGUAGE },
  { value: 'VOCATIONAL', label: CENTER_TYPE_LABELS.VOCATIONAL },
  { value: 'CORPORATE', label: CENTER_TYPE_LABELS.CORPORATE },
];

const DELIVERY_MODE_LABELS: Record<DeliveryMode, string> = {
  OFFLINE: 'Trực tiếp',
  ONLINE: 'Trực tuyến',
  HYBRID: 'Kết hợp',
};

const ASSIGNABLE_ROLE_OPTIONS = [
  { value: 'ADMIN', label: 'Quản trị trung tâm' },
  { value: 'HEAD_OF_UNIT', label: 'Trưởng đơn vị' },
  { value: 'HEAD_OF_DEPARTMENT', label: 'Trưởng bộ môn' },
  { value: 'ACADEMIC_STAFF', label: 'Cán bộ đào tạo' },
  { value: 'INSTRUCTOR', label: 'Giảng viên' },
];

const ASSIGNABLE_ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Quản trị tối cao',
  ADMIN: 'Quản trị trung tâm',
  HEAD_OF_UNIT: 'Trưởng đơn vị',
  HEAD_OF_DEPARTMENT: 'Trưởng bộ môn',
  ACADEMIC_STAFF: 'Cán bộ đào tạo',
  INSTRUCTOR: 'Giảng viên',
  TEACHING_ASSISTANT: 'Trợ giảng',
  STUDENT: 'Học viên',
};

const DEFAULT_FORM_SETTINGS: Required<TenantSettings> = {
  rolling_intake_enabled: true,
  default_delivery_mode: 'HYBRID',
  default_minutes_per_period: 45,
  attendance_warning_pct: 80,
  late_counts_as_present: true,
  excused_in_denominator: false,
  auto_outcome_certificate: true,
  short_term_mode: true,
  currency: 'VND',
};

interface CenterFormState {
  code: string;
  name: string;
  short_name: string;
  center_type: TrainingCenterType;
  contact_phone: string;
  contact_email: string;
  address: string;
  max_active_students: number;
  is_active: boolean;
  settings: Required<TenantSettings>;
  create_admin: boolean;
  admin_full_name: string;
  admin_email: string;
  admin_code: string;
  admin_password: string;
}

function buildInitialForm(target?: TenantSummary | null): CenterFormState {
  const st = target?.settings || {};
  return {
    code: target?.code || '',
    name: target?.name || '',
    short_name: target?.short_name || '',
    center_type: target?.center_type || 'SHORT_TERM',
    contact_phone: target?.contact_phone || '',
    contact_email: target?.contact_email || '',
    address: target?.address || '',
    max_active_students: Number(target?.max_active_students || 2000),
    is_active: target ? target.is_active : true,
    settings: {
      rolling_intake_enabled: st.rolling_intake_enabled ?? DEFAULT_FORM_SETTINGS.rolling_intake_enabled,
      default_delivery_mode: st.default_delivery_mode ?? DEFAULT_FORM_SETTINGS.default_delivery_mode,
      default_minutes_per_period: Number(st.default_minutes_per_period ?? DEFAULT_FORM_SETTINGS.default_minutes_per_period),
      attendance_warning_pct: Number(st.attendance_warning_pct ?? DEFAULT_FORM_SETTINGS.attendance_warning_pct),
      late_counts_as_present: st.late_counts_as_present ?? DEFAULT_FORM_SETTINGS.late_counts_as_present,
      excused_in_denominator: st.excused_in_denominator ?? DEFAULT_FORM_SETTINGS.excused_in_denominator,
      auto_outcome_certificate: st.auto_outcome_certificate ?? DEFAULT_FORM_SETTINGS.auto_outcome_certificate,
      short_term_mode: st.short_term_mode ?? DEFAULT_FORM_SETTINGS.short_term_mode,
      currency: String(st.currency ?? DEFAULT_FORM_SETTINGS.currency),
    },
    create_admin: false,
    admin_full_name: '',
    admin_email: '',
    admin_code: '',
    admin_password: '',
  };
}

export const TrainingCentersPage: React.FC = () => {
  const toast = useToast();
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingCenter, setEditingCenter] = useState<TenantSummary | null>(null);
  const [form, setForm] = useState<CenterFormState>(() => buildInitialForm());
  const [saving, setSaving] = useState(false);

  const [membersTarget, setMembersTarget] = useState<TenantSummary | null>(null);
  const [members, setMembers] = useState<TenantMemberItem[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRoles, setMemberRoles] = useState<string[]>(['INSTRUCTOR']);
  const [assigningMember, setAssigningMember] = useState(false);
  const [memberFilter, setMemberFilter] = useState<'all' | 'staff' | 'student' | 'secondary'>('all');
  const [memberQuery, setMemberQuery] = useState('');

  const state = useAsync(async () => {
    return await tenantsApi.list({ include_inactive: 1 });
  }, []);

  const currentTenantId = getActiveTenantId() || state.data?.current_tenant_id || 'ten_default';
  const capabilities = state.data?.capabilities || { can_create: false, can_manage_current: false, can_switch: false };
  const centers = state.data?.items || [];

  const activeCenter = useMemo(
    () => centers.find((c) => c.id === currentTenantId) || centers[0] || null,
    [centers, currentTenantId]
  );

  const filteredCenters = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return centers.filter((c) => {
      if (statusFilter === 'active' && !c.is_active) return false;
      if (statusFilter === 'inactive' && c.is_active) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.short_name || '').toLowerCase().includes(q) ||
        (c.contact_email || '').toLowerCase().includes(q)
      );
    });
  }, [centers, searchText, statusFilter]);

  const totals = useMemo(() => {
    return centers.reduce(
      (acc, c) => {
        if (c.is_active) acc.active += 1;
        acc.courses += Number(c.courses_count || 0);
        acc.classes += Number(c.active_classes_count || 0);
        acc.students += Number(c.active_students_count || 0);
        return acc;
      },
      { active: 0, courses: 0, classes: 0, students: 0 }
    );
  }, [centers]);

  const openCreateModal = () => {
    setEditingCenter(null);
    setForm(buildInitialForm());
    setFormOpen(true);
  };

  const openEditModal = (center: TenantSummary) => {
    setEditingCenter(center);
    setForm(buildInitialForm(center));
    setFormOpen(true);
  };

  const handleSaveCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      toast({ tone: 'info', title: 'Thiếu thông tin bắt buộc', detail: 'Vui lòng nhập mã và tên trung tâm.' });
      return;
    }
    if (!editingCenter && form.create_admin) {
      if (!form.admin_full_name.trim() || !form.admin_email.trim() || form.admin_password.length < 6) {
        toast({
          tone: 'info',
          title: 'Thông tin Quản trị viên chưa đầy đủ',
          detail: 'Vui lòng nhập họ tên, email và mật khẩu ít nhất 6 ký tự.',
        });
        return;
      }
    }

    setSaving(true);
    try {
      if (editingCenter) {
        await tenantsApi.update(editingCenter.id, {
          name: form.name.trim(),
          short_name: form.short_name.trim() || form.name.trim().slice(0, 24),
          center_type: form.center_type,
          contact_phone: form.contact_phone.trim(),
          contact_email: form.contact_email.trim(),
          address: form.address.trim(),
          max_active_students: form.max_active_students,
          is_active: form.is_active,
          settings: form.settings,
        });
        toast({ tone: 'success', title: 'Đã cập nhật cấu hình trung tâm' });
      } else {
        const res = await tenantsApi.create({
          code: form.code.trim().toUpperCase(),
          name: form.name.trim(),
          short_name: form.short_name.trim() || form.name.trim().slice(0, 24),
          center_type: form.center_type,
          contact_phone: form.contact_phone.trim(),
          contact_email: form.contact_email.trim(),
          address: form.address.trim(),
          max_active_students: form.max_active_students,
          settings: form.settings,
          ...(form.create_admin
            ? {
                admin_full_name: form.admin_full_name.trim(),
                admin_email: form.admin_email.trim(),
                ...(form.admin_code.trim() ? { admin_code: form.admin_code.trim().toUpperCase() } : {}),
                admin_password: form.admin_password,
              }
            : {}),
        });
        toast({
          tone: 'success',
          title: `Đã khởi tạo trung tâm ${res.tenant.name}`,
          detail: res.admin_user ? `Đã tạo tài khoản Quản trị viên ${res.admin_user.email}` : undefined,
        });
      }
      setFormOpen(false);
      state.reload();
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể lưu trung tâm', detail: errMsg(err) });
    } finally {
      setSaving(false);
    }
  };

  const openMembersModal = async (center: TenantSummary) => {
    setMembersTarget(center);
    setMemberEmail('');
    setMemberRoles(['INSTRUCTOR']);
    setMemberFilter('all');
    setMemberQuery('');
    setMembersLoading(true);
    try {
      const res = await tenantsApi.listMembers(center.id);
      setMembers(res.items || []);
    } catch (err) {
      toast({ tone: 'error', title: 'Không tải được danh sách nhân sự', detail: errMsg(err) });
    } finally {
      setMembersLoading(false);
    }
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!membersTarget || !memberEmail.trim()) return;
    setAssigningMember(true);
    try {
      await tenantsApi.assignMember(membersTarget.id, {
        email: memberEmail.trim(),
        roles: memberRoles.length > 0 ? memberRoles : ['INSTRUCTOR'],
      });
      setMemberEmail('');
      const res = await tenantsApi.listMembers(membersTarget.id);
      setMembers(res.items || []);
      toast({ tone: 'success', title: 'Đã cấp quyền truy cập trung tâm cho nhân sự' });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể phân công nhân sự', detail: errMsg(err) });
    } finally {
      setAssigningMember(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!membersTarget) return;
    try {
      await tenantsApi.removeMember(membersTarget.id, userId);
      setMembers((prev) => prev.filter((m) => m.user_id !== userId));
      toast({ tone: 'info', title: 'Đã thu hồi quyền kiêm nhiệm trung tâm' });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể thu hồi quyền', detail: errMsg(err) });
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Trung tâm đào tạo"
        subtitle="Vận hành độc lập từng trung tâm ngắn hạn trên cùng nền tảng — tách biệt môn học, lớp, giảng viên, ca học và chuẩn chứng chỉ."
        actions={
          <div className="t-actions">
            <Link className="t-btn t-btn--secondary" to="/admin/facilities">
              Cơ sở &amp; Phòng học
            </Link>
            {capabilities.can_create && (
              <Btn variant="primary" onClick={openCreateModal} icon={<IconPlus size={15} />}>
                Thêm trung tâm
              </Btn>
            )}
          </div>
        }
      />

      {state.loading && <Loading rows={4} />}
      {state.error && <ErrorState error={state.error} onRetry={state.reload} />}

      {!state.loading && !state.error && (
        <>
          <div className="t-stats">
            <StatCard
              label="Tổng trung tâm"
              value={centers.length}
              hint={`${totals.active} trung tâm đang hoạt động`}
              tone="default"
            />
            <StatCard
              label="Trung tâm đang chọn"
              value={activeCenter?.short_name || activeCenter?.code || 'LMSPLUS'}
              hint={activeCenter?.name || 'Trung tâm mặc định'}
            />
            <StatCard
              label="Quy mô đào tạo"
              value={`${totals.courses} môn`}
              hint={`${totals.classes} lớp đang mở / sắp mở`}
            />
            <StatCard
              label="Học viên toàn hệ thống"
              value={totals.students}
              hint="Tính trên tất cả trung tâm đang quản lý"
              tone="success"
            />
          </div>

          {activeCenter && (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <CodeChip>{activeCenter.code}</CodeChip>
                    <strong style={{ fontSize: 16 }}>{activeCenter.name}</strong>
                    <Tone tone="info">{CENTER_TYPE_LABELS[activeCenter.center_type] || 'Đào tạo ngắn hạn'}</Tone>
                    <Tone tone={activeCenter.is_active ? 'success' : 'neutral'}>
                      {activeCenter.is_active ? 'Đang vận hành' : 'Tạm ngưng'}
                    </Tone>
                  </div>
                  <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                    Quy định mặc định: Cảnh báo chuyên cần dưới{' '}
                    <strong className="tabular-nums">{activeCenter.settings?.attendance_warning_pct ?? 80}%</strong>
                    {' · '}Thời lượng{' '}
                    <strong className="tabular-nums">{activeCenter.settings?.default_minutes_per_period ?? 45} phút/tiết</strong>
                    {' · '}Hình thức{' '}
                    <strong>{DELIVERY_MODE_LABELS[activeCenter.settings?.default_delivery_mode || 'HYBRID']}</strong>
                    {' · '}Hạn mức HV{' '}
                    <strong className="tabular-nums">{activeCenter.max_active_students}</strong>
                  </p>
                </div>
                {capabilities.can_manage_current && (
                  <button
                    type="button"
                    className="t-icon-action"
                    onClick={() => openEditModal(activeCenter)}
                    aria-label="Cấu hình quy định trung tâm hiện tại"
                    title="Cấu hình & quy định trung tâm"
                  >
                    <IconEdit size={16} />
                  </button>
                )}
              </div>
            </Card>
          )}

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <SearchInput
                value={searchText}
                onChange={setSearchText}
                placeholder="Tìm theo mã, tên trung tâm, email..."
              />
              <UiSelect
                ariaLabel="Lọc trạng thái trung tâm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                style={{ width: 190 }}
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="active">Đang hoạt động</option>
                <option value="inactive">Đã tạm ngưng</option>
              </UiSelect>
            </div>

            {filteredCenters.length === 0 ? (
              <EmptyState
                title="Chưa có trung tâm phù hợp"
                text="Thử xóa bộ lọc tìm kiếm hoặc khởi tạo trung tâm đào tạo mới."
              />
            ) : (
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 960 }}
              >
                <colgroup>
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '20%' }} />
                  <col style={{ width: '14%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Tên trung tâm</th>
                    <th>Loại hình</th>
                    <th className="num">Quy mô</th>
                    <th>Vận hành ngắn hạn</th>
                    <th className="t-actions-col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCenters.map((c) => {
                    const isCurrent = c.id === currentTenantId;
                    return (
                      <tr key={c.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <CodeChip>{c.code}</CodeChip>
                            {isCurrent && <Tone tone="info">Đang chọn</Tone>}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {[c.short_name, c.contact_email, c.contact_phone].filter(Boolean).join(' · ') || 'Chưa cập nhật liên hệ'}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: 13 }}>{CENTER_TYPE_LABELS[c.center_type] || 'Đào tạo ngắn hạn'}</div>
                          <div style={{ marginTop: 4 }}>
                            <Tone tone={c.is_active ? 'success' : 'neutral'}>
                              {c.is_active ? 'Hoạt động' : 'Tạm ngưng'}
                            </Tone>
                          </div>
                        </td>
                        <td className="num">
                          <span className="tabular-nums">
                            {Number(c.courses_count || 0)} môn · {Number(c.active_classes_count || 0)} lớp · {Number(c.active_students_count || 0)} HV
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            Chuyên cần ≥ {c.settings?.attendance_warning_pct ?? 80}% · {c.settings?.default_minutes_per_period ?? 45}p/tiết · Hạn mức {c.max_active_students}
                          </span>
                        </td>
                        <td className="t-actions-col">
                          <div className="t-course-row-actions">
                            {capabilities.can_switch && !isCurrent && c.is_active && (
                              <Btn
                                small
                                variant="primary"
                                title="Chuyển sang điều hành trung tâm này"
                                onClick={() => setActiveTenantId(c.id, true)}
                              >
                                Chọn
                              </Btn>
                            )}
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => openEditModal(c)}
                              aria-label={`Chỉnh sửa trung tâm ${c.name}`}
                              title="Chỉnh sửa trung tâm"
                            >
                              <IconEdit size={16} />
                            </button>
                            <button
                              type="button"
                              className="t-icon-action"
                              onClick={() => openMembersModal(c)}
                              aria-label={`Nhân sự trung tâm ${c.name}`}
                              title="Phân quyền nhân sự trung tâm"
                            >
                              <IconShield size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      {formOpen && (
        <Modal
          title={editingCenter ? `Cập nhật trung tâm: ${editingCenter.name}` : 'Khởi tạo Trung tâm Đào tạo mới'}
          onClose={() => !saving && setFormOpen(false)}
          width={760}
        >
          <form onSubmit={handleSaveCenter} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
              <Field label="Mã trung tâm" required>
                <input
                  className="t-input"
                  value={form.code}
                  disabled={Boolean(editingCenter)}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                  placeholder="VD: TT-TINHOC"
                  required
                />
              </Field>
              <Field label="Tên viết tắt" required>
                <input
                  className="t-input"
                  value={form.short_name}
                  onChange={(e) => setForm((f) => ({ ...f, short_name: e.target.value }))}
                  placeholder="VD: TT Tin học"
                />
              </Field>
              <Field label="Loại hình đào tạo" required>
                <UiSelect
                  value={form.center_type}
                  onChange={(e) => setForm((f) => ({ ...f, center_type: e.target.value as TrainingCenterType }))}
                >
                  {CENTER_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </UiSelect>
              </Field>
            </div>

            <Field label="Tên đầy đủ trung tâm" required>
              <input
                className="t-input"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="VD: Trung tâm Đào tạo Công nghệ & Lập trình ngắn hạn"
                required
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
              <Field label="Email liên hệ">
                <input
                  className="t-input"
                  type="email"
                  value={form.contact_email}
                  onChange={(e) => setForm((f) => ({ ...f, contact_email: e.target.value }))}
                  placeholder="daotao@trungtam.edu.vn"
                />
              </Field>
              <Field label="Số điện thoại">
                <input
                  className="t-input"
                  value={form.contact_phone}
                  onChange={(e) => setForm((f) => ({ ...f, contact_phone: e.target.value }))}
                  placeholder="024 3888 9999"
                />
              </Field>
              <Field label="Địa chỉ cơ sở">
                <input
                  className="t-input"
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  placeholder="Số nhà, quận/huyện, thành phố"
                />
              </Field>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
              <strong style={{ display: 'block', fontSize: 13.5, marginBottom: 12, color: 'var(--text-primary)' }}>
                Quy định vận hành đào tạo ngắn hạn
              </strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                <Field label="Hình thức đào tạo mặc định">
                  <UiSelect
                    value={form.settings.default_delivery_mode}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        settings: { ...f.settings, default_delivery_mode: e.target.value as DeliveryMode },
                      }))
                    }
                  >
                    <option value="HYBRID">Kết hợp (Trực tiếp + Trực tuyến)</option>
                    <option value="OFFLINE">Trực tiếp tại phòng học</option>
                    <option value="ONLINE">Trực tuyến</option>
                  </UiSelect>
                </Field>
                <Field label="Hạn mức HV đang học">
                  <NumberInput
                    className="t-input tabular-nums"
                    min={1}
                    max={100000}
                    value={form.max_active_students}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        max_active_students: Number(e.target.value || 2000),
                      }))
                    }
                  />
                </Field>
                <Field label="Thời lượng / tiết (phút)">
                  <NumberInput
                    className="t-input tabular-nums"
                    min={15}
                    max={180}
                    value={form.settings.default_minutes_per_period}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        settings: { ...f.settings, default_minutes_per_period: Number(e.target.value || 45) },
                      }))
                    }
                  />
                </Field>
                <Field label="Chuyên cần tối thiểu (%)">
                  <NumberInput
                    className="t-input tabular-nums"
                    min={10}
                    max={100}
                    value={form.settings.attendance_warning_pct}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        settings: { ...f.settings, attendance_warning_pct: Number(e.target.value || 80) },
                      }))
                    }
                  />
                </Field>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: '10px 20px',
                  marginTop: 14,
                  fontSize: 13,
                  color: 'var(--text-secondary)',
                }}
              >
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={form.settings.rolling_intake_enabled}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, settings: { ...f.settings, rolling_intake_enabled: e.target.checked } }))
                    }
                  />
                  Khai giảng cuốn chiếu liên tục
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={form.settings.late_counts_as_present}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, settings: { ...f.settings, late_counts_as_present: e.target.checked } }))
                    }
                  />
                  Tính đi muộn vào tỉ lệ có mặt
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={form.settings.auto_outcome_certificate}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        settings: { ...f.settings, auto_outcome_certificate: e.target.checked },
                      }))
                    }
                  />
                  Tự động cấp chứng nhận khi đạt chuẩn đầu ra
                </label>
                {editingCenter && editingCenter.id !== 'ten_default' && capabilities.can_create && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={form.is_active}
                      onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                    />
                    Trung tâm đang hoạt động
                  </label>
                )}
              </div>
            </div>

            {!editingCenter && (
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={form.create_admin}
                    onChange={(e) => setForm((f) => ({ ...f, create_admin: e.target.checked }))}
                  />
                  Tạo luôn tài khoản Quản trị viên cấp trung tâm này
                </label>

                {form.create_admin && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginTop: 12 }}>
                    <Field label="Họ và tên Quản trị viên" required>
                      <input
                        className="t-input"
                        value={form.admin_full_name}
                        onChange={(e) => setForm((f) => ({ ...f, admin_full_name: e.target.value }))}
                        placeholder="Nguyễn Văn An"
                      />
                    </Field>
                    <Field label="Email đăng nhập" required>
                      <input
                        className="t-input"
                        type="email"
                        value={form.admin_email}
                        onChange={(e) => setForm((f) => ({ ...f, admin_email: e.target.value }))}
                        placeholder="admin.cs@lmsplus.edu.vn"
                      />
                    </Field>
                    <Field label="Mã nhân sự">
                      <input
                        className="t-input"
                        value={form.admin_code}
                        onChange={(e) => setForm((f) => ({ ...f, admin_code: e.target.value.toUpperCase() }))}
                        placeholder="Tự sinh nếu để trống"
                      />
                    </Field>
                    <Field label="Mật khẩu khởi tạo" required>
                      <input
                        className="t-input"
                        type="password"
                        value={form.admin_password}
                        onChange={(e) => setForm((f) => ({ ...f, admin_password: e.target.value }))}
                        placeholder="Ít nhất 6 ký tự"
                      />
                    </Field>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
              <Btn type="button" variant="secondary" disabled={saving} onClick={() => setFormOpen(false)}>
                Hủy
              </Btn>
              <Btn type="submit" variant="primary" disabled={saving}>
                {saving ? 'Đang lưu...' : editingCenter ? 'Lưu thay đổi' : 'Khởi tạo trung tâm'}
              </Btn>
            </div>
          </form>
        </Modal>
      )}

      {membersTarget && (() => {
        const isStudentOnly = (m: TenantMemberItem) => {
          const rs = (m.roles || []).map((r) => String(r).toUpperCase());
          return rs.length > 0 && rs.every((r) => r === 'STUDENT');
        };
        const staffCount = members.filter((m) => !isStudentOnly(m)).length;
        const studentCount = members.filter((m) => isStudentOnly(m)).length;
        const secondaryCount = members.filter((m) => !m.is_primary).length;
        const normQ = normalizeViText(memberQuery);
        const filteredMembers = members.filter((m) => {
          if (memberFilter === 'staff' && isStudentOnly(m)) return false;
          if (memberFilter === 'student' && !isStudentOnly(m)) return false;
          if (memberFilter === 'secondary' && m.is_primary) return false;
          if (!normQ) return true;
          const hay = normalizeViText(`${m.code} ${m.full_name} ${m.email}`);
          return hay.includes(normQ);
        });

        return (
          <Modal
            title={`Nhân sự hoạt động tại ${membersTarget.name}`}
            onClose={() => setMembersTarget(null)}
            width={920}
          >
            <div className="tc-members-modal">
              {capabilities.can_create && (
                <form onSubmit={handleAssignMember} className="tc-assign-card">
                  <div className="tc-assign-card__title">
                    Phân công nhân sự / giảng viên kiêm nhiệm tại trung tâm này
                  </div>
                  <div className="tc-assign-card__row">
                    <input
                      type="email"
                      className="tc-assign-input"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      placeholder="Nhập email tài khoản nhân sự sẵn có..."
                      required
                    />
                    <Btn type="submit" variant="primary" disabled={assigningMember}>
                      <IconPlus size={14} /> {assigningMember ? 'Đang gắn...' : 'Cấp quyền trung tâm'}
                    </Btn>
                  </div>
                  <div className="tc-assign-card__roles">
                    {ASSIGNABLE_ROLE_OPTIONS.map((r) => {
                      const checked = memberRoles.includes(r.value);
                      return (
                        <label
                          key={r.value}
                          className={`tc-role-check ${checked ? 'is-checked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setMemberRoles((prev) =>
                                e.target.checked ? [...prev, r.value] : prev.filter((x) => x !== r.value)
                              )
                            }
                          />
                          <span>{r.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </form>
              )}

              {membersLoading ? (
                <Loading rows={3} />
              ) : members.length === 0 ? (
                <EmptyState title="Chưa có nhân sự nào" text="Thêm nhân sự để giảng dạy hoặc điều phối tại trung tâm này." />
              ) : (
                <>
                  <div className="tc-members-toolbar">
                    <SegmentedControl
                      size="sm"
                      ariaLabel="Lọc danh sách thành viên"
                      value={memberFilter}
                      onChange={setMemberFilter}
                      options={[
                        { value: 'all', label: 'Tất cả', count: members.length },
                        { value: 'staff', label: 'Nhân sự', count: staffCount },
                        { value: 'student', label: 'Học viên', count: studentCount },
                        { value: 'secondary', label: 'Kiêm nhiệm', count: secondaryCount },
                      ]}
                    />
                    <SearchInput
                      value={memberQuery}
                      onChange={setMemberQuery}
                      placeholder="Tìm theo mã, họ tên hoặc email…"
                      label="Tìm thành viên trong trung tâm"
                    />
                  </div>

                  {filteredMembers.length === 0 ? (
                    <EmptyState
                      title="Không có thành viên phù hợp bộ lọc"
                      text="Thử xóa từ khóa hoặc chuyển sang tab Tất cả."
                    />
                  ) : (
                    <div className="t-table-wrap tc-members-table-wrap">
                      <table
                        className="t-table t-course-table t-sub-compact tc-members-table"
                        style={{ tableLayout: 'fixed', width: '100%', minWidth: 740 }}
                      >
                        <colgroup>
                          <col style={{ width: '14%' }} />
                          <col style={{ width: '34%' }} />
                          <col style={{ width: '24%' }} />
                          <col style={{ width: '16%' }} />
                          <col style={{ width: '12%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th className="tc-col-code">Mã</th>
                            <th>Họ tên &amp; Email</th>
                            <th className="tc-col-role">Vai trò</th>
                            <th className="tc-col-type">Loại</th>
                            <th className="tc-col-actions">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredMembers.map((m) => {
                            const canRevoke = !m.is_primary && m.home_tenant_id !== membersTarget.id;
                            return (
                              <tr key={m.id}>
                                <td className="tc-col-code">
                                  <CodeChip>{m.code}</CodeChip>
                                </td>
                                <td>
                                  <div className="tc-member-name">{m.full_name}</div>
                                  <div className="tc-member-email">{m.email}</div>
                                </td>
                                <td className="tc-col-role">
                                  <div className="tc-member-roles">
                                    {(m.roles || []).map((r) => (
                                      <Tone key={r} tone={r === 'STUDENT' ? 'neutral' : 'info'}>
                                        {ASSIGNABLE_ROLE_LABELS[r] || 'Nhân sự'}
                                      </Tone>
                                    ))}
                                  </div>
                                </td>
                                <td className="tc-col-type">
                                  <Tone tone={m.is_primary ? 'success' : 'info'}>
                                    {m.is_primary ? 'Trung tâm chính' : 'Kiêm nhiệm'}
                                  </Tone>
                                </td>
                                <td className="tc-col-actions">
                                  {canRevoke ? (
                                    <Btn
                                      small
                                      variant="danger"
                                      onClick={() => handleRemoveMember(m.user_id)}
                                    >
                                      <IconTrash size={13} /> Thu hồi
                                    </Btn>
                                  ) : (
                                    <span className="tc-member-default">Mặc định</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="tc-members-foot">
                    <span className="tabular-nums">
                      Hiển thị {filteredMembers.length} / {members.length} thành viên
                    </span>
                    <Btn type="button" variant="secondary" small onClick={() => setMembersTarget(null)}>
                      Đóng
                    </Btn>
                  </div>
                </>
              )}
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};
