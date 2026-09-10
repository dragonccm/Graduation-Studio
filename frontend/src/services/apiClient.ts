import type {
  BatchRecord,
  CampaignDraft,
  StudentRecord,
} from "../features/workflow/types";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001/api";
const API_ORIGIN = new URL(API_BASE).origin;
export const AUTH_TOKEN_KEY = "graduation.authToken";

export type AuthUser = {
  sub: string;
  email: string;
  name: string;
  role: "ADMIN" | "OPERATOR" | "REVIEWER";
};
export type ManagedUser = {
  id: string;
  email: string;
  name: string;
  role: AuthUser["role"];
  active: boolean;
  createdAt: string;
};
export type LedRepairRun = {
  id: string;
  createdAt: string;
  status: "extracting" | "processing" | "completed" | "failed";
  sourceCount: number;
  completed: number;
  failed: number;
  outputFolder: string;
  outputPath: string;
  error?: string;
  samples: Array<{ name: string; originalUrl: string; repairedUrl: string }>;
};

export type ReviewAsset = { id: string; url: string; fileName?: string };
export type JobSlot = "BANNER" | "OUTFIT_BLOUSE" | "OUTFIT_GRADUATION";
export type ReviewLayoutCheck = {
  verdict: "PASS" | "FAIL" | "UNCERTAIN" | "NOT_RUN";
  confidence: number;
  issues: string[];
  reason?: string;
};
export type ReviewComparisonIssue = {
  category:
    | "LAYOUT"
    | "STYLE"
    | "POSE"
    | "FACE_IDENTITY"
    | "BODY_BUILD"
    | "WARDROBE"
    | "PROP"
    | "BACKGROUND";
  severity: "CRITICAL" | "MAJOR" | "MINOR";
  observation: string;
  repairInstruction: string;
};
export type ReviewComparison = {
  available: boolean;
  verdict: "PASS" | "NEEDS_REPAIR" | "UNCERTAIN" | "NOT_RUN";
  score: number;
  summary: string;
  issues: ReviewComparisonIssue[];
  retryInstruction: string;
  reason?: string;
};
export type ReviewItem = {
  id: string;
  slot: JobSlot;
  student: { studentCode: string; fullName: string; className: string };
  output: ReviewAsset | null;
  cutoutOutput?: ReviewAsset | null;
  sources: { blouse?: ReviewAsset; graduation?: ReviewAsset };
  references?: { diploma?: ReviewAsset; blouse?: ReviewAsset; graduation?: ReviewAsset };
  /** Ảnh đã được ghép áo lên. Chỉ có ở hàng duyệt ảnh ghép. */
  sourcePhoto: ReviewAsset | null;
  template: ReviewAsset | null;
  autoCheckResult?: { layout?: ReviewLayoutCheck } | null;
};

export type OutfitState =
  | "ready"
  | "needs_label"
  | "needs_synthesis"
  | "no_photo";
export type OutfitRole = "BLOUSE" | "GRADUATION" | "CASUAL" | "UNCLASSIFIED";
export type OutfitPhoto = {
  id: string;
  role: OutfitRole;
  origin: "UPLOADED" | "SYNTHESIZED";
  fileName: string;
  classifiedBy: string | null;
  confidence: number | null;
  url: string;
  thumbnailUrl: string;
};
export type OutfitStudent = {
  id: string;
  studentCode: string;
  fullName: string;
  className: string | null;
  state: OutfitState;
  reason: string;
  missingRoles: OutfitRole[];
  photos: OutfitPhoto[];
};
/** Ba ảnh mẫu cấp đợt. Tên ngắn dùng trên URL và trong form. */
export type TemplateRole = "template" | "diploma" | "blouse" | "graduation";

const TEMPLATE_ROLE_BY_ASSET_ROLE: Record<string, TemplateRole> = {
  TEMPLATE: "template",
  DIPLOMA_TEMPLATE: "diploma",
  BLOUSE_TEMPLATE: "blouse",
  GRADUATION_TEMPLATE: "graduation",
};

