export type StudentRecord = {
  id: string;
  studentCode: string;
  fullName: string;
  className: string;
  faculty?: string | null;
  /** Năm khóa. API sinh viên trả ở field tên `khoa` — không phải tên khoa. */
  cohortYear?: number | null;
  major?: string | null;
  ceremonyYear?: number | null;
  attending?: boolean | null;
  registrationStatus?: string | null;
  photoUrl?: string | null;
  photoEditPreference?: string | null;
  graduationAiSelected?: boolean;
  recordSource?: string | null;
  consentConfirmed: boolean;
  // Tùy chọn: sinh viên thường chỉ nộp một ảnh, và ảnh từ API chỉ khớp được
  // theo mã sinh viên. Banner trực tiếp chỉ cần ít nhất một ảnh gốc.
  blouseFileName?: string;
  graduationFileName?: string;
};

export type CampaignDraft = {
  id?: string;
  name: string;
  faculty: string;
  prompt: string;
  aspectRatio: "3:4" | "4:3" | "1:1";
  template?: File;
};

export type BatchRecord = {
  id: string;
  name: string;
  kind?: "BANNER" | "OUTFIT";
  studentIds: string[];
  status: "ready" | "queued" | "processing" | "paused" | "completed" | "failed";
  size?: number;
  completed?: number;
  failed?: number;
  /** Ảnh chưa có kết quả: đang chờ hoặc đang tạo. Không phải lỗi. */
  pending?: number;
};
