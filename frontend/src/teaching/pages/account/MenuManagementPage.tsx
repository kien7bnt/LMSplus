import React, { useEffect, useMemo, useState } from 'react';
import { MenuConfigItem, menusApi } from '../../api';
import {
  Btn,
  Card,
  CodeChip,
  ConfirmDialog,
  ErrorState,
  Loading,
  PageHeader,
  SegmentedControl,
  StatCard,
  errMsg,
  fmtDateTime,
  useAsync,
  useToast,
} from '../../ui';
import { IconCheck, IconShield } from '../../components/Icons';

type GroupFilter = 'ALL' | 'workspace' | 'training' | 'operations' | 'learn';

const GROUP_OPTIONS: Array<{ value: GroupFilter; label: string }> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'workspace', label: 'Làm việc' },
  { value: 'training', label: 'Đào tạo' },
  { value: 'operations', label: 'Vận hành & Tổ chức' },
  { value: 'learn', label: 'Cổng Học viên' },
];

export const MenuManagementPage: React.FC = () => {
  const toast = useToast();
  const req = useAsync(() => menusApi.adminGet(), []);
  const [items, setItems] = useState<MenuConfigItem[]>([]);
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('ALL');
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (req.data?.items) {
      setItems(req.data.items);
      setDirty(false);
    }
  }, [req.data]);

  const filtered = useMemo(() => {
    if (groupFilter === 'ALL') return items;
    if (groupFilter === 'learn') {
      return items.filter((it) => it.group_id.startsWith('learn-'));
    }
    return items.filter((it) => it.group_id === groupFilter);
  }, [items, groupFilter]);

  const stats = useMemo(() => {
    const total = items.length;
    const visible = items.filter((i) => i.visible).length;
    const hidden = total - visible;
    const renamed = items.filter((i) => i.default_label && i.label !== i.default_label).length;
    return { total, visible, hidden, renamed };
  }, [items]);

  const updateItem = (id: string, patch: Partial<MenuConfigItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    setDirty(true);
  };

  const moveItem = (id: string, direction: -1 | 1) => {
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.id === id);
      if (idx < 0) return prev;
      const item = prev[idx];
      // Find nearest sibling in the same group
      let targetIdx = idx + direction;
      while (targetIdx >= 0 && targetIdx < prev.length && prev[targetIdx].group_id !== item.group_id) {
        targetIdx += direction;
      }
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[targetIdx];
      copy[targetIdx] = copy[idx];
      copy[idx] = temp;
      return copy.map((it, i) => ({ ...it, order: (i + 1) * 10 }));
    });
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await menusApi.adminSave(
        items.map((it, i) => ({
          id: it.id,
          label: it.label.trim() || it.default_label || it.label,
          order: (i + 1) * 10,
          visible: it.locked ? true : it.visible,
        }))
      );
      setItems(res.items);
      setDirty(false);
      window.dispatchEvent(new Event('lmsplus:menu-config-changed'));
      toast({
        tone: 'success',
        title: 'Đã lưu cấu hình menu hệ thống',
        detail: 'Menu dọc, menu ngang và tìm kiếm nhanh đã được cập nhật ngay.',
      });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể lưu cấu hình menu', detail: errMsg(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const res = await menusApi.adminReset();
      setItems(res.items);
      setDirty(false);
      setConfirmReset(false);
      window.dispatchEvent(new Event('lmsplus:menu-config-changed'));
      toast({ tone: 'info', title: 'Đã khôi phục menu về mặc định hệ thống' });
    } catch (err) {
      toast({ tone: 'error', title: 'Không thể khôi phục mặc định', detail: errMsg(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="t-page">
      <PageHeader
        title="Quản lý Menu hệ thống"
        subtitle="Chỉ dành cho Quản trị tối cao (SUPER_ADMIN) — ẩn/hiện, đổi tên hiển thị và sắp xếp menu đồng bộ với ma trận phân quyền RBAC."
        actions={
          <div className="t-actions">
            <Btn variant="secondary" disabled={saving} onClick={() => setConfirmReset(true)}>
              Khôi phục mặc định
            </Btn>
            <Btn
              variant="primary"
              loading={saving}
              disabled={!dirty && !saving}
              icon={<IconCheck size={15} />}
              onClick={handleSave}
            >
              Lưu cấu hình
            </Btn>
          </div>
        }
      />

      {req.loading && items.length === 0 && <Loading rows={6} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="t-stats">
            <StatCard label="Tổng mục menu" value={stats.total} hint="Cả cổng Giảng dạy & Học viên" />
            <StatCard label="Đang hiển thị" value={stats.visible} tone="success" hint="Phụ thuộc quyền RBAC của từng tài khoản" />
            <StatCard label="Đang ẩn toàn cục" value={stats.hidden} hint="Ẩn với mọi vai trò (kể cả Admin thường)" />
            <StatCard
              label="Đã đổi tên"
              value={stats.renamed}
              hint={req.data?.updated_at ? `Cập nhật: ${fmtDateTime(req.data.updated_at)}` : 'Đang dùng cấu hình mặc định'}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <SegmentedControl
              size="md"
              ariaLabel="Lọc theo nhóm menu"
              value={groupFilter}
              onChange={setGroupFilter}
              options={GROUP_OPTIONS}
            />
            {dirty && (
              <span className="t-sub" style={{ fontWeight: 600, color: 'var(--brand-ink)' }}>
                Có thay đổi chưa lưu
              </span>
            )}
          </div>

          <Card padded={false}>
            <div className="t-table-wrap">
              <table
                className="t-table t-course-table t-sub-compact"
                style={{ tableLayout: 'fixed', width: '100%', minWidth: 920 }}
              >
                <colgroup>
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '24%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '19%' }} />
                  <col style={{ width: '11%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="center">Thứ tự</th>
                    <th>Tên hiển thị</th>
                    <th>Nhóm</th>
                    <th>Đường dẫn</th>
                    <th>Quyền RBAC yêu cầu</th>
                    <th className="center">Hiển thị</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr key={item.id}>
                      <td className="center">
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          <button
                            type="button"
                            className="t-btn t-btn--small t-btn--secondary"
                            aria-label={`Đưa ${item.label} lên`}
                            onClick={() => moveItem(item.id, -1)}
                            style={{ padding: '0 8px', minHeight: 28 }}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="t-btn t-btn--small t-btn--secondary"
                            aria-label={`Đưa ${item.label} xuống`}
                            onClick={() => moveItem(item.id, 1)}
                            style={{ padding: '0 8px', minHeight: 28 }}
                          >
                            ↓
                          </button>
                        </div>
                      </td>
                      <td>
                        <input
                          className="t-input"
                          type="text"
                          value={item.label}
                          maxLength={64}
                          aria-label={`Tên menu ${item.id}`}
                          onChange={(e) => updateItem(item.id, { label: e.target.value })}
                          style={{ minHeight: 34, padding: '0 10px' }}
                        />
                        {item.default_label && item.label !== item.default_label && (
                          <div className="t-small t-muted" style={{ marginTop: 2 }}>
                            Mặc định: {item.default_label}
                          </div>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                        {item.group_label || item.group_id}
                      </td>
                      <td>
                        <CodeChip>{item.path || '—'}</CodeChip>
                      </td>
                      <td>
                        {item.required_permissions.length === 0 ? (
                          <span className="t-muted t-small">Mọi vai trò nội bộ</span>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {item.required_permissions.map((pk) => (
                              <span key={pk} className="t-small" style={{ color: 'var(--brand-ink)', fontWeight: 600 }}>
                                {pk}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="center">
                        {item.locked ? (
                          <span
                            title="Mục này được khóa để tránh mất quyền truy cập quản lý menu"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 600, color: 'var(--status-success)' }}
                          >
                            <IconShield size={14} /> Khóa bật
                          </span>
                        ) : (
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={item.visible}
                              aria-label={`Hiển thị menu ${item.label}`}
                              onChange={(e) => updateItem(item.id, { visible: e.target.checked })}
                            />
                            <span className="t-small" style={{ fontWeight: 600, color: item.visible ? 'var(--status-success)' : 'var(--text-muted)' }}>
                              {item.visible ? 'Hiện' : 'Ẩn'}
                            </span>
                          </label>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <p className="t-small t-muted" style={{ margin: 0 }}>
            Lưu ý: Một mục menu chỉ xuất hiện khi <strong>(1)</strong> được bật hiển thị tại đây <strong>và (2)</strong> tài khoản có ít nhất một quyền RBAC tương ứng (cấu hình trong <em>Vai trò &amp; Phân quyền</em>). Mục <em>Quản lý Menu</em> luôn chỉ hiển thị cho <strong>SUPER_ADMIN</strong>.
          </p>
        </div>
      )}

      {confirmReset && (
        <ConfirmDialog
          title="Khôi phục cấu hình menu mặc định?"
          message="Toàn bộ tùy biến ẩn/hiện, tên gọi và thứ tự menu sẽ quay về mặc định ban đầu."
          confirmLabel="Khôi phục mặc định"
          onCancel={() => setConfirmReset(false)}
          onConfirm={handleReset}
        />
      )}
    </div>
  );
};