export type OutfitOverview = {
  classifier: { name: string; available: boolean };
  /** Thiếu ảnh mẫu áo thì không ghép được vai tương ứng. */
  templates: { blouse: boolean; graduation: boolean };
  total: number;
  unlabelledPhotos: number;
  plannedJobs: number;
  /** Hồ sơ có ít nhất một ảnh gốc, đủ để ghép thẳng vào banner. */
  directReady: number;
  directNoPhoto: number;
  ready: number;
  needs_label: number;
  needs_synthesis: number;
  no_photo: number;
};

export type CampaignSummary = {
  id: string;
  name: string;
  faculty: string;
  prompt: string;
  aspectRatio: "3:4" | "4:3" | "1:1";
  status: "DRAFT" | "READY" | "PROCESSING" | "COMPLETED";
  createdAt: string;
  updatedAt: string;
  stats: {
    students: number;
    batches: number;
    jobs: number;
    processing: number;
    reviewReady: number;
    approved: number;
    rejected: number;
    failed: number;
  };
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
  /** Khóa đã chuẩn hóa, gửi lên khi nhập. */
  key: string;
  label: string;
  /** Các cách viết khác nhau của cùng một ngành trong dữ liệu nguồn. */
  variants: string[];
  total: number;
  eligible: number;
  /** Thuộc khối ngành sức khỏe: được tích sẵn. */
  suggested: boolean;
};

export type ExternalStudentApiRecord = {
  externalRecordId: string;
  ticketNumber: string;
  studentCode: string;
  fullName: string;
  email: string;
  personalEmail: string;
  emailVerified: boolean;
  joinAlumni: boolean;
  phone: string;
  /** Năm khóa. API trả ở field tên `khoa` — không phải tên khoa. */
  cohortYear: number | null;
  className: string;
  major: string;
  ceremonyYear: number | null;
  attending: boolean;
  registrationStatus: string;
  note: string;
  photoUrl: string;
  photoCrop: unknown;
  photoEditPreference: string;
  recordSource: string;
  language: string;
  createdAt: string;
  updatedAt: string;
  emsStatusCode: string;
  emsStatusLabel: string;
  emsDecisionNumber: string;
  emsStatusUpdatedAt: string;
};

type ApiStudent = {
  id: string;
  studentCode: string;
  fullName: string;
  className: string;
  faculty?: string | null;
  cohortYear?: number | null;
  major?: string | null;
  ceremonyYear?: number | null;
  attending?: boolean | null;
  registrationStatus?: string | null;
  photoUrl?: string | null;
  photoEditPreference?: string | null;
  graduationAiSelected?: boolean;
  recordSource?: string | null;
  blouseFileName: string | null;
  graduationFileName: string | null;
  consentConfirmedAt: string | null;
};
type ApiBatch = {
  id: string;
  name: string;
  kind: "BANNER" | "OUTFIT";
  status: string;
  totalJobs: number;
  completedJobs: number;
  failedJobs: number;
  pendingJobs?: number;
};

