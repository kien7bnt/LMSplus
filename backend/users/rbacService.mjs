/**
 * LMSPLUS Roles & Permissions Management (`backend/users/rbacService.mjs`)
 * Quản lý vai trò mặc định, vai trò tùy biến và ma trận phân quyền người dùng trên CSDL (`rbac_roles`, `rbac_role_permissions`).
 * Không tạo cơ chế xác thực hay phân quyền song song; dùng chung `scope.mjs` và bảng `users`.
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, text, tx } from '../teaching/http.mjs';
import { DEFAULT_TENANT_ID, isAdmin, isHeadOfDepartment, isStaff, isSuperAdmin, userTenantId } from '../teaching/scope.mjs';

export const PERMISSION_GROUPS = [
  {
    key: 'organization',
    label: 'Tổ chức, Người dùng & Hệ thống',
    description: 'Quản lý cơ cấu đơn vị chuyên môn, tài khoản, phân quyền và cấu hình tích hợp hệ thống.',
    permissions: [
      {
        key: 'org.departments.view',
        label: 'Xem cơ cấu Khoa & Bộ môn',
        description: 'Xem sơ đồ đơn vị, danh sách nhân sự, phân công kiêm nhiệm và Trưởng bộ môn phụ trách.',
      },
      {
        key: 'org.departments.manage',
        label: 'Quản lý Khoa, Bộ môn & nhân sự',
        description: 'Tạo mới, chỉnh sửa khoa/bộ môn, bổ nhiệm nhân sự kiêm nhiệm và chuyển giao chủ quản môn học.',
      },
      {
        key: 'org.centers.manage',
        label: 'Quản lý Trung tâm đào tạo (Multi-Tenant)',
        description: 'Khởi tạo, chỉnh sửa cấu hình và quản lý nhân sự của từng trung tâm đào tạo độc lập.',
      },
      {
        key: 'facilities.manage',
        label: 'Quản lý Cơ sở, Phòng học & Ca học',
        description: 'Khai báo danh mục cơ sở đào tạo, phòng học, sức chứa và khung ca học chuẩn.',
      },
      {
        key: 'org.menus.manage',
        label: 'Quản lý Menu hệ thống',
        description: 'Tùy biến ẩn/hiện, thứ tự và tên hiển thị menu toàn hệ thống (dành cho Quản trị tối cao).',
      },
      {
        key: 'users.accounts.manage',
        label: 'Quản lý tài khoản người dùng',
        description: 'Tạo tài khoản, gán vai trò, thu hồi phiên và khóa/mở khóa đăng nhập.',
      },
      {
        key: 'users.roles.manage',
        label: 'Cấu hình vai trò & phân quyền',
        description: 'Điều chỉnh ma trận quyền hạn, tạo và quản lý các vai trò tùy biến.',
      },
      {
        key: 'system.integrations.manage',
        label: 'Cấu hình tích hợp phòng họp & hệ thống',
        description: 'Thiết lập kết nối Zoom, Google Meet, Microsoft Teams và khóa bảo mật nền tảng.',
      },
    ],
  },
  {
    key: 'courses',
    label: 'Môn học, Khung chương trình & Khóa học',
    description: 'Biên soạn môn học, đóng gói khung chương trình đào tạo và mở khóa học tập trung.',
    permissions: [
      {
        key: 'courses.view',
        label: 'Xem môn học, đề cương & khung chương trình',
        description: 'Truy cập danh sách môn học, cây đề cương bài giảng, khung chương trình và khóa học được cấp phạm vi.',
      },
      {
        key: 'courses.author',
        label: 'Biên soạn môn học & bài giảng tương tác',
        description: 'Tạo, cập nhật môn học, bài giảng Studio, kho video/PDF, đồng giảng viên và chia buổi học.',
      },
      {
        key: 'courses.publish',
        label: 'Ban hành môn học & sao chép phiên bản',
        description: 'Duyệt ban hành môn học, quản lý phiên bản giáo trình và đưa môn học vào lưu trữ.',
      },
      {
        key: 'curricula.manage',
        label: 'Quản lý Khung chương trình đào tạo',
        description: 'Thiết kế cấu trúc giai đoạn, học phần bắt buộc/tự chọn, học phí/phí dịch vụ và ban hành khung chương trình.',
      },
      {
        key: 'cohorts.manage',
        label: 'Quản lý Khóa học & ghi danh tập trung',
        description: 'Mở khóa học từ khung chương trình (tự sinh lớp môn học), nhập/chuyển/rút học viên toàn khóa.',
      },
    ],
  },
  {
    key: 'banks',
    label: 'Ngân hàng Học liệu & Khảo thí',
    description: 'Biên soạn câu hỏi 8 dạng, kho học liệu, ma trận đề 2D và kiểm duyệt đa cấp.',
    permissions: [
      {
        key: 'banks.questions.manage',
        label: 'Biên soạn & định cỡ ngân hàng câu hỏi',
        description: 'Tạo mới 8 dạng câu hỏi, nhập từ Excel/DOCX, quét trùng lặp và theo dõi thống kê định cỡ câu hỏi.',
      },
      {
        key: 'banks.materials.manage',
        label: 'Quản lý kho bài tập & tài liệu',
        description: 'Biên soạn bài tập mẫu, tài liệu giảng dạy, chia sẻ học liệu dùng chung hoặc độc lập và gắn bài học.',
      },
      {
        key: 'banks.exams.manage',
        label: 'Thiết kế ma trận đề & bộ đề gốc',
        description: 'Khởi tạo ma trận đề 2 chiều, khung bài kiểm tra mẫu và sinh bộ đề hoán vị.',
      },
      {
        key: 'banks.workflow.approve',
        label: 'Kiểm duyệt học liệu & đề thi',
        description: 'Phê duyệt đa cấp, công bố chính thức hoặc trả lại chỉnh sửa học liệu, câu hỏi và bộ đề.',
      },
      {
        key: 'banks.workflow.config',
        label: 'Cấu hình quy trình duyệt học liệu',
        description: 'Thiết lập số cấp duyệt, bắt buộc công bố chính thức và quy tắc tự phê duyệt theo từng kho.',
      },
    ],
  },
  {
    key: 'operations',
    label: 'Lớp môn học, Thời khóa biểu & Giờ giảng',
    description: 'Vận hành lớp môn học, xếp thời khóa biểu, điểm danh, chấm điểm và chốt giờ giảng.',
    permissions: [
      {
        key: 'classes.manage',
        label: 'Vận hành lớp môn học & bài kiểm tra lớp',
        description: 'Quản lý thông tin lớp môn học, đồng bộ học viên, bài kiểm tra/bài tập và bài giảng tùy biến của lớp.',
      },
      {
        key: 'timetable.coordinate',
        label: 'Điều phối thời khóa biểu & cơ sở vật chất',
        description: 'Quản lý cơ sở, phòng học, ca học, ngày nghỉ lễ, xếp lịch kéo thả/tự động và công bố thời khóa biểu.',
      },
      {
        key: 'classes.attendance.mark',
        label: 'Điểm danh & phòng học trực tuyến',
        description: 'Ghi nhận chuyên cần theo buổi học, tạo mã điểm danh QR động và điều hành phòng Zoom, Meet, Teams.',
      },
      {
        key: 'classes.grading.manage',
        label: 'Chấm điểm, phúc khảo & sổ điểm',
        description: 'Chấm bài tự luận, xử lý đơn phúc khảo, cấu hình đầu điểm và tổng hợp kết quả lớp.',
      },
      {
        key: 'classes.leave_forum.moderate',
        label: 'Duyệt đơn xin nghỉ & kiểm duyệt diễn đàn',
        description: 'Phê duyệt hoặc từ chối đơn xin nghỉ học có phép và xử lý báo cáo thảo luận lớp.',
      },
      {
        key: 'teaching.hours.confirm',
        label: 'Xác nhận nhật ký & đối soát giờ giảng',
        description: 'Xác nhận hoàn thành buổi dạy trong hạn 24 giờ, khai báo lịch bận và đối soát bảng giờ giảng cá nhân.',
      },
      {
        key: 'teaching.hours.approve',
        label: 'Định mức & duyệt bảng giờ giảng đơn vị',
        description: 'Thiết lập định mức giờ chuẩn theo kỳ và phê duyệt bảng tổng hợp giờ giảng của giảng viên.',
      },
      {
        key: 'teaching.hours.lock_finance',
        label: 'Khóa sổ bảng công & xuất dữ liệu Tài chính',
        description: 'Khóa sổ bảng giờ giảng đã duyệt theo lô và xuất dữ liệu chi trả chuyển sang Tài chính.',
      },
    ],
  },
  {
    key: 'outcomes',
    label: 'Chuẩn đầu ra & Đánh giá năng lực',
    description: 'Quản lý danh mục chuẩn đầu ra, liên kết học liệu, đánh giá và chốt kết quả.',
    permissions: [
      {
        key: 'outcomes.view',
        label: 'Xem chuẩn đầu ra & kết quả',
        description: 'Xem cấu hình chuẩn đầu ra và kết quả đạt chuẩn đầu ra trong phạm vi được cấp.',
      },
      {
        key: 'outcomes.manage',
        label: 'Khai báo & liên kết chuẩn đầu ra',
        description: 'Thêm, sửa, sao chép, ngừng sử dụng chuẩn đầu ra môn học, chương trình và gắn học liệu đánh giá.',
      },
      {
        key: 'outcomes.evaluate',
        label: 'Đánh giá chuẩn đầu ra lớp môn học',
        description: 'Đánh giá trực tiếp, đánh giá hàng loạt và tính toán lại kết quả chuẩn đầu ra cho học viên.',
      },
      {
        key: 'outcomes.finalize',
        label: 'Chốt & mở lại kết quả chuẩn đầu ra',
        description: 'Chốt chính thức, mở lại hoặc điều chỉnh kết quả chuẩn đầu ra đã chốt và xem xét hoàn thành khóa học.',
      },
      {
        key: 'intelligence.view',
        label: 'Xem Phân tích học tập (Learning Intelligence)',
        description: 'Xem đánh giá điểm mạnh/yếu theo Part, tiến độ, chuyên cần và lộ trình luyện tập cá nhân hóa.',
      },
      {
        key: 'intelligence.settings.manage',
        label: 'Cấu hình khóa học Learning Intelligence',
        description: 'Bật/tắt toàn trung tâm, chọn mục tiêu mặc định và gắn/gỡ Learning Intelligence cho từng khóa học.',
      },
    ],
  },
  {
    key: 'personal',
    label: 'Giảng dạy Độc lập (Cá nhân)',
    description: 'Quyền sử dụng không gian giảng dạy cá nhân dành cho giảng viên độc lập, gia sư 1-1 và dạy nhóm tự do.',
    permissions: [
      {
        key: 'personal.workspace.access',
        label: 'Sử dụng không gian giảng dạy cá nhân',
        description: 'Tự tạo môn học, lớp học, bài giảng, buổi học linh hoạt (QR/mã), quản lý học viên/nhóm riêng và xem Learning Intelligence cá nhân.',
      },
    ],
  },
  {
    key: 'learning',
    label: 'Không gian Học tập',
    description: 'Trải nghiệm học tập của học viên đối với các lớp được tham gia.',
    permissions: [
      {
        key: 'learn.portal.access',
        label: 'Học tập, làm bài & theo dõi tiến độ',
        description: 'Vào lớp học, xem bài giảng tương tác, điểm danh QR, nộp bài tập, làm bài kiểm tra, gửi đơn xin nghỉ và xem kết quả học tập.',
      },
    ],
  },
];

const ALL_PERMISSION_META = new Map(
  PERMISSION_GROUPS.flatMap((group) => group.permissions.map((perm) => [perm.key, perm]))
);

const ALL_PERMISSION_KEYS = [...ALL_PERMISSION_META.keys()];

export const ROLE_CATALOG = [
  {
    key: 'SUPER_ADMIN',
    name: 'Quản trị tối cao',
    summary: 'Toàn quyền quản trị hệ thống, cơ cấu tổ chức, phân quyền vai trò, tích hợp nền tảng và giám sát đào tạo.',
    data_scope_label: 'Toàn hệ thống',
    tone: 'danger',
    is_system: true,
    is_custom: false,
    is_system_locked: true,
    locked_permissions: ['org.departments.manage', 'users.accounts.manage', 'users.roles.manage', 'org.menus.manage'],
    default_permissions: [...ALL_PERMISSION_KEYS],
  },
  {
    key: 'ADMIN',
    name: 'Quản trị hệ thống',
    summary: 'Quản trị tài khoản người dùng, phân quyền vai trò, cơ cấu khoa/bộ môn, tích hợp hệ thống và vận hành toàn trung tâm.',
    data_scope_label: 'Toàn hệ thống',
    tone: 'info',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: ['users.roles.manage'],
    default_permissions: ALL_PERMISSION_KEYS.filter((k) => k !== 'org.menus.manage'),
  },
  {
    key: 'HEAD_OF_UNIT',
    name: 'Trưởng đơn vị',
    summary: 'Phụ trách điều hành toàn diện đơn vị/trung tâm được giao: cơ cấu đơn vị, nhân sự, khung chương trình, khóa học, cơ sở vật chất, kiểm duyệt học liệu và duyệt giờ giảng.',
    data_scope_label: 'Phạm vi đơn vị / trung tâm phụ trách',
    tone: 'info',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: [],
    default_permissions: [
      'org.departments.view',
      'org.departments.manage',
      'facilities.manage',
      'users.accounts.manage',
      'courses.view',
      'courses.author',
      'courses.publish',
      'curricula.manage',
      'cohorts.manage',
      'banks.questions.manage',
      'banks.materials.manage',
      'banks.exams.manage',
      'banks.workflow.approve',
      'classes.manage',
      'timetable.coordinate',
      'classes.attendance.mark',
      'classes.grading.manage',
      'classes.leave_forum.moderate',
      'teaching.hours.confirm',
      'teaching.hours.approve',
      'outcomes.view',
      'outcomes.manage',
      'outcomes.evaluate',
      'outcomes.finalize',
      'intelligence.view',
    ],
  },
  {
    key: 'ACADEMIC_STAFF',
    name: 'Giáo vụ / Đào tạo',
    summary: 'Điều phối khung chương trình, khóa học, thời khóa biểu, cơ sở vật chất, kiểm duyệt học liệu và khóa công Tài chính.',
    data_scope_label: 'Phạm vi đào tạo & các đơn vị được giao',
    tone: 'info',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: [],
    default_permissions: [
      'org.departments.view',
      'org.departments.manage',
      'facilities.manage',
      'users.accounts.manage',
      'courses.view',
      'courses.author',
      'courses.publish',
      'curricula.manage',
      'cohorts.manage',
      'banks.questions.manage',
      'banks.materials.manage',
      'banks.exams.manage',
      'banks.workflow.approve',
      'banks.workflow.config',
      'classes.manage',
      'timetable.coordinate',
      'classes.attendance.mark',
      'classes.grading.manage',
      'classes.leave_forum.moderate',
      'teaching.hours.confirm',
      'teaching.hours.approve',
      'teaching.hours.lock_finance',
      'outcomes.view',
      'outcomes.manage',
      'outcomes.evaluate',
      'outcomes.finalize',
      'intelligence.view',
    ],
  },
  {
    key: 'HEAD_OF_DEPARTMENT',
    name: 'Trưởng bộ môn',
    summary: 'Phụ trách chuyên môn khoa/bộ môn, duyệt đề cương, khung chương trình, kiểm duyệt ngân hàng câu hỏi, đề thi và giờ giảng bộ môn.',
    data_scope_label: 'Phạm vi khoa / bộ môn phụ trách',
    tone: 'info',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: [],
    default_permissions: [
      'org.departments.view',
      'facilities.manage',
      'courses.view',
      'courses.author',
      'courses.publish',
      'curricula.manage',
      'banks.questions.manage',
      'banks.materials.manage',
      'banks.exams.manage',
      'banks.workflow.approve',
      'classes.manage',
      'classes.attendance.mark',
      'classes.grading.manage',
      'classes.leave_forum.moderate',
      'teaching.hours.confirm',
      'teaching.hours.approve',
      'outcomes.view',
      'outcomes.manage',
      'outcomes.evaluate',
      'outcomes.finalize',
      'intelligence.view',
    ],
  },
  {
    key: 'INSTRUCTOR',
    name: 'Giảng viên',
    summary: 'Biên soạn giáo trình, quản lý ngân hàng câu hỏi & tài liệu, đứng lớp, điểm danh, chấm điểm, đánh giá chuẩn đầu ra và xác nhận giờ giảng.',
    data_scope_label: 'Lớp học & môn học được phân công',
    tone: 'success',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: [],
    default_permissions: [
      'org.departments.view',
      'courses.view',
      'courses.author',
      'banks.questions.manage',
      'banks.materials.manage',
      'banks.exams.manage',
      'classes.attendance.mark',
      'classes.grading.manage',
      'classes.leave_forum.moderate',
      'teaching.hours.confirm',
      'outcomes.view',
      'outcomes.evaluate',
      'intelligence.view',
    ],
  },
  {
    key: 'PERSONAL_TEACHER',
    name: 'Giảng viên độc lập',
    summary: 'Giảng dạy trong không gian cá nhân riêng biệt: tự tạo môn học, lớp học, bài giảng, buổi học linh hoạt (mã/QR), quản lý học viên/nhóm và xem Learning Intelligence mà không cần thuộc trung tâm.',
    data_scope_label: 'Không gian giảng dạy cá nhân',
    tone: 'success',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: ['personal.workspace.access'],
    default_permissions: [
      'personal.workspace.access',
      'intelligence.view',
    ],
  },
  {
    key: 'TEACHING_ASSISTANT',
    name: 'Trợ giảng',
    summary: 'Hỗ trợ lớp học được phân công, theo dõi điểm danh, chấm điểm và hỗ trợ học liệu theo ủy quyền.',
    data_scope_label: 'Lớp học được phân công hỗ trợ',
    tone: 'warning',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: [],
    default_permissions: [
      'courses.view',
      'classes.attendance.mark',
      'classes.grading.manage',
      'outcomes.view',
      'intelligence.view',
    ],
  },
  {
    key: 'STUDENT',
    name: 'Học viên',
    summary: 'Tham gia lớp học, theo dõi bài giảng tương tác, hoàn thành bài tập, bài thi và theo dõi kết quả chuẩn đầu ra.',
    data_scope_label: 'Khóa học & lớp học đang tham gia',
    tone: 'neutral',
    is_system: true,
    is_custom: false,
    is_system_locked: false,
    locked_permissions: [],
    default_permissions: [
      'courses.view',
      'learn.portal.access',
      'outcomes.view',
      'intelligence.view',
    ],
  },
];

const ROLE_MAP = new Map(ROLE_CATALOG.map((r) => [r.key, r]));

const CUSTOM_BASE_TEMPLATE_KEYS = [
  'HEAD_OF_UNIT',
  'ACADEMIC_STAFF',
  'HEAD_OF_DEPARTMENT',
  'INSTRUCTOR',
  'PERSONAL_TEACHER',
  'TEACHING_ASSISTANT',
  'STUDENT',
];

const VALID_TONES = ['neutral', 'success', 'warning', 'danger', 'info'];

function buildBaseTemplates() {
  return CUSTOM_BASE_TEMPLATE_KEYS.map((key) => {
    const def = ROLE_MAP.get(key);
    return {
      key,
      name: def.name,
      data_scope_label: def.data_scope_label,
      default_permissions: def.default_permissions,
    };
  });
}

function parseRolesJson(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function canViewRbacMatrix(user) {
  return isAdmin(user) || isStaff(user) || isHeadOfDepartment(user);
}

function storedRolePermCode(roleKey, tenantId = DEFAULT_TENANT_ID) {
  return !tenantId || tenantId === DEFAULT_TENANT_ID ? roleKey : `${tenantId}::${roleKey}`;
}

export async function loadCustomRoles(db, tenantId = DEFAULT_TENANT_ID) {
  try {
    const rows = await db
      .prepare(
        `SELECT role_code, name, summary, data_scope_label, base_role_key, tone, is_system, is_active, created_at, updated_at
         FROM rbac_roles
         WHERE is_active = 1 AND is_system = 0
           AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?
         ORDER BY created_at ASC, LOWER(name) ASC`
      )
      .all(tenantId);
    return rows.map((row) => {
      const baseDef = row.base_role_key ? ROLE_MAP.get(row.base_role_key) : null;
      return {
        key: row.role_code,
        name: row.name,
        summary: row.summary || 'Vai trò tùy biến theo nghiệp vụ đơn vị.',
        data_scope_label: row.data_scope_label || 'Theo phạm vi được phân công',
        tone: VALID_TONES.includes(row.tone) ? row.tone : 'info',
        base_role_key: baseDef ? baseDef.key : null,
        base_role_name: baseDef ? baseDef.name : 'Tự cấu hình độc lập',
        is_system: false,
        is_custom: true,
        is_system_locked: false,
        locked_permissions: [],
        default_permissions: baseDef ? [...baseDef.default_permissions] : [],
        created_at: row.created_at || null,
        updated_at: row.updated_at || null,
      };
    });
  } catch {
    return [];
  }
}

async function computeRoleCounts(db, allRoleKeys, tenantId = DEFAULT_TENANT_ID) {
  const counts = new Map(allRoleKeys.map((key) => [key, { total: 0, active: 0 }]));
  const rows = await db
    .prepare(`SELECT roles_json, is_active FROM users WHERE COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`)
    .all(tenantId);
  for (const row of rows) {
    const roles = new Set(parseRolesJson(row.roles_json));
    const active = Number(row.is_active) === 1;
    for (const r of roles) {
      const bucket = counts.get(r);
      if (!bucket) continue;
      bucket.total += 1;
      if (active) bucket.active += 1;
    }
  }
  return counts;
}

async function loadRoleOverrides(db, tenantId = DEFAULT_TENANT_ID) {
  const overrides = new Map();
  const updatedAtMap = new Map();
  try {
    const prefix = `${tenantId}::`;
    const isDefault = !tenantId || tenantId === DEFAULT_TENANT_ID;
    const rows = await db
      .prepare(`SELECT role_code, permission_key, granted, updated_at FROM rbac_role_permissions`)
      .all();
    for (const row of rows) {
      let decodedRoleCode = null;
      if (isDefault) {
        if (String(row.role_code || '').includes('::')) continue;
        decodedRoleCode = row.role_code;
      } else {
        if (!String(row.role_code || '').startsWith(prefix)) continue;
        decodedRoleCode = String(row.role_code).slice(prefix.length);
      }
      let roleMap = overrides.get(decodedRoleCode);
      if (!roleMap) {
        roleMap = new Map();
        overrides.set(decodedRoleCode, roleMap);
      }
      roleMap.set(row.permission_key, Number(row.granted) === 1);
      const prevTs = updatedAtMap.get(decodedRoleCode) || '';
      if (row.updated_at && row.updated_at > prevTs) {
        updatedAtMap.set(decodedRoleCode, row.updated_at);
      }
    }
  } catch {
    // ignore if table unavailable during minimal boot
  }
  return { overrides, updatedAtMap };
}

function buildRolePayload(def, countsMap, overrides, updatedAtMap, viewer) {
  const defaultSet = new Set(def.default_permissions || []);
  const roleOverrides = overrides.get(def.key);
  const resolved = ALL_PERMISSION_KEYS.filter((permKey) => {
    if (def.locked_permissions?.includes(permKey)) return true;
    if (roleOverrides && roleOverrides.has(permKey)) {
      return roleOverrides.get(permKey);
    }
    return defaultSet.has(permKey);
  });
  const count = countsMap.get(def.key) || { total: 0, active: 0 };
  const canEditThisRole =
    isAdmin(viewer) && (def.key !== 'SUPER_ADMIN' || isSuperAdmin(viewer));
  const updatedOverride = updatedAtMap.get(def.key) || null;
  const effectiveUpdatedAt =
    updatedOverride && (!def.updated_at || updatedOverride > def.updated_at)
      ? updatedOverride
      : def.updated_at || updatedOverride;

  return {
    key: def.key,
    name: def.name,
    summary: def.summary,
    data_scope_label: def.data_scope_label,
    tone: def.tone,
    is_system: Boolean(def.is_system),
    is_custom: Boolean(def.is_custom),
    base_role_key: def.base_role_key || null,
    base_role_name: def.base_role_name || (def.is_system ? def.name : 'Tự cấu hình độc lập'),
    is_system_locked: Boolean(def.is_system_locked),
    can_edit: canEditThisRole,
    can_delete: Boolean(def.is_custom && isAdmin(viewer) && count.total === 0),
    locked_permissions: def.locked_permissions || [],
    default_permissions: def.default_permissions || [],
    permissions: resolved,
    user_count: count.total,
    active_user_count: count.active,
    updated_at: effectiveUpdatedAt,
  };
}

/**
 * Tạo ngữ cảnh vai trò thực thi (`effective_roles`), nhãn hiển thị tiếng Việt (`role_labels`)
 * và tập quyền đã tổng hợp (`permissions`) cho phiên người dùng.
 */
