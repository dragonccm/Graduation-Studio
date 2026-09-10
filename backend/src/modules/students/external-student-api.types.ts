export type ExternalStudentRecord = {
  externalRecordId: string;
  ticketNumber: string;
  studentCode: string;
  fullName: string;
  email: string;
  personalEmail: string;
  emailVerified: boolean;
  joinAlumni: boolean;
  phone: string;
  className: string;
  /**
   * Năm khóa (niên khóa), lấy từ field `khoa` của API. Đây KHÔNG phải tên khoa:
   * API không trả tên khoa ở bất kỳ field nào. Muốn lọc theo chuyên môn thì
   * dùng `major`.
   */
  cohortYear: number | null;
  major: string;
  ceremonyYear: number | null;
  attending: boolean;
  registrationStatus: string;
  photoUrl: string;
  photoCrop: unknown;
  photoEditPreference: string;
  recordSource: string;
  language: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  emsStatusCode: string;
  emsStatusLabel: string;
  emsDecisionNumber: string;
  emsStatusUpdatedAt: string;
};

export type RegistrationPeriod = {
  id: string;
  name: string;
  dateRange: string;
  count: number;
};

export type ExternalStudentSummary = {
  total: number;
  attending: number;
  canPreparePhoto: number;
  canEditPhoto: number;
  eligible: number;
  skipped: number;
  ceremonyYear: number | null;
};

export type MajorGroup = {
  /** Khóa gom nhóm đã chuẩn hóa; dùng khi chọn ngành để nhập. */
  key: string;
  /** Tên hiển thị: biến thể xuất hiện nhiều nhất. */
  label: string;
  /** Các cách viết khác nhau của cùng một ngành trong dữ liệu nguồn. */
  variants: string[];
  total: number;
  eligible: number;
  /** Thuộc khối ngành sức khỏe theo từ khóa: dùng để tích sẵn trên giao diện. */
  suggested: boolean;
};

export function canGenerateBanner(student: ExternalStudentRecord) {
  return (
    student.attending &&
    student.photoEditPreference === "allow_edit" &&
    student.photoUrl.length > 0
  );
}

/** Photos are prepared for every attendee with an uploaded portrait. */
export function canPreparePhoto(student: ExternalStudentRecord) {
  return student.attending && student.photoUrl.length > 0;
}

/**
 * Tên ngành trong dữ liệu nguồn không nhất quán ("Kỹ thuật Xét nghiệm y học" và
 * "Kỹ thuật xét nghiệm y học" là cùng một ngành). Chuẩn hóa để gom về một nhóm,
 * nếu không sẽ bỏ sót sinh viên mà không ai biết.
 */
export function majorKey(major: string) {
  return major.trim().toLocaleLowerCase("vi-VN").replace(/\s+/g, " ");
}

/**
 * Từ khóa nhận diện khối ngành dược và sức khỏe. Chỉ dùng để tích sẵn gợi ý;
 * quyết định cuối cùng là của người vận hành trên giao diện.
 */
const HEALTH_KEYWORDS = [
  "y khoa",
  "y học",
  "dược",
  "điều dưỡng",
  "y tế",
  "răng hàm mặt",
  "y sinh",
  "hộ sinh",
];

export function isHealthMajor(major: string) {
  const normalized = majorKey(major);
  return HEALTH_KEYWORDS.some((keyword) => normalized.includes(keyword));
}

export function groupMajors(students: ExternalStudentRecord[]): MajorGroup[] {
  const groups = new Map<
    string,
    { counts: Map<string, number>; total: number; eligible: number }
  >();
  for (const student of students) {
    const label = student.major.trim() || "(chưa có ngành)";
    const key = majorKey(label);
    const group = groups.get(key) ?? {
      counts: new Map<string, number>(),
      total: 0,
      eligible: 0,
    };
    group.counts.set(label, (group.counts.get(label) ?? 0) + 1);
    group.total += 1;
    if (canGenerateBanner(student)) group.eligible += 1;
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, group]) => {
      const variants = [...group.counts.entries()].sort((a, b) => b[1] - a[1]);
      return {
        key,
        label: variants[0][0],
        variants: variants.map(([name]) => name),
        total: group.total,
        eligible: group.eligible,
        suggested: isHealthMajor(key),
      };
    })
    .sort((a, b) => b.eligible - a.eligible || b.total - a.total);
}