/**
 * Lỗi kèm mã HTTP, để chỗ gọi phân biệt được "người khác vừa làm rồi" (409) với
 * lỗi thật. Nhiều người dùng chung thì 409 là chuyện bình thường, không phải sự cố.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isConflict(error: unknown) {
  return error instanceof ApiError && error.status === 409;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = window.localStorage.getItem(AUTH_TOKEN_KEY);
  if (token && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const message = Array.isArray(body?.message)
      ? body.message.join("; ")
      : body?.message;
    if (response.status === 401 && token) window.dispatchEvent(new Event("graduation:unauthorized"));
    throw new ApiError(
      message ?? `API trả về lỗi ${response.status}.`,
      response.status,
    );
  }
  return response.json() as Promise<T>;
}

function json(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

function mapStudent(student: ApiStudent): StudentRecord {
  return {
    ...student,
    className: student.className ?? "",
    blouseFileName: student.blouseFileName ?? undefined,
    graduationFileName: student.graduationFileName ?? undefined,
    consentConfirmed: Boolean(student.consentConfirmedAt),
  };
}

function mapBatch(batch: ApiBatch): BatchRecord {
  return {
    id: batch.id,
    name: batch.name,
    kind: batch.kind,
    studentIds: [],
    size: batch.totalJobs,
    completed: batch.completedJobs,
    failed: batch.failedJobs,
    pending:
      batch.pendingJobs ??
      Math.max(0, batch.totalJobs - batch.completedJobs - batch.failedJobs),
    status: batch.status.toLowerCase() as BatchRecord["status"],
  };
}

function absoluteFileUrl(url: string) {
  return url.startsWith("http") ? url : `${API_ORIGIN}${url}`;
}

function mapReviewItem(item: ReviewItem): ReviewItem {
  return {
    ...item,
    output: item.output
      ? { ...item.output, url: absoluteFileUrl(item.output.url) }
      : null,
    cutoutOutput: item.cutoutOutput
      ? { ...item.cutoutOutput, url: absoluteFileUrl(item.cutoutOutput.url) }
      : null,
    sourcePhoto: item.sourcePhoto
      ? { ...item.sourcePhoto, url: absoluteFileUrl(item.sourcePhoto.url) }
      : null,
    template: item.template
      ? { ...item.template, url: absoluteFileUrl(item.template.url) }
      : null,
    sources: Object.fromEntries(
      Object.entries(item.sources).map(([key, asset]) => [
        key,
        asset ? { ...asset, url: absoluteFileUrl(asset.url) } : asset,
      ]),
    ),
    references: item.references
      ? Object.fromEntries(
          Object.entries(item.references).map(([key, asset]) => [
            key,
            asset ? { ...asset, url: absoluteFileUrl(asset.url) } : asset,
          ]),
        )
      : undefined,
  };
}

export const api = {
  authConfig() {
    return request<{ enabled: boolean }>("/auth/config");
  },

  login(email: string, password: string) {
    return request<{ accessToken: string; user: AuthUser }>(
      "/auth/login",
      json("POST", { email, password }),
    );
  },

  me() {
    return request<AuthUser>("/auth/me");
  },

  listUsers() {
    return request<ManagedUser[]>("/auth/users");
  },

  createUser(input: { email: string; name: string; password: string; role: AuthUser["role"] }) {
    return request<ManagedUser>("/auth/users", json("POST", input));
  },

  setUserActive(id: string, active: boolean) {
    return request<{ id: string; active: boolean }>(`/auth/users/${id}/active`, json("PATCH", { active }));
  },

  changePassword(currentPassword: string, newPassword: string) {
    return request<{ changed: true }>("/auth/password", json("PATCH", { currentPassword, newPassword }));
  },
  uploadLedRepairZip(file: File) {
    const form = new FormData();
    form.append("file", file);
    return request<LedRepairRun>("/led-repair/zip", { method: "POST", body: form });
  },
  ledRepairRun(id: string) {
    return request<LedRepairRun>(`/led-repair/runs/${id}`);
  },
  ledRepairRuns() {
    return request<LedRepairRun[]>("/led-repair/runs");
  },
  listCampaigns() {
    return request<CampaignSummary[]>("/campaigns");
  },

  /** Prompt mặc định do trường cung cấp, lấy từ backend để luôn khớp thứ tự ảnh worker gửi đi. */
  defaultPrompts() {
    return request<{ banner: string; blouse: string; graduation: string }>(
      "/campaigns/default-prompts",
    );
  },

  getCampaign(id: string) {
    return request<CampaignDraft & { id: string }>(`/campaigns/${id}`);
  },

  deleteCampaign(id: string) {
    return request<{ id: string; deleted: true }>(`/campaigns/${id}`, {
      method: "DELETE",
    });
  },

  async listAllStudents(campaignId: string) {
    const students: ApiStudent[] = [];
    let page = 1;
    let total = 0;
    do {
      const result = await request<{
        total: number;
        items: ApiStudent[];
      }>(`/campaigns/${campaignId}/students?page=${page}&pageSize=100`);
      total = result.total;
      students.push(...result.items);
      page += 1;
    } while (students.length < total);
    return students.map(mapStudent);
  },

  saveCampaign(campaign: CampaignDraft) {
    const payload = {
      name: campaign.name,
      faculty: campaign.faculty,
      prompt: campaign.prompt,
      aspectRatio: campaign.aspectRatio,
    };
    return request<{ id: string }>(
      campaign.id ? `/campaigns/${campaign.id}` : "/campaigns",
      json(campaign.id ? "PATCH" : "POST", payload),
    );
  },

  uploadTemplate(campaignId: string, role: TemplateRole, file: File) {
    const form = new FormData();
    form.append("file", file);
    return request(`/campaigns/${campaignId}/assets/templates/${role}`, {
      method: "POST",
      body: form,
    });
  },

  /** Ảnh mẫu đã có của đợt, theo vai, để form không bắt tải lại. */
  async listTemplates(campaignId: string) {
    const assets = await request<
      Array<{ role: string; url: string }>
    >(`/campaigns/${campaignId}/assets/templates`);
    return Object.fromEntries(
      assets.map((asset) => [
        TEMPLATE_ROLE_BY_ASSET_ROLE[asset.role] ?? asset.role,
        absoluteFileUrl(asset.url),
      ]),
    ) as Partial<Record<TemplateRole, string>>;
  },

  listExternalStudents(
    campaignId: string,
    options: {
      page: number;
      pageSize: number;
      search?: string;
      majors?: string[];
      eligibleOnly?: boolean;
      periodId?: string;
    },
  ) {
    const params = new URLSearchParams({
      page: String(options.page),
      pageSize: String(options.pageSize),
    });
    if (options.search?.trim()) params.set("search", options.search.trim());
    if (options.majors?.length) params.set("majors", options.majors.join(","));
    if (options.eligibleOnly) params.set("eligibleOnly", "true");
    if (options.periodId?.trim()) params.set("periodId", options.periodId.trim());
    return request<{
      summary: ExternalStudentSummary;
      periods?: RegistrationPeriod[];
      majors: MajorGroup[];
      total: number;
      page: number;
      pageSize: number;
      items: ExternalStudentApiRecord[];
    }>(`/campaigns/${campaignId}/students/external?${params.toString()}`);
  },

  /** Lấy trọn danh sách thuộc phạm vi đã chọn; chỉ dùng khi người vận hành xuất CSV. */
  async listExternalStudentsForExport(
    campaignId: string,
    majors: string[],
    periodId?: string,
  ) {
    const first = await this.listExternalStudents(campaignId, {
      page: 1,
      pageSize: 100,
      majors,
      eligibleOnly: true,
      periodId,
    });
    const items = [...first.items];
    const pages = Math.ceil(first.total / first.pageSize);
    for (let page = 2; page <= pages; page += 1) {
      const next = await this.listExternalStudents(campaignId, {
        page,
        pageSize: 100,
        majors,
        eligibleOnly: true,
        periodId,
      });
      items.push(...next.items);
    }
    return { total: first.total, items };
  },

  async createExternalSourcePackage(
    campaignId: string,
    majors: string[],
    periodId?: string,
  ) {
    const result = await request<{
      fileName: string;
      eligible: number;
      files: number;
      skipped: number;
      size: number;
      url: string;
    }>(
      `/campaigns/${campaignId}/students/external/source-package`,
      json("POST", { majors, periodId: periodId || undefined }),
    );

    // Storage local trả về `/files/...`; phải dùng máy chủ API (3001),
    // không phải origin Vite (5173) khi trình duyệt tải ZIP.
    return { ...result, url: absoluteFileUrl(result.url) };
  },

  async createFullExternalSourcePackage(
    campaignId: string,
    periodId?: string,
  ) {
    const query = periodId ? `?periodId=${encodeURIComponent(periodId)}` : "";
    const result = await request<{
      fileName: string;
      eligible: number;
      files: number;
      skipped: number;
      size: number;
      url: string;
    }>(
      `/campaigns/${campaignId}/students/external/full-source-package${query}`,
      { method: "POST" },
    );
    return { ...result, url: absoluteFileUrl(result.url) };
  },

  async createStandardizedDataExport(campaignId: string) {
    const result = await request<{
      students: number;
      size: number;
      fileName: string;
      url: string;
    }>(`/campaigns/${campaignId}/students/standardized-export`, {
      method: "POST",
    });
    return { ...result, url: absoluteFileUrl(result.url) };
  },

  /** majors rỗng = mọi ngành; limit rỗng = tất cả người trong ngành đã chọn. */
  async importExternalStudents(
    campaignId: string,
    options: { majors?: string[]; limit?: number; periodId?: string } = {},
  ) {
    const body: { majors?: string[]; limit?: number; periodId?: string } = {};
    if (options.majors?.length) body.majors = options.majors;
    if (options.limit && options.limit > 0) body.limit = options.limit;
    if (options.periodId) body.periodId = options.periodId;
    const response = await request<{
      count: number;
      summary: ExternalStudentSummary;
      periods?: RegistrationPeriod[];
      majors: MajorGroup[];
      selectedEligible: number;
      aiStudentIds: string[];
      skippedByMajor: number;
      skippedByLimit: number;
      photos: {
        downloaded: number;
        skippedExisting: number;
        failed: number;
        failedCodes: string[];
      };
      items: ApiStudent[];
    }>(
      `/campaigns/${campaignId}/students/external/import`,
      json("POST", body),
    );
    return {
      count: response.count,
      aiStudentIds: response.aiStudentIds,
      summary: response.summary,
      skippedByMajor: response.skippedByMajor,
      skippedByLimit: response.skippedByLimit,
      photos: response.photos,
      students: response.items.map(mapStudent),
    };
  },

  async uploadAssets(
    campaignId: string,
    role: "blouse" | "graduation",
    files: File[],
    onProgress: (done: number, total: number) => void,
  ) {
    let matchedCount = 0;
    const unmatchedFiles: string[] = [];
    for (let offset = 0; offset < files.length; offset += 50) {
      const chunk = files.slice(offset, offset + 50);
      const form = new FormData();
      chunk.forEach((file) => form.append("files", file));
      const result = await request<{
        matchedCount: number;
        unmatchedFiles: string[];
      }>(`/campaigns/${campaignId}/assets/${role}`, {
        method: "POST",
        body: form,
      });
      matchedCount += result.matchedCount;
      unmatchedFiles.push(...result.unmatchedFiles);
      onProgress(Math.min(offset + chunk.length, files.length), files.length);
    }
    return { matchedCount, unmatchedFiles };
  },

  async prepareBatches(campaignId: string) {
    try {
      return (
        await request<ApiBatch[]>(`/campaigns/${campaignId}/batches`, {
          method: "POST",
        })
      ).map(mapBatch);
    } catch (error) {
      if (error instanceof Error && error.message.includes("đã được chia lô"))
        return api.listBatches(campaignId);
      throw error;
    }
  },

  async listBatches(campaignId: string) {
    return (await request<ApiBatch[]>(`/campaigns/${campaignId}/batches`)).map(
      mapBatch,
    );
  },
  async listOutfitBatches(campaignId: string) {
    return (await request<ApiBatch[]>(`/campaigns/${campaignId}/batches?kind=OUTFIT`)).map(
      mapBatch,
    );
  },
  startAllBatches(campaignId: string) {
    return request<{ batches: number; queuedJobs: number }>(
      `/campaigns/${campaignId}/batches/start`,
      { method: "POST" },
    );
  },
  syncNewStudentsIntoBatches(campaignId: string) {
    return request<{ added: number; imported?: number; batches: number; batchIds: string[]; reason?: string }>(
      `/campaigns/${campaignId}/batches/sync-new`,
      { method: "POST" },
    );
  },
  pauseBatch(id: string) {
    return request(`/batches/${id}/pause`, { method: "POST" });
  },
  resumeBatch(id: string) {
    return request(`/batches/${id}/resume`, { method: "POST" });
  },
  outfitOverview(campaignId: string) {
    return request<OutfitOverview>(`/campaigns/${campaignId}/outfits/overview`);
  },

  async listOutfits(
    campaignId: string,
    options: {
      page: number;
      pageSize: number;
      state?: OutfitState;
      search?: string;
    },
  ) {
    const params = new URLSearchParams({
      page: String(options.page),
      pageSize: String(options.pageSize),
    });
    if (options.state) params.set("state", options.state);
    if (options.search?.trim()) params.set("search", options.search.trim());
    const result = await request<{
      total: number;
      page: number;
      pageSize: number;
      items: OutfitStudent[];
    }>(`/campaigns/${campaignId}/outfits?${params}`);
    return {
      ...result,
      items: result.items.map((item) => ({
        ...item,
        photos: item.photos.map((photo) => ({
          ...photo,
          url: absoluteFileUrl(photo.url),
          thumbnailUrl: absoluteFileUrl(photo.thumbnailUrl),
        })),
      })),
    };
  },

  classifyOutfits(campaignId: string) {
    return request<{
      scanned: number;
      labelled: number;
      undecided: number;
      failed: number;
      failureReason: string | null;
    }>(`/campaigns/${campaignId}/outfits/classify`, { method: "POST" });
  },

  setOutfitLabel(assetId: string, role: OutfitRole) {
    return request<{ id: string; role: OutfitRole }>(
      `/outfits/photos/${assetId}/label`,
      json("PATCH", { role }),
    );
  },

  prepareOutfits(campaignId: string, studentIds?: string[]) {
    return request<{
      batches: number;
      jobs: number;
      batchIds: string[];
      skippedExisting: number;
      alreadyPrepared: boolean;
    }>(
      `/campaigns/${campaignId}/outfits/prepare`,
      json("POST", studentIds?.length ? { studentIds } : {}),
    );
  },
  prepareGraduationOutfits(campaignId: string, studentIds?: string[]) {
    return request<{ batches: number; jobs: number; batchIds: string[]; skippedExisting: number; alreadyPrepared: boolean }>(
      `/campaigns/${campaignId}/outfits/graduation/prepare`,
      json("POST", studentIds?.length ? { studentIds } : {}),
    );
  },

  startOutfitBatches(campaignId: string) {
    return request<{ batches: number; queuedJobs: number }>(
      `/campaigns/${campaignId}/batches/start?kind=OUTFIT`,
      { method: "POST" },
    );
  },
  syncNewGraduation(campaignId: string) {
    return request<{
      imported: number;
      newJobs: number;
      queuedJobs: number;
      /** Sinh viên Y khoa bị loại vì thuộc luồng banner. */
      skippedBannerOnly: number;
      batches: { name: string; added: number; created: boolean }[];
      message: string;
    }>(`/campaigns/${campaignId}/outfits/graduation/sync-new`, { method: "POST" });
  },
  useOriginalForPendingOutfits(campaignId: string) {
    return request<{
      candidates: number;
      converted: number;
      running: number;
      errors: { studentCode: string; reason: string }[];
      message: string;
    }>(`/campaigns/${campaignId}/outfits/graduation/use-original`, {
      method: "POST",
    });
  },
  startBatch(id: string) {
    return request<{ id: string; queuedJobs: number }>(`/batches/${id}/start`, {
      method: "POST",
    });
  },
  recoverGenerationQueue(campaignId?: string) {
    const query = campaignId ? `?campaignId=${encodeURIComponent(campaignId)}` : "";
    return request<{ scanned: number; requeued: number }>(`/generations/recover${query}`, {
      method: "POST",
    });
  },
  cutoutStatus(campaignId: string) {
    return request<{ total: number; completed: number; pending: number; queueFailed: number }>(
      `/generations/cutout/status?campaignId=${encodeURIComponent(campaignId)}`,
    );
  },
  sourceCutoutReview(campaignId: string, page = 1, pageSize = 24) {
    return request<{
      total: number;
      page: number;
      pageSize: number;
      items: Array<{
        id: string;
        studentCode: string;
        fullName: string;
        photoEditPreference?: string;
        originalUrl: string;
        cutoutUrl: string | null;
        sourceUrl: string;
        isGenerationJob: boolean;
        generationId: string | null;
        assetId: string;
        isOriginalChoice: boolean;
      }>;
    }>(
      `/generations/cutout/review?campaignId=${encodeURIComponent(campaignId)}&page=${page}&pageSize=${pageSize}`,
    ).then((result) => ({
      ...result,
      items: result.items.map((item) => ({
        ...item,
        originalUrl: absoluteFileUrl(item.originalUrl),
        cutoutUrl: item.cutoutUrl ? absoluteFileUrl(item.cutoutUrl) : null,
      })),
    }));
  },
  queueStudentForOutfit(campaignId: string, studentCode: string) {
    return request<{ ok: boolean; studentCode: string; message: string }>(
      `/generations/cutout/queue-student`,
      json("POST", { campaignId, studentCode }),
    );
  },

  async listReviews(
    campaignId: string,
    tier: "quick" | "detailed" | "approved",
    kind: "banner" | "outfit" = "outfit",
  ) {
    const query = new URLSearchParams({
      reviewer: "Ngọc Trâm",
      tier,
      kind,
      page: "1",
      // API allows at most 100 records per request. Never silently omit jobs
      // after the first 50 from an operator's review queue.
      pageSize: "100",
    });
    const first = await request<{
      total: number;
      page: number;
      pageSize: number;
      items: ReviewItem[];
    }>(
      `/campaigns/${campaignId}/reviews?${query}`,
    );
    const items = [...first.items];
    const totalPages = Math.ceil(first.total / first.pageSize);
    for (let page = 2; page <= totalPages; page += 1) {
      query.set("page", String(page));
      const next = await request<{ items: ReviewItem[] }>(
        `/campaigns/${campaignId}/reviews?${query}`,
      );
      items.push(...next.items);
    }
    return { ...first, items: items.map(mapReviewItem) };
  },
  claimReview(id: string) {
    return request(
      `/reviews/${id}/claim`,
      json("POST", { reviewer: "Ngọc Trâm" }),
    );
  },
  analyzeBannerReview(id: string) {
    return request<ReviewComparison>(`/reviews/${id}/analyze`, {
      method: "POST",
    });
  },
  reopenApprovedBanner(id: string) {
    return request<{ id: string; status: string }>(`/reviews/${id}/reopen`, {
      method: "POST",
    });
  },
  retryCutout(generationId: string) {
    return request<{ queued: boolean; status: string }>(
      `/generations/${generationId}/cutout/retry`,
      { method: "POST" },
    );
  },
  evaluateCutout(generationId: string) {
    return request<{
      score: number;
      verdict: "PASS" | "NEEDS_TUNING" | "FAIL";
      issues: string[];
      backgroundLeakage: boolean;
      edgeHalo: boolean;
      detailPreservation: { cap: boolean; tassel: boolean; hair: boolean; shoulders: boolean };
      suggestedParams: { threshold: number; cleanArea: number; trimShadow: boolean; model: string };
      summary: string;
    }>(`/generations/${generationId}/cutout/evaluate`, { method: "POST" });
  },
  retryCutoutCustom(
    generationId: string,
    options?: { model?: string; threshold?: number; cleanArea?: number; trimShadow?: boolean; height?: number },
  ) {
    return request<{ queued: boolean; status: string }>(
      `/generations/${generationId}/cutout/retry-custom`,
      json("POST", options || {}),
    );
  },
  saveCutoutDirectly(generationId: string, imageBase64: string) {
    return request<{ success: boolean; cutoutUrl: string }>(
      `/generations/${generationId}/cutout/save-direct`,
      json("POST", { imageBase64 }),
    );
  },
  evaluateSourceCutout(assetId: string) {
    return request<{
      score: number;
      verdict: "PASS" | "NEEDS_TUNING" | "FAIL";
      issues: string[];
      backgroundLeakage: boolean;
      edgeHalo: boolean;
      detailPreservation: { cap: boolean; tassel: boolean; hair: boolean; shoulders: boolean };
      suggestedParams: { threshold: number; cleanArea: number; trimShadow: boolean; model: string };
      summary: string;
    }>(`/generations/assets/${assetId}/cutout/evaluate`, { method: "POST" });
  },
  retrySourceCutout(
    assetId: string,
    options?: { model?: string; threshold?: number; cleanArea?: number; trimShadow?: boolean; height?: number },
  ) {
    return request<{ queued: boolean }>(
      `/generations/assets/${assetId}/cutout/retry`,
      json("POST", options || {}),
    );
  },
  saveSourceCutoutDirectly(assetId: string, imageBase64: string) {
    return request<{ success: boolean; cutoutUrl: string }>(
      `/generations/assets/${assetId}/cutout/save-direct`,
      json("POST", { imageBase64 }),
    );
  },
  decideReview(
    id: string,
    decision: "APPROVED" | "REJECTED" | "SUSPICIOUS",
    reason?: string,
    useOriginal?: boolean,
  ) {
    return request(
      `/reviews/${id}/decision`,
      json("POST", { reviewer: "Ngọc Trâm", decision, reason, useOriginal }),
    );
  },
  async uploadManualOutput(id: string, file: File) {
    const form = new FormData();
    form.append("file", file);
    return request<{ id: string; output: { id: string; url: string } }>(
      `/reviews/${id}/manual-output`,
      { method: "POST", body: form },
    );
  },
  async createExport(campaignId: string) {
    const result = await request<{
      files: number;
      students: number;
      sourcePhotos: number;
      generatedImages: number;
      approvedImages: number;
      failedJobs: number;
      resumableJobs: number;
      packageErrors: number;
      size: number;
      fileName: string;
      url: string;
    }>(`/campaigns/${campaignId}/exports`, { method: "POST" });
    return { ...result, url: absoluteFileUrl(result.url) };
  },
  uploadApprovedBatch(campaignId: string, offset: number, limit: number) {
    return request<{
      total: number;
      processed: number;
      uploaded: number;
      failed: number;
      errors: { masv: string; error: string }[];
      done: boolean;
    }>(`/campaigns/${campaignId}/exports/upload-approved`, json("POST", { offset, limit }));
  },
  uploadLocalPhoto(masv: string, file: File) {
    const form = new FormData();
    form.append("file", file);
    return request<{ masv: string; ok: boolean; status: number; message?: string }>(
      `/graduation-photos/upload-local?masv=${encodeURIComponent(masv)}`,
      { method: "POST", body: form },
    );
  },
  async createGraduationExport(campaignId: string) {
    const result = await request<{
      files: number;
      students: number;
      sourcePhotos: number;
      generatedImages: number;
      approvedImages: number;
      failedJobs: number;
      resumableJobs: number;
      packageErrors: number;
      size: number;
      fileName: string;
      url: string;
    }>(`/campaigns/${campaignId}/exports/graduation`, { method: "POST" });
    return { ...result, url: absoluteFileUrl(result.url) };
  },
};
