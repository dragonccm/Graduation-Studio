import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Download, Wand2 } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { OutfitTable } from "../features/outfits/OutfitTable";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import {
  api,
  type OutfitOverview,
  type OutfitRole,
  type OutfitState,
  type OutfitStudent,
} from "../services/apiClient";

const PAGE_SIZE = 50;
type Filter = OutfitState | "all";

function message(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}

export function OutfitsPage() {
  const { campaign, selectedMajorKeys, setStudents } = useWorkflow();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<OutfitOverview | null>(null);
  const [items, setItems] = useState<OutfitStudent[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [exportingStandardized, setExportingStandardized] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [limitInput, setLimitInput] = useState("");
  const [processAll, setProcessAll] = useState(false);
  const [pendingPhotoIds, setPendingPhotoIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    if (!campaign?.id) return;
    const [nextOverview, list] = await Promise.all([
      api.outfitOverview(campaign.id),
      api.listOutfits(campaign.id, {
        page,
        pageSize: PAGE_SIZE,
        state: filter === "all" ? undefined : filter,
        search,
      }),
    ]);
    setOverview(nextOverview);
    setItems(list.items);
    setTotal(list.total);
  }, [campaign?.id, page, filter, search]);

  useEffect(() => {
    load().catch((reason) =>
      setError(message(reason, "Không tải được danh sách ảnh nguồn.")),
    );
  }, [load]);

  const run = async (action: () => Promise<string>) => {
    try {
      setBusy(true);
      setError("");
      setNotice(await action());
      await load();
    } catch (reason) {
      setError(message(reason, "Thao tác không thành công."));
    } finally {
      setBusy(false);
    }
  };

  const classify = () =>
    run(async () => {
      const result = await api.classifyOutfits(campaign!.id!);
      return `Đã nhận diện ${result.scanned.toLocaleString("vi-VN")} ảnh: gán nhãn được ${result.labelled}, chưa chắc ${result.undecided}, lỗi ${result.failed}. Nhãn này chỉ dùng để đối chiếu.`;
    });

  const label = async (photoId: string, role: OutfitRole) => {
    // Cập nhật lạc quan: chỉ đổi đúng ảnh vừa chọn, không gọi lại cả overview
    // và danh sách có URL ảnh ký sẵn sau mỗi click. Điều này loại bỏ cảm giác
    // lag khi gắn nhãn nhiều ảnh liên tiếp.
    setPendingPhotoIds((current) => new Set(current).add(photoId));
    setItems((current) =>
      current.map((student) => ({
        ...student,
        photos: student.photos.map((photo) =>
          photo.id === photoId
            ? { ...photo, role, classifiedBy: "operator", confidence: null }
            : photo,
        ),
      })),
    );
    try {
      await api.setOutfitLabel(photoId, role);
      setError("");
      setNotice("Đã cập nhật nhãn. Bạn có thể tiếp tục gắn nhãn ảnh khác ngay.");
    } catch (reason) {
      setError(message(reason, "Không cập nhật được loại áo."));
      // Nếu API từ chối, lấy lại trang hiện tại để hoàn nguyên nhãn lạc quan.
      void load();
    } finally {
      setPendingPhotoIds((current) => {
        const next = new Set(current);
        next.delete(photoId);
        return next;
      });
    }
  };

  const importForNormalisation = () =>
    run(async () => {
      if (!selectedMajorKeys.length)
        throw new Error("Hãy quay lại bước chọn ngành trước khi tải ảnh.");
      const limit = Number(limitInput);
      if (!processAll && (!Number.isInteger(limit) || limit < 1))
        throw new Error("Hãy chọn số sinh viên cần xử lý, hoặc bật xử lý tất cả.");
      const result = await api.importExternalStudents(campaign!.id!, {
        majors: selectedMajorKeys,
        limit: processAll ? undefined : limit,
      });
      setStudents(result.students);
      return `Đã tải ${result.photos.downloaded.toLocaleString("vi-VN")} ảnh của ${result.students.length.toLocaleString("vi-VN")} sinh viên về storage. Có thể chuyển thẳng sang kiểm tra và tạo banner.`;
    });

  const exportStandardizedData = async () => {
    try {
      setExportingStandardized(true);
      setError("");
      const result = await api.createStandardizedDataExport(campaign!.id!);
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.fileName;
      link.click();
    } catch (reason) {
      setError(message(reason, "Không xuất được dữ liệu đã chuẩn hóa."));
    } finally {
      setExportingStandardized(false);
    }
  };

  if (!campaign?.id)
    return (
      <section className="page-surface">
        <PageHeader
        eyebrow="BƯỚC 3"
        title="Chuẩn bị ảnh nguồn"
          description="Hãy chọn hoặc tạo một đợt tốt nghiệp trước."
        />
      </section>
    );

  return (
    <section className="page-surface">
      <PageHeader
        eyebrow="BƯỚC 3"
        title="Chuẩn bị ảnh nguồn sinh viên"
        description="Chọn đúng số sinh viên và tải ảnh gốc về storage. Banner được ghép trực tiếp từ ảnh gốc và ba ảnh mẫu của đợt; gắn nhãn loại áo chỉ là tùy chọn."
      />
      {overview && (
        <section className="normalisation-toolbar">
          <strong>{selectedMajorKeys.length ? `${selectedMajorKeys.length} ngành đã chọn` : "Chưa chọn ngành"}</strong>
          <label>
            Số sinh viên
            <input
              type="number"
              min={1}
              inputMode="numeric"
              value={limitInput}
              disabled={busy || processAll}
              placeholder="Ví dụ: 3"
              onChange={(event) => setLimitInput(event.target.value)}
            />
          </label>
          <label className="normalisation-all-toggle">
            <input
              type="checkbox"
              checked={processAll}
              disabled={busy}
              onChange={(event) => setProcessAll(event.target.checked)}
            />
            Xử lý tất cả
          </label>
          <button className="secondary-button" onClick={() => navigate("/students")}>Đổi ngành</button>
          <button
            className="primary-button"
            disabled={busy || !selectedMajorKeys.length || (!processAll && !limitInput.trim())}
            onClick={importForNormalisation}
          >
            <Download size={17} /> {busy ? "Đang tải..." : "Tải ảnh đã chọn"}
          </button>
          {overview.total > 0 && (
            <button
              className="secondary-button"
              disabled={busy || exportingStandardized}
              onClick={() => void exportStandardizedData()}
            >
              <Download size={17} /> {exportingStandardized ? "Đang xuất..." : "Xuất dữ liệu đã chuẩn hóa"}
            </button>
          )}
        </section>
      )}
      {overview && !overview.classifier.available && (
        <div className="progress-notice" role="status">
          Chưa cấu hình model nhận diện áo. Bạn vẫn có thể tạo banner trực tiếp vì
          hệ thống chỉ cần ảnh gốc; gắn nhãn thủ công bên dưới là tùy chọn để dễ đối chiếu.
        </div>
      )}
      {notice && (
        <div className="progress-notice" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {overview && overview.total > 0 && (
        <OutfitTable
          items={items}
          overview={overview}
          total={total}
          page={page}
          pageSize={PAGE_SIZE}
          filter={filter}
          search={searchInput}
          busy={busy}
          pendingPhotoIds={pendingPhotoIds}
          onFilter={(next) => {
            setFilter(next);
            setPage(1);
          }}
          onSearch={setSearchInput}
          onPage={setPage}
          onLabel={label}
        />
      )}
      {overview && overview.total > 0 && <footer className="form-actions">
        <button className="secondary-button" onClick={() => navigate("/students")}>
          ← Về danh sách sinh viên
        </button>
        <div className="action-note">
          {overview && overview.classifier.available && (
            <button
              className="secondary-button"
              disabled={busy || !overview.unlabelledPhotos}
              onClick={classify}
            >
              <Wand2 size={17} />
              {busy
                ? "Đang nhận diện..."
                : `Nhận diện ${overview.unlabelledPhotos} ảnh chưa rõ`}
            </button>
          )}
          <span>
            {overview
              ? `${overview.directReady.toLocaleString("vi-VN")} hồ sơ có ảnh gốc, sẵn sàng tạo banner trực tiếp`
              : "Đang tải..."}
          </span>
          <button
            className="primary-button"
            disabled={busy || !overview?.directReady}
            onClick={() => navigate("/preflight")}
          >
            Tạo banner trực tiếp <ArrowRight size={17} />
          </button>
        </div>
      </footer>}
    </section>
  );
}