export async function buildUserRoleContext(db, rolesArray, tenantId = DEFAULT_TENANT_ID) {
  const rawRoles = Array.isArray(rolesArray) ? rolesArray : [];
  const customRoles = await loadCustomRoles(db, tenantId);
  const customMap = new Map(customRoles.map((r) => [r.key, r]));
  const { overrides } = await loadRoleOverrides(db, tenantId);

  const effectiveSet = new Set();
  const roleLabels = {};
  const permSet = new Set();

  for (const r of ROLE_CATALOG) roleLabels[r.key] = r.name;
  for (const c of customRoles) roleLabels[c.key] = c.name;

  for (const r of rawRoles) {
    effectiveSet.add(r);
    const customDef = customMap.get(r);
    const sysDef = ROLE_MAP.get(r);
    if (customDef) {
      if (customDef.base_role_key) effectiveSet.add(customDef.base_role_key);
      const roleOverrides = overrides.get(r);
      const defaults = new Set(customDef.default_permissions);
      for (const pk of ALL_PERMISSION_KEYS) {
        const granted = roleOverrides?.has(pk) ? roleOverrides.get(pk) : defaults.has(pk);
        if (granted) permSet.add(pk);
      }
    } else if (sysDef) {
      const roleOverrides = overrides.get(r);
      const defaults = new Set(sysDef.default_permissions);
      for (const pk of ALL_PERMISSION_KEYS) {
        if (sysDef.locked_permissions.includes(pk)) {
          permSet.add(pk);
          continue;
        }
        const granted = roleOverrides?.has(pk) ? roleOverrides.get(pk) : defaults.has(pk);
        if (granted) permSet.add(pk);
      }
    }
  }

  return {
    effective_roles: [...effectiveSet],
    role_labels: roleLabels,
    permissions: [...permSet],
  };
}

function validateBaseRoleKey(rawBase) {
  if (rawBase === undefined || rawBase === null || rawBase === '') return null;
  const normalized = String(rawBase).trim().toUpperCase();
  if (normalized === 'SUPER_ADMIN' || normalized === 'ADMIN') {
    fail(422, 'VALIDATION_ERROR', 'Vai trò tùy biến chỉ được kế thừa từ nhóm đào tạo, giảng dạy hoặc học tập chuẩn.');
  }
  if (!CUSTOM_BASE_TEMPLATE_KEYS.includes(normalized)) {
    fail(422, 'VALIDATION_ERROR', 'Nhóm vai trò nền không hợp lệ.');
  }
  return normalized;
}

function validatePermissionsArray(rawPermissions, fallback = []) {
  if (rawPermissions === undefined) return [...fallback];
  if (!Array.isArray(rawPermissions)) {
    fail(422, 'VALIDATION_ERROR', 'Danh sách quyền cần ở dạng mảng hợp lệ.');
  }
  const nextSet = new Set();
  for (const item of rawPermissions) {
    if (typeof item !== 'string' || !ALL_PERMISSION_META.has(item)) {
      fail(422, 'VALIDATION_ERROR', 'Phát hiện quyền không hợp lệ trong danh sách cấu hình.');
    }
    nextSet.add(item);
  }
  return [...nextSet];
}

export function registerRbacRoutes(route) {
  /** GET /rbac/roles — Lấy danh sách vai trò hệ thống + tùy biến, số lượng tài khoản & ma trận phân quyền */
  route('GET', '/rbac/roles', async ({ db, user }) => {
    if (!canViewRbacMatrix(user)) {
      fail(403, 'FORBIDDEN', 'Bạn không có quyền xem cấu hình vai trò và phân quyền.');
    }
    const tenantId = userTenantId(user);
    const customRoles = await loadCustomRoles(db, tenantId);
    const allDefs = [...ROLE_CATALOG, ...customRoles];
    const countsMap = await computeRoleCounts(db, allDefs.map((d) => d.key), tenantId);
    const { overrides, updatedAtMap } = await loadRoleOverrides(db, tenantId);
    const roles = allDefs.map((def) =>
      buildRolePayload(def, countsMap, overrides, updatedAtMap, user)
    );
    return {
      roles,
      permission_groups: PERMISSION_GROUPS,
      base_templates: buildBaseTemplates(),
      capabilities: {
        can_manage: isAdmin(user),
        can_manage_super_admin: isSuperAdmin(user),
      },
    };
  });

  /** POST /rbac/roles — Tạo vai trò tùy biến mới */
  route('POST', '/rbac/roles', async ({ db, user, body, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị hệ thống mới được tạo vai trò tùy biến.');
    }
    const tenantId = userTenantId(user);
    const name = text(body, 'name', { required: true, min: 2, max: 80, label: 'tên vai trò' });
    const summary = text(body, 'summary', { max: 300, label: 'mô tả vai trò' }) || '';
    const dataScopeLabel =
      text(body, 'data_scope_label', { max: 120, label: 'phạm vi dữ liệu' }) ||
      'Theo phạm vi được phân công';
    const baseRoleKey = validateBaseRoleKey(body?.base_role_key);
    const tone = oneOf(body, 'tone', VALID_TONES, { fallback: 'info', label: 'nhãn hiển thị' });

    const existingCustom = await loadCustomRoles(db, tenantId);
    const lowerName = name.toLowerCase();
    if (
      ROLE_CATALOG.some((r) => r.name.toLowerCase() === lowerName) ||
      existingCustom.some((r) => r.name.toLowerCase() === lowerName)
    ) {
      fail(409, 'DUPLICATE', 'Tên vai trò này đã tồn tại trong trung tâm.');
    }

    const baseDef = baseRoleKey ? ROLE_MAP.get(baseRoleKey) : null;
    const initialPermissions = validatePermissionsArray(
      body?.permissions,
      baseDef ? baseDef.default_permissions : []
    );

    const roleCode = `CUSTOM_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const storedCode = storedRolePermCode(roleCode, tenantId);
    const now = nowIso();

    await tx(db, async (txDb) => {
      await txDb
        .prepare(
          `INSERT INTO rbac_roles (role_code, tenant_id, name, summary, data_scope_label, base_role_key, tone, is_system, is_active, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`
        )
        .run(roleCode, tenantId, name, summary, dataScopeLabel, baseRoleKey, tone, user.id, now, now);

      const enabledSet = new Set(initialPermissions);
      for (const permKey of ALL_PERMISSION_KEYS) {
        await txDb
          .prepare(
            `INSERT INTO rbac_role_permissions (role_code, permission_key, granted, updated_by, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(storedCode, permKey, enabledSet.has(permKey) ? 1 : 0, user.id, now);
      }
    });

    log('INFO', `[rbac] custom role created (${roleCode}: "${name}" tenant=${tenantId}) by ${user.id}`);

    const updatedCustom = await loadCustomRoles(db, tenantId);
    const createdDef = updatedCustom.find((r) => r.key === roleCode);
    const countsMap = await computeRoleCounts(db, [roleCode], tenantId);
    const { overrides, updatedAtMap } = await loadRoleOverrides(db, tenantId);
    return [201, { role: buildRolePayload(createdDef, countsMap, overrides, updatedAtMap, user) }];
  });

  /** PATCH /rbac/roles/:roleKey — Cập nhật thông tin vai trò tùy biến */
  route('PATCH', '/rbac/roles/:roleKey', async ({ db, user, params, body, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị hệ thống mới được chỉnh sửa vai trò tùy biến.');
    }
    const tenantId = userTenantId(user);
    const roleKey = String(params.roleKey || '').trim().toUpperCase();
    if (ROLE_MAP.has(roleKey)) {
      fail(422, 'VALIDATION_ERROR', 'Không thể thay đổi tên hoặc cấu trúc cơ bản của vai trò mặc định hệ thống.');
    }

    const customRoles = await loadCustomRoles(db, tenantId);
    const existing = customRoles.find((r) => r.key === roleKey);
    if (!existing) {
      fail(404, 'NOT_FOUND', 'Không tìm thấy vai trò tùy biến được yêu cầu.');
    }

    const nextName =
      'name' in (body || {})
        ? text(body, 'name', { required: true, min: 2, max: 80, label: 'tên vai trò' })
        : existing.name;
    const lowerName = nextName.toLowerCase();
    if (
      ROLE_CATALOG.some((r) => r.name.toLowerCase() === lowerName) ||
      customRoles.some((r) => r.key !== roleKey && r.name.toLowerCase() === lowerName)
    ) {
      fail(409, 'DUPLICATE', 'Tên vai trò này đã tồn tại trong trung tâm.');
    }

    const nextSummary =
      'summary' in (body || {})
        ? text(body, 'summary', { max: 300, label: 'mô tả vai trò' }) || ''
        : existing.summary;
    const nextScope =
      'data_scope_label' in (body || {})
        ? text(body, 'data_scope_label', { max: 120, label: 'phạm vi dữ liệu' }) || 'Theo phạm vi được phân công'
        : existing.data_scope_label;
    const nextBaseKey =
      'base_role_key' in (body || {})
        ? validateBaseRoleKey(body.base_role_key)
        : existing.base_role_key;
    const nextTone =
      'tone' in (body || {})
        ? oneOf(body, 'tone', VALID_TONES, { fallback: existing.tone, label: 'nhãn hiển thị' })
        : existing.tone;

    const now = nowIso();
    await db
      .prepare(
        `UPDATE rbac_roles
         SET name = ?, summary = ?, data_scope_label = ?, base_role_key = ?, tone = ?, updated_at = ?
         WHERE role_code = ? AND is_system = 0 AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`
      )
      .run(nextName, nextSummary, nextScope, nextBaseKey, nextTone, now, roleKey, tenantId);

    log('INFO', `[rbac] custom role updated (${roleKey}: "${nextName}") by ${user.id}`);

    const refreshed = await loadCustomRoles(db, tenantId);
    const updatedDef = refreshed.find((r) => r.key === roleKey);
    const countsMap = await computeRoleCounts(db, [roleKey], tenantId);
    const { overrides, updatedAtMap } = await loadRoleOverrides(db, tenantId);
    return { role: buildRolePayload(updatedDef, countsMap, overrides, updatedAtMap, user) };
  });

  /** DELETE /rbac/roles/:roleKey — Xóa vai trò tùy biến khi không còn tài khoản gán */
  route('DELETE', '/rbac/roles/:roleKey', async ({ db, user, params, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị hệ thống mới được xóa vai trò tùy biến.');
    }
    const tenantId = userTenantId(user);
    const roleKey = String(params.roleKey || '').trim().toUpperCase();
    if (ROLE_MAP.has(roleKey)) {
      fail(422, 'VALIDATION_ERROR', 'Không thể xóa vai trò mặc định của hệ thống.');
    }

    const customRoles = await loadCustomRoles(db, tenantId);
    const existing = customRoles.find((r) => r.key === roleKey);
    if (!existing) {
      fail(404, 'NOT_FOUND', 'Không tìm thấy vai trò tùy biến cần xóa.');
    }

    const countsMap = await computeRoleCounts(db, [roleKey], tenantId);
    const assignedCount = countsMap.get(roleKey)?.total || 0;
    if (assignedCount > 0) {
      fail(
        409,
        'ROLE_IN_USE',
        `Vai trò "${existing.name}" đang được gán cho ${assignedCount} tài khoản. Vui lòng gỡ vai trò khỏi các tài khoản này trước khi xóa.`
      );
    }

    const storedCode = storedRolePermCode(roleKey, tenantId);
    await tx(db, async (txDb) => {
      await txDb.prepare(`DELETE FROM rbac_role_permissions WHERE role_code = ?`).run(storedCode);
      await txDb.prepare(`DELETE FROM rbac_roles WHERE role_code = ? AND is_system = 0 AND COALESCE(tenant_id, '${DEFAULT_TENANT_ID}') = ?`).run(roleKey, tenantId);
    });

    log('INFO', `[rbac] custom role deleted (${roleKey}: "${existing.name}") by ${user.id}`);
    return { deleted_key: roleKey };
  });

  /** PUT /rbac/roles/:roleKey/permissions — Lưu phân quyền cho vai trò mặc định hoặc vai trò tùy biến */
  route('PUT', '/rbac/roles/:roleKey/permissions', async ({ db, user, params, body, log }) => {
    if (!isAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị hệ thống mới được chỉnh sửa phân quyền vai trò.');
    }
    const tenantId = userTenantId(user);
    const roleKey = String(params.roleKey || '').trim().toUpperCase();
    const customRoles = await loadCustomRoles(db, tenantId);
    const roleDef = ROLE_MAP.get(roleKey) || customRoles.find((r) => r.key === roleKey);
    if (!roleDef) {
      fail(404, 'NOT_FOUND', 'Không tìm thấy vai trò được yêu cầu.');
    }
    if (roleKey === 'SUPER_ADMIN' && !isSuperAdmin(user)) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị tối cao mới được chỉnh sửa quyền của vai trò Quản trị tối cao.');
    }

    const validatedPermissions = validatePermissionsArray(body?.permissions);
    const nextSet = new Set(validatedPermissions);

    for (const lockedKey of roleDef.locked_permissions || []) {
      if (!nextSet.has(lockedKey)) {
        const meta = ALL_PERMISSION_META.get(lockedKey);
        fail(
          422,
          'VALIDATION_ERROR',
          `Không thể tắt quyền cốt lõi "${meta?.label || 'hệ thống'}" của vai trò ${roleDef.name}.`
        );
      }
    }

    const storedCode = storedRolePermCode(roleKey, tenantId);
    const now = nowIso();
    await tx(db, async (txDb) => {
      for (const permKey of ALL_PERMISSION_KEYS) {
        const granted = nextSet.has(permKey) ? 1 : 0;
        await txDb
          .prepare(
            `INSERT INTO rbac_role_permissions (role_code, permission_key, granted, updated_by, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (role_code, permission_key)
             DO UPDATE SET granted = EXCLUDED.granted, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`
          )
          .run(storedCode, permKey, granted, user.id, now);
      }
    });

    log('INFO', `[rbac] role=${roleKey} tenant=${tenantId} permissions=${nextSet.size} updated by ${user.id}`);

    const countsMap = await computeRoleCounts(db, [roleKey], tenantId);
    const { overrides, updatedAtMap } = await loadRoleOverrides(db, tenantId);
    return {
      role: buildRolePayload(roleDef, countsMap, overrides, updatedAtMap, user),
    };
  });
}
