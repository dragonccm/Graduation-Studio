import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  X,
  RotateCcw,
  RotateCw,
  FlipHorizontal,
  FlipVertical,
  Scissors,
  Check,
  RefreshCw,
  Sliders,
  Maximize2,
  Crop,
  Sparkles,
  User,
  GraduationCap,
  Paintbrush,
  Eraser,
  Undo2,
  Redo2,
  Save,
  Info,
  Eye,
} from "lucide-react";
import { MaterialButton } from "./MaterialButton";
import { api } from "../services/apiClient";

export type ImageEditorModalProps = {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Active chosen photo URL (AI outfit or Original) to be cropped & re-processed */
  originalUrl: string;
  /** Original raw student upload URL (if available) */
  sourceUrl?: string;
  /** Transparent PNG cutout result URL */
  cutoutUrl?: string | null;
  generationId?: string;
  assetId?: string;
  reviewId?: string;
  onSaved?: () => void;
};

export function ImageEditorModal({
  isOpen,
  onClose,
  title,
  subtitle,
  originalUrl,
  sourceUrl,
  cutoutUrl: initialCutoutUrl,
  generationId,
  assetId,
  reviewId,
  onSaved,
}: ImageEditorModalProps) {
  // Navigation tabs
  const [activeTab, setActiveTab] = useState<"crop" | "brush" | "preview">("crop");

  // Which photo source to edit: "active" (official slide photo) vs "source" (raw uploaded photo)
  const [selectedSource, setSelectedSource] = useState<"active" | "source">("active");

  // Determine if the active photo is AI outfit or Original photo
  const isAiOutfit = !!(generationId && originalUrl && !originalUrl.includes("raw") && !originalUrl.includes("uploads/"));

  // Current live cutout URL
  const [currentCutoutUrl, setCurrentCutoutUrl] = useState<string | null>(initialCutoutUrl || null);

  // Transformation states
  const [rotation, setRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);

  // Crop states (percentages 0..100 relative to actual image)
  const [crop, setCrop] = useState<{ left: number; top: number; width: number; height: number }>({
    left: 2,
    top: 2,
    width: 96,
    height: 96,
  });
  const [aspectRatio, setAspectRatio] = useState<"free" | "3:4" | "1:1">("3:4");

  // AI Cutout tuning parameters
  const [model, setModel] = useState<string>("isnet-general-use");
  const [threshold, setThreshold] = useState<number>(20);
  const [cleanArea, setCleanArea] = useState<number>(0.03);
  const [trimShadow, setTrimShadow] = useState<boolean>(true);

  // Status & loading states
  const [processing, setProcessing] = useState<boolean>(false);
  const [approving, setApproving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");

  // -------------------------------------------------------------
  // BRUSH / MASK REFINEMENT STATES
  // -------------------------------------------------------------
  const [brushMode, setBrushMode] = useState<"restore" | "erase">("restore");
  const [brushSize, setBrushSize] = useState<number>(24);
  const [bgPreviewType, setBgPreviewType] = useState<"checker" | "black" | "white" | "slide">("checker");
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number; visible: boolean }>({ x: 0, y: 0, visible: false });

  // Canvas Refs
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceImageRef = useRef<HTMLImageElement | null>(null);
  const isPaintingRef = useRef<boolean>(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const redoStackRef = useRef<ImageData[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Crop Dragging Refs
  const imgWrapperRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const isDraggingRef = useRef<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; crop: typeof crop }>({
    x: 0,
    y: 0,
    crop: { left: 2, top: 2, width: 96, height: 96 },
  });

  const photoToCrop =
    selectedSource === "source" && sourceUrl ? sourceUrl : originalUrl;

  useEffect(() => {
    if (isOpen) {
      setCurrentCutoutUrl(initialCutoutUrl || null);
      setSelectedSource("active");
      setActiveTab("crop");
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      setCrop({ left: 2, top: 2, width: 96, height: 96 });
      setProcessing(false);
      setApproving(false);
      setStatusMessage("");
      undoStackRef.current = [];
      redoStackRef.current = [];
      setCanUndo(false);
      setCanRedo(false);
    }
  }, [isOpen, initialCutoutUrl, originalUrl]);

  // Load Source Image and Cutout into Canvas when entering Brush Tab
  useEffect(() => {
    if (!isOpen || activeTab !== "brush") return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    setStatusMessage("Đang chuẩn bị ảnh để chỉnh sửa cọ vẽ...");
    const srcImg = new Image();
    srcImg.crossOrigin = "anonymous";
    srcImg.src = photoToCrop;

    srcImg.onload = () => {
      sourceImageRef.current = srcImg;
      canvas.width = srcImg.naturalWidth;
      canvas.height = srcImg.naturalHeight;

      if (currentCutoutUrl) {
        const cutImg = new Image();
        cutImg.crossOrigin = "anonymous";
        cutImg.src = currentCutoutUrl;
        cutImg.onload = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(cutImg, 0, 0, canvas.width, canvas.height);
          // Save initial state to undo stack
          const initialData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          undoStackRef.current = [initialData];
          redoStackRef.current = [];
          setCanUndo(false);
          setCanRedo(false);
          setStatusMessage("✓ Sẵn sàng vẽ. Dùng 'Cọ Giữ lại' để phục hồi chi tiết, 'Cọ Xóa' để tẩy nền.");
        };
        cutImg.onerror = () => {
          ctx.drawImage(srcImg, 0, 0);
          undoStackRef.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
          setStatusMessage("✓ Đã nạp ảnh gốc. Bạn có thể dùng cọ xóa để tỉa nền.");
        };
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(srcImg, 0, 0);
        undoStackRef.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        setStatusMessage("✓ Đã nạp ảnh gốc. Bạn có thể dùng cọ xóa để tỉa nền.");
      }
    };
  }, [isOpen, activeTab, photoToCrop, currentCutoutUrl]);

  // Adjust crop to aspect ratio if selected
  const applyAspectRatio = useCallback((ratio: "free" | "3:4" | "1:1") => {
    setAspectRatio(ratio);
    if (ratio === "free") return;
    const r = ratio === "3:4" ? 3 / 4 : 1;
    setCrop((prev) => {
      let newW = prev.width;
      let newH = newW / r;
      if (prev.top + newH > 100) {
        newH = 100 - prev.top;
        newW = newH * r;
      }
      return { ...prev, width: Math.min(100, Math.max(10, newW)), height: Math.min(100, Math.max(10, newH)) };
    });
  }, []);

  const resetCrop = useCallback(() => {
    setCrop({ left: 0, top: 0, width: 100, height: 100 });
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
  }, []);

  // -------------------------------------------------------------
  // CANVAS BRUSH PAINTING LOGIC
  // -------------------------------------------------------------
  const paintBrushAt = (x: number, y: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !sourceImageRef.current) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const radius = brushSize;

    if (brushMode === "erase") {
      // Erase mode: destination-out makes pixels transparent
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // Restore mode: draw from source image with a circular clipping path
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(sourceImageRef.current, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  };

  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    isPaintingRef.current = true;
    const coords = getCanvasCoords(e);
    lastPointRef.current = coords;
    paintBrushAt(coords.x, coords.y);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = getCanvasCoords(e);
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      setCursorPos({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        visible: true,
      });
    }

    if (!isPaintingRef.current || !lastPointRef.current) return;

    // Interpolate strokes between last point and current point to prevent gaps
    const p1 = lastPointRef.current;
    const p2 = coords;
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const step = Math.max(2, brushSize / 4);
    const count = Math.ceil(dist / step);

    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const interpX = p1.x + (p2.x - p1.x) * t;
      const interpY = p1.y + (p2.y - p1.y) * t;
      paintBrushAt(interpX, interpY);
    }
    lastPointRef.current = coords;
  };

  const handleCanvasMouseUp = () => {
    if (!isPaintingRef.current) return;
    isPaintingRef.current = false;
    lastPointRef.current = null;

    // Save history snapshot for Undo
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const currentSnapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStackRef.current.push(currentSnapshot);
    if (undoStackRef.current.length > 25) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
    setCanUndo(undoStackRef.current.length > 1);
    setCanRedo(false);
  };

  const handleUndo = () => {
    if (undoStackRef.current.length <= 1) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const current = undoStackRef.current.pop();
    if (current) {
      redoStackRef.current.push(current);
    }
    const previous = undoStackRef.current[undoStackRef.current.length - 1];
    if (previous) {
      ctx.putImageData(previous, 0, 0);
    }
    setCanUndo(undoStackRef.current.length > 1);
    setCanRedo(redoStackRef.current.length > 0);
  };

  const handleRedo = () => {
    if (redoStackRef.current.length === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const next = redoStackRef.current.pop();
    if (next) {
      undoStackRef.current.push(next);
      ctx.putImageData(next, 0, 0);
    }
    setCanUndo(undoStackRef.current.length > 1);
    setCanRedo(redoStackRef.current.length > 0);
  };

  // Save Canvas Refined Cutout Directly
  const handleSaveDirectCutout = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setProcessing(true);
    setStatusMessage("Đang lưu trực tiếp file PNG tách nền đã chỉnh sửa...");
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const useSourceRaw = selectedSource === "source";

      let res: { success: boolean; cutoutUrl: string };
      if (!useSourceRaw && generationId) {
        res = await api.saveCutoutDirectly(generationId, dataUrl);
      } else if (assetId) {
        res = await api.saveSourceCutoutDirectly(assetId, dataUrl);
      } else if (generationId) {
        res = await api.saveCutoutDirectly(generationId, dataUrl);
      } else {
        throw new Error("Không tìm thấy ID ảnh để lưu.");
      }

      if (res.cutoutUrl) {
        setCurrentCutoutUrl(res.cutoutUrl);
      }
      setProcessing(false);
      setStatusMessage("✓ Đã lưu thành công nét cọ tách nền vào hệ thống!");
      setActiveTab("preview");
      if (onSaved) onSaved();
    } catch (err: any) {
      setProcessing(false);
      setStatusMessage(`Lỗi khi lưu: ${err.message || String(err)}`);
    }
  };

  // -------------------------------------------------------------
  // CROP DRAGGING LOGIC
  // -------------------------------------------------------------
  const handleMouseDown = (e: React.MouseEvent, handle: string) => {
    e.preventDefault();
    e.stopPropagation();
    isDraggingRef.current = handle;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      crop: { ...crop },
    };
  };

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDraggingRef.current || !imgWrapperRef.current) return;
      const rect = imgWrapperRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPercent = ((e.clientX - dragStartRef.current.x) / rect.width) * 100;
      const dyPercent = ((e.clientY - dragStartRef.current.y) / rect.height) * 100;

      const initial = dragStartRef.current.crop;
      let { left, top, width, height } = initial;
      const handle = isDraggingRef.current;

      if (handle === "move") {
        left = Math.max(0, Math.min(100 - width, initial.left + dxPercent));
        top = Math.max(0, Math.min(100 - height, initial.top + dyPercent));
      } else if (handle === "top-left") {
        const newLeft = Math.max(0, Math.min(initial.left + initial.width - 10, initial.left + dxPercent));
        const newTop = Math.max(0, Math.min(initial.top + initial.height - 10, initial.top + dyPercent));
        width = initial.width + (initial.left - newLeft);
        height = initial.height + (initial.top - newTop);
        left = newLeft;
        top = newTop;
      } else if (handle === "top-right") {
        const newTop = Math.max(0, Math.min(initial.top + initial.height - 10, initial.top + dyPercent));
        width = Math.max(10, Math.min(100 - initial.left, initial.width + dxPercent));
        height = initial.height + (initial.top - newTop);
        top = newTop;
      } else if (handle === "bottom-left") {
        const newLeft = Math.max(0, Math.min(initial.left + initial.width - 10, initial.left + dxPercent));
        width = initial.width + (initial.left - newLeft);
        height = Math.max(10, Math.min(100 - initial.top, initial.height + dyPercent));
        left = newLeft;
      } else if (handle === "bottom-right") {
        width = Math.max(10, Math.min(100 - initial.left, initial.width + dxPercent));
        height = Math.max(10, Math.min(100 - initial.top, initial.height + dyPercent));
      }

      setCrop({
        left: Math.max(0, Math.min(90, Math.round(left * 10) / 10)),
        top: Math.max(0, Math.min(90, Math.round(top * 10) / 10)),
        width: Math.max(10, Math.min(100 - left, Math.round(width * 10) / 10)),
        height: Math.max(10, Math.min(100 - top, Math.round(height * 10) / 10)),
      });
    },
    [],
  );

  const handleMouseUp = useCallback(() => {
    isDraggingRef.current = null;
  }, []);

  useEffect(() => {
    if (isOpen) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    }
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isOpen, handleMouseMove, handleMouseUp]);

  // Execute AI Re-Cutout Action
  const handleRecutout = async () => {
    setProcessing(true);
    setStatusMessage("Đang chạy mô hình AI tách nền...");
    try {
      const options = {
        model,
        threshold,
        cleanArea,
        trimShadow,
        rotation,
        flipHorizontal: flipH,
        flipVertical: flipV,
        crop: {
          left: crop.left / 100,
          top: crop.top / 100,
          width: crop.width / 100,
          height: crop.height / 100,
        },
      };

      const useSourceRaw = selectedSource === "source";

      if (!useSourceRaw && generationId) {
        await api.retryCutoutCustom(generationId, options);
      } else if (assetId) {
        await api.retrySourceCutout(assetId, options);
      } else if (generationId) {
        await api.retryCutoutCustom(generationId, options);
      } else {
        throw new Error("Không tìm thấy ID ảnh để tách nền.");
      }

      setStatusMessage("Tác vụ tách nền AI đang chạy trong hàng đợi...");
      let attempts = 0;
      const pollTimer = setInterval(async () => {
        attempts++;
        if (!useSourceRaw && generationId) {
          const res = await (api as any).getJob?.(generationId).catch(() => null);
          const newCutout = res?.cutoutOutput?.url || res?.output?.url;
          if (res?.status === "REVIEW_REQUIRED" || res?.status === "SUSPICIOUS" || res?.status === "APPROVED" || newCutout) {
            clearInterval(pollTimer);
            if (newCutout) setCurrentCutoutUrl(newCutout);
            setProcessing(false);
            setStatusMessage("✓ Đã cắt & tách nền AI thành công! Bạn có thể chuyển qua tab 'Cọ vẽ chỉ định' để tỉa thêm nếu cần.");
            setActiveTab("brush");
            if (onSaved) onSaved();
          }
        } else if (assetId) {
          clearInterval(pollTimer);
          setProcessing(false);
          setStatusMessage("✓ Đã gửi yêu cầu cắt & tách nền thành công!");
          if (onSaved) onSaved();
        }
        if (attempts > 15) {
          clearInterval(pollTimer);
          setProcessing(false);
          setStatusMessage("Tác vụ tách nền đã được đưa vào hàng đợi xử lý.");
        }
      }, 1500);
    } catch (err: any) {
      setProcessing(false);
      setStatusMessage(`Lỗi: ${err.message || String(err)}`);
    }
  };

  // Approve action
  const handleApprove = async () => {
    setApproving(true);
    try {
      if (reviewId) {
        await api.decideReview(reviewId, "APPROVED");
      }
      if (onSaved) onSaved();
      onClose();
    } catch (err: any) {
      setApproving(false);
      setStatusMessage(`Lỗi khi lưu duyệt: ${err.message || String(err)}`);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="image-modal-backdrop" onClick={onClose}>
      <div
        className="image-modal-container"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: "1350px", width: "96vw", height: "94vh", display: "flex", flexDirection: "column" }}
      >
        {/* Header with Prominent Role / Slide Identity Indicator */}
        <header className="image-modal-header" style={{ paddingBottom: "10px" }}>
          <div className="image-modal-title" style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Scissors size={20} style={{ color: "#38bdf8" }} />
              <h3 style={{ margin: 0, fontSize: "17px", color: "#f8fafc" }}>Studio Cắt & Tách Nền Chuẩn Slide</h3>
              <span style={{ fontSize: "13px", color: "#94a3b8" }}>
                {title} {subtitle ? `• ${subtitle}` : ""}
              </span>
            </div>

            {/* HIGH VISIBILITY NOTICE: Slide Handoff Official Destination */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "3px 10px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                marginTop: "4px",
                background:
                  selectedSource === "active"
                    ? isAiOutfit
                      ? "rgba(59, 130, 246, 0.18)"
                      : "rgba(16, 185, 129, 0.18)"
                    : "rgba(245, 158, 11, 0.18)",
                color:
                  selectedSource === "active"
                    ? isAiOutfit
                      ? "#93c5fd"
                      : "#6ee7b7"
                    : "#fcd34d",
                border: `1px solid ${
                  selectedSource === "active"
                    ? isAiOutfit
                      ? "rgba(59, 130, 246, 0.35)"
                      : "rgba(16, 185, 129, 0.35)"
                    : "rgba(245, 158, 11, 0.35)"
                }`,
              }}
            >
              <Info size={14} />
              <span>
                {selectedSource === "active"
                  ? isAiOutfit
                    ? "⭐ ĐANG SỬA: ẢNH LỄ PHỤC GHÉP AI (ẢNH CHÍNH THỨC DÙNG TRÊN SLIDE PPT)"
                    : "⭐ ĐANG SỬA: ẢNH GỐC SINH VIÊN (ẢNH CHÍNH THỨC DÙNG TRÊN SLIDE PPT)"
                  : "⚠️ ĐANG SỬA: ẢNH GỐC RAW BAN ĐẦU (Chuyển đổi nguồn để tạo tách nền mới)"}
              </span>
            </div>
          </div>

          <div className="image-modal-controls" style={{ alignItems: "center" }}>
            {sourceUrl && sourceUrl !== originalUrl && (
              <div className="image-modal-tabs" style={{ background: "rgba(255,255,255,0.06)", marginRight: "8px" }}>
                <button
                  type="button"
                  className={selectedSource === "active" ? "active" : ""}
                  onClick={() => setSelectedSource("active")}
                  title="Chỉnh sửa trên ảnh chính thức dùng trong Slide (Lễ phục AI)"
                >
                  <GraduationCap size={14} style={{ marginRight: 4 }} /> Ảnh Slide (Lễ phục)
                </button>
                <button
                  type="button"
                  className={selectedSource === "source" ? "active" : ""}
                  onClick={() => setSelectedSource("source")}
                  title="Chuyển sang sửa từ ảnh gốc ban đầu của sinh viên"
                >
                  <User size={14} style={{ marginRight: 4 }} /> Ảnh gốc SV
                </button>
              </div>
            )}

            {/* Mode Switcher Tabs */}
            <div className="image-modal-tabs">
              <button
                type="button"
                className={activeTab === "crop" ? "active" : ""}
                onClick={() => setActiveTab("crop")}
              >
                <Crop size={14} style={{ marginRight: 4 }} /> 1. Khung cắt & AI
              </button>
              <button
                type="button"
                className={activeTab === "brush" ? "active" : ""}
                onClick={() => setActiveTab("brush")}
                style={{ background: activeTab === "brush" ? "#0284c7" : undefined }}
              >
                <Paintbrush size={14} style={{ marginRight: 4 }} /> 2. Cọ vẽ chỉ định & Tỉa viền
              </button>
              <button
                type="button"
                className={activeTab === "preview" ? "active" : ""}
                onClick={() => setActiveTab("preview")}
              >
                <Maximize2 size={14} style={{ marginRight: 4 }} /> 3. Xem kết quả PNG
              </button>
            </div>

            <button type="button" className="image-modal-close" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </header>

        {/* Main Workspace Body */}
        <div style={{ flex: 1, display: "flex", overflow: "hidden", gap: "16px", padding: "14px" }}>
          {/* TAB 1: CROP & AI CUTOUT */}
          {activeTab === "crop" && (
            <>
              {/* Left Column: Interactive Image Cropper */}
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  background: "#0f172a",
                  borderRadius: "12px",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  padding: "14px",
                  position: "relative",
                  userSelect: "none",
                }}
              >
                {/* Canvas Controls Toolbar */}
                <div style={{ display: "flex", gap: "8px", marginBottom: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: "12px", color: "#94a3b8", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", marginRight: "4px" }}>
                    Tỷ lệ khung:
                  </span>
                  <div className="image-modal-tabs" style={{ padding: "2px" }}>
                    <button
                      type="button"
                      className={aspectRatio === "3:4" ? "active" : ""}
                      onClick={() => applyAspectRatio("3:4")}
                    >
                      3:4 (Lễ phục)
                    </button>
                    <button
                      type="button"
                      className={aspectRatio === "1:1" ? "active" : ""}
                      onClick={() => applyAspectRatio("1:1")}
                    >
                      1:1 (Vuông)
                    </button>
                    <button
                      type="button"
                      className={aspectRatio === "free" ? "active" : ""}
                      onClick={() => applyAspectRatio("free")}
                    >
                      Tự do
                    </button>
                  </div>

                  <div style={{ height: "18px", width: "1px", background: "rgba(255,255,255,0.15)", margin: "0 4px" }} />

                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
                    title="Xoay trái 90°"
                    style={{ fontSize: "12px", color: "#cbd5e1" }}
                  >
                    <RotateCcw size={14} /> Xoay trái
                  </button>
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    title="Xoay phải 90°"
                    style={{ fontSize: "12px", color: "#cbd5e1" }}
                  >
                    <RotateCw size={14} /> Xoay phải
                  </button>
                  <button
                    type="button"
                    className={`secondary-button compact-button ${flipH ? "active-accent" : ""}`}
                    onClick={() => setFlipH(!flipH)}
                    title="Lật ngang"
                    style={{ fontSize: "12px", color: "#cbd5e1" }}
                  >
                    <FlipHorizontal size={14} /> Lật ngang
                  </button>
                  <button
                    type="button"
                    className={`secondary-button compact-button ${flipV ? "active-accent" : ""}`}
                    onClick={() => setFlipV(!flipV)}
                    title="Lật dọc"
                    style={{ fontSize: "12px", color: "#cbd5e1" }}
                  >
                    <FlipVertical size={14} /> Lật dọc
                  </button>

                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={resetCrop}
                    title="Khôi phục toàn bộ khung cắt"
                    style={{ fontSize: "12px", color: "#f59e0b", marginLeft: "auto" }}
                  >
                    <RefreshCw size={13} /> Reset khung
                  </button>
                </div>

                {/* Crop Workspace Container */}
                <div
                  style={{
                    flex: 1,
                    position: "relative",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    background: "#030712",
                    borderRadius: "8px",
                    border: "1px solid rgba(255, 255, 255, 0.05)",
                    padding: "8px",
                  }}
                >
                  <div
                    ref={imgWrapperRef}
                    style={{
                      position: "relative",
                      display: "inline-block",
                      lineHeight: 0,
                      maxWidth: "100%",
                      maxHeight: "100%",
                    }}
                  >
                    <img
                      ref={imgRef}
                      src={photoToCrop}
                      alt="Ảnh cần cắt"
                      style={{
                        maxHeight: "calc(90vh - 250px)",
                        maxWidth: "100%",
                        objectFit: "contain",
                        display: "block",
                        transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
                        transition: "transform 0.15s ease",
                        pointerEvents: "none",
                      }}
                    />

                    {/* SVG Crop Bounding Box Overlay */}
                    <div
                      style={{
                        position: "absolute",
                        left: `${crop.left}%`,
                        top: `${crop.top}%`,
                        width: `${crop.width}%`,
                        height: `${crop.height}%`,
                        border: "2px solid #3b82f6",
                        boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.65)",
                        cursor: "move",
                        boxSizing: "border-box",
                        zIndex: 10,
                      }}
                      onMouseDown={(e) => handleMouseDown(e, "move")}
                    >
                      {/* Grid lines inside crop box */}
                      <div style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gridTemplateRows: "1fr 1fr 1fr", pointerEvents: "none" }}>
                        <div style={{ borderRight: "1px dashed rgba(255,255,255,0.35)", borderBottom: "1px dashed rgba(255,255,255,0.35)" }} />
                        <div style={{ borderRight: "1px dashed rgba(255,255,255,0.35)", borderBottom: "1px dashed rgba(255,255,255,0.35)" }} />
                        <div style={{ borderBottom: "1px dashed rgba(255,255,255,0.35)" }} />
                        <div style={{ borderRight: "1px dashed rgba(255,255,255,0.35)", borderBottom: "1px dashed rgba(255,255,255,0.35)" }} />
                        <div style={{ borderRight: "1px dashed rgba(255,255,255,0.35)", borderBottom: "1px dashed rgba(255,255,255,0.35)" }} />
                        <div style={{ borderBottom: "1px dashed rgba(255,255,255,0.35)" }} />
                      </div>

                      {/* Drag Handles */}
                      <div
                        style={{ position: "absolute", top: "-6px", left: "-6px", width: "12px", height: "12px", background: "#3b82f6", borderRadius: "50%", cursor: "nwse-resize", boxShadow: "0 0 6px rgba(0,0,0,0.5)" }}
                        onMouseDown={(e) => handleMouseDown(e, "top-left")}
                      />
                      <div
                        style={{ position: "absolute", top: "-6px", right: "-6px", width: "12px", height: "12px", background: "#3b82f6", borderRadius: "50%", cursor: "nesw-resize", boxShadow: "0 0 6px rgba(0,0,0,0.5)" }}
                        onMouseDown={(e) => handleMouseDown(e, "top-right")}
                      />
                      <div
                        style={{ position: "absolute", bottom: "-6px", left: "-6px", width: "12px", height: "12px", background: "#3b82f6", borderRadius: "50%", cursor: "nesw-resize", boxShadow: "0 0 6px rgba(0,0,0,0.5)" }}
                        onMouseDown={(e) => handleMouseDown(e, "bottom-left")}
                      />
                      <div
                        style={{ position: "absolute", bottom: "-6px", right: "-6px", width: "12px", height: "12px", background: "#3b82f6", borderRadius: "50%", cursor: "nwse-resize", boxShadow: "0 0 6px rgba(0,0,0,0.5)" }}
                        onMouseDown={(e) => handleMouseDown(e, "bottom-right")}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: "10px", fontSize: "12px", color: "#64748b", display: "flex", justifyContent: "space-between" }}>
                  <span>🎯 Khung cắt: <strong>{crop.width}% x {crop.height}%</strong></span>
                  <span>Bước tiếp theo: Bấm <strong>"Cắt & Tách nền AI"</strong> hoặc chuyển qua tab <strong>"2. Cọ vẽ chỉ định"</strong></span>
                </div>
              </div>

              {/* Right Column: AI Tuning Parameters */}
              <div
                style={{
                  width: "330px",
                  background: "#0f172a",
                  borderRadius: "12px",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  padding: "18px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "18px",
                  overflowY: "auto",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "10px" }}>
                  <Sliders size={18} style={{ color: "#38bdf8" }} />
                  <h4 style={{ margin: 0, fontSize: "15px", color: "#f8fafc", fontWeight: 700 }}>Thông số Tách nền AI</h4>
                </div>

                {/* Model AI Select */}
                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Model AI Tách Nền:
                  </label>
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      background: "#1e293b",
                      color: "#f8fafc",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "8px",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  >
                    <option value="isnet-general-use">IS-Net (Khuyên dùng - Lễ phục)</option>
                    <option value="u2net">U2Net (Tổng quát)</option>
                    <option value="modnet-photographic">MODNet (Chân dung tóc mỏng)</option>
                  </select>
                </div>

                {/* Threshold Slider */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#cbd5e1", marginBottom: "6px" }}>
                    <span>Ngưỡng mờ viền (Threshold):</span>
                    <strong style={{ color: "#38bdf8" }}>{threshold}</strong>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    style={{ width: "100%", accentColor: "#38bdf8" }}
                  />
                </div>

                {/* Clean Area Slider */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#cbd5e1", marginBottom: "6px" }}>
                    <span>Lọc hạt nhiễu (Clean Area):</span>
                    <strong style={{ color: "#38bdf8" }}>{Math.round(cleanArea * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="0.2"
                    step="0.01"
                    value={cleanArea}
                    onChange={(e) => setCleanArea(Number(e.target.value))}
                    style={{ width: "100%", accentColor: "#38bdf8" }}
                  />
                </div>

                {/* Trim Shadow Checkbox */}
                <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px", background: "rgba(255,255,255,0.03)", borderRadius: "8px" }}>
                  <input
                    type="checkbox"
                    id="trimShadow"
                    checked={trimShadow}
                    onChange={(e) => setTrimShadow(e.target.checked)}
                    style={{ width: "16px", height: "16px", accentColor: "#38bdf8" }}
                  />
                  <label htmlFor="trimShadow" style={{ fontSize: "13px", color: "#cbd5e1", cursor: "pointer" }}>
                    Khử bóng mờ chân áo (Trim Shadow)
                  </label>
                </div>

                {/* Status message */}
                {statusMessage && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      fontSize: "12px",
                      background: statusMessage.startsWith("Lỗi") ? "rgba(239, 68, 68, 0.15)" : "rgba(56, 189, 248, 0.15)",
                      color: statusMessage.startsWith("Lỗi") ? "#fca5a5" : "#7dd3fc",
                      border: `1px solid ${statusMessage.startsWith("Lỗi") ? "rgba(239, 68, 68, 0.3)" : "rgba(56, 189, 248, 0.3)"}`,
                    }}
                  >
                    {statusMessage}
                  </div>
                )}

                {/* Actions Footer */}
                <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <MaterialButton
                    variant="filled"
                    disabled={processing}
                    onClick={handleRecutout}
                    style={{ width: "100%", justifyContent: "center", padding: "12px", fontSize: "14px", fontWeight: 700 }}
                  >
                    <Scissors size={16} style={{ marginRight: 6 }} />
                    {processing ? "Đang xử lý..." : "Cắt & Tách nền AI"}
                  </MaterialButton>

                  <MaterialButton
                    variant="tonal"
                    onClick={() => setActiveTab("brush")}
                    style={{ width: "100%", justifyContent: "center", padding: "10px", fontSize: "13px", background: "#0369a1", color: "#fff" }}
                  >
                    <Paintbrush size={15} style={{ marginRight: 6 }} />
                    Chỉ định cọ vẽ thủ công
                  </MaterialButton>

                  {reviewId && (
                    <MaterialButton
                      variant="tonal"
                      disabled={approving || processing}
                      onClick={handleApprove}
                      style={{ width: "100%", justifyContent: "center", padding: "10px", fontSize: "13px", background: "#15803d", color: "#fff" }}
                    >
                      <Check size={16} style={{ marginRight: 6 }} />
                      {approving ? "Đang lưu..." : "Duyệt ảnh này"}
                    </MaterialButton>
                  )}
                </div>
              </div>
            </>
          )}

          {/* TAB 2: INTERACTIVE BRUSH & REFINEMENT STUDIO */}
          {activeTab === "brush" && (
            <>
              {/* Left Column: Interactive Painting Canvas */}
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  background: "#0f172a",
                  borderRadius: "12px",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  padding: "14px",
                  position: "relative",
                  userSelect: "none",
                }}
              >
                {/* Brush Toolbar */}
                <div style={{ display: "flex", gap: "8px", marginBottom: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  <div className="image-modal-tabs" style={{ padding: "2px" }}>
                    <button
                      type="button"
                      className={brushMode === "restore" ? "active" : ""}
                      onClick={() => setBrushMode("restore")}
                      style={{
                        background: brushMode === "restore" ? "#16a34a" : undefined,
                        color: "#fff",
                        fontWeight: 600,
                      }}
                      title="Dùng chuột tô vào các phần bị AI xóa nhầm để giữ lại (Ví dụ: tua rua mũ, nơ áo, ngón tay)"
                    >
                      <Paintbrush size={14} style={{ marginRight: 4 }} /> 🟢 Cọ Giữ Lại (Khôi phục)
                    </button>
                    <button
                      type="button"
                      className={brushMode === "erase" ? "active" : ""}
                      onClick={() => setBrushMode("erase")}
                      style={{
                        background: brushMode === "erase" ? "#dc2626" : undefined,
                        color: "#fff",
                        fontWeight: 600,
                      }}
                      title="Dùng chuột tô vào các vùng nền thừa để tẩy thành trong suốt"
                    >
                      <Eraser size={14} style={{ marginRight: 4 }} /> 🔴 Cọ Xóa Bỏ (Tẩy nền)
                    </button>
                  </div>

                  <div style={{ height: "18px", width: "1px", background: "rgba(255,255,255,0.15)", margin: "0 4px" }} />

                  {/* Brush Size Slider */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", background: "rgba(255,255,255,0.05)", padding: "4px 10px", borderRadius: "8px" }}>
                    <span style={{ fontSize: "12px", color: "#cbd5e1" }}>Cỡ cọ:</span>
                    <input
                      type="range"
                      min="4"
                      max="100"
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      style={{ width: "90px", accentColor: brushMode === "restore" ? "#22c55e" : "#ef4444" }}
                    />
                    <strong style={{ fontSize: "12px", color: "#38bdf8", minWidth: "30px" }}>{brushSize}px</strong>
                  </div>

                  <button
                    type="button"
                    className="secondary-button compact-button"
                    disabled={!canUndo}
                    onClick={handleUndo}
                    title="Hoàn tác nét vẽ (Undo)"
                    style={{ fontSize: "12px", color: canUndo ? "#cbd5e1" : "#475569" }}
                  >
                    <Undo2 size={14} /> Hoàn tác
                  </button>
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    disabled={!canRedo}
                    onClick={handleRedo}
                    title="Làm lại nét vẽ (Redo)"
                    style={{ fontSize: "12px", color: canRedo ? "#cbd5e1" : "#475569" }}
                  >
                    <Redo2 size={14} /> Làm lại
                  </button>

                  {/* Background Preview Mode Toggle */}
                  <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "4px" }}>
                    <span style={{ fontSize: "11px", color: "#94a3b8" }}>Xem trên nền:</span>
                    <div className="image-modal-tabs" style={{ padding: "2px" }}>
                      <button
                        type="button"
                        className={bgPreviewType === "checker" ? "active" : ""}
                        onClick={() => setBgPreviewType("checker")}
                        title="Nền caro trong suốt"
                      >
                        Caro
                      </button>
                      <button
                        type="button"
                        className={bgPreviewType === "black" ? "active" : ""}
                        onClick={() => setBgPreviewType("black")}
                        title="Nền đen"
                      >
                        Đen
                      </button>
                      <button
                        type="button"
                        className={bgPreviewType === "white" ? "active" : ""}
                        onClick={() => setBgPreviewType("white")}
                        title="Nền trắng"
                      >
                        Trắng
                      </button>
                    </div>
                  </div>
                </div>

                {/* Canvas Painting Stage */}
                <div
                  style={{
                    flex: 1,
                    position: "relative",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    background:
                      bgPreviewType === "checker"
                        ? "transparent"
                        : bgPreviewType === "black"
                          ? "#000000"
                          : bgPreviewType === "white"
                            ? "#ffffff"
                            : "#0f172a",
                    borderRadius: "8px",
                    border: "1px solid rgba(255, 255, 255, 0.05)",
                    padding: "8px",
                  }}
                  className={bgPreviewType === "checker" ? "cutout-checker" : ""}
                >
                  <canvas
                    ref={canvasRef}
                    onMouseDown={handleCanvasMouseDown}
                    onMouseMove={handleCanvasMouseMove}
                    onMouseUp={handleCanvasMouseUp}
                    onMouseLeave={() => {
                      handleCanvasMouseUp();
                      setCursorPos((prev) => ({ ...prev, visible: false }));
                    }}
                    style={{
                      maxHeight: "calc(90vh - 250px)",
                      maxWidth: "100%",
                      objectFit: "contain",
                      display: "block",
                      cursor: "crosshair",
                      boxShadow: "0 10px 25px -5px rgba(0,0,0,0.5)",
                    }}
                  />
                </div>

                <div style={{ marginTop: "10px", fontSize: "12px", color: "#64748b", display: "flex", justifyContent: "space-between" }}>
                  <span>
                    💡 <strong>Hướng dẫn:</strong> Chọn <strong>🟢 Cọ Giữ Lại</strong> để tô phục hồi sợi tua rua mũ / áo bị AI lẹm; Chọn <strong>🔴 Cọ Xóa Bỏ</strong> để tẩy vết nền thừa.
                  </span>
                  <span>Vẽ trực tiếp bằng chuột trên ảnh</span>
                </div>
              </div>

              {/* Right Column: Brush Actions & Save */}
              <div
                style={{
                  width: "330px",
                  background: "#0f172a",
                  borderRadius: "12px",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  padding: "18px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "18px",
                  overflowY: "auto",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "10px" }}>
                  <Paintbrush size={18} style={{ color: "#38bdf8" }} />
                  <h4 style={{ margin: 0, fontSize: "15px", color: "#f8fafc", fontWeight: 700 }}>Chỉ định & Tỉa viền Cọ</h4>
                </div>

                <div style={{ background: "rgba(255,255,255,0.03)", padding: "12px", borderRadius: "8px", fontSize: "13px", color: "#cbd5e1", lineHeight: 1.5 }}>
                  <p style={{ margin: "0 0 8px 0", fontWeight: 600, color: "#f8fafc" }}>Cách thức hoạt động:</p>
                  <ul style={{ margin: 0, paddingLeft: "18px" }}>
                    <li>
                      <strong style={{ color: "#4ade80" }}>🟢 Giữ lại:</strong> Lấy lại các chi tiết gốc từ ảnh thật khi AI lỡ tay cắt mất.
                    </li>
                    <li style={{ marginTop: "6px" }}>
                      <strong style={{ color: "#f87171" }}>🔴 Xóa bỏ:</strong> Xóa sạch bóng mờ hoặc viền phông nền còn sót.
                    </li>
                  </ul>
                </div>

                {/* Status message */}
                {statusMessage && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      fontSize: "12px",
                      background: statusMessage.startsWith("Lỗi") ? "rgba(239, 68, 68, 0.15)" : "rgba(56, 189, 248, 0.15)",
                      color: statusMessage.startsWith("Lỗi") ? "#fca5a5" : "#7dd3fc",
                      border: `1px solid ${statusMessage.startsWith("Lỗi") ? "rgba(239, 68, 68, 0.3)" : "rgba(56, 189, 248, 0.3)"}`,
                    }}
                  >
                    {statusMessage}
                  </div>
                )}

                {/* Actions Footer */}
                <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <MaterialButton
                    variant="filled"
                    disabled={processing}
                    onClick={handleSaveDirectCutout}
                    style={{
                      width: "100%",
                      justifyContent: "center",
                      padding: "13px",
                      fontSize: "14px",
                      fontWeight: 700,
                      background: "#0284c7",
                    }}
                  >
                    <Save size={16} style={{ marginRight: 6 }} />
                    {processing ? "Đang lưu ảnh..." : "💾 Lưu kết quả cọ vẽ ngay"}
                  </MaterialButton>

                  <MaterialButton
                    variant="tonal"
                    onClick={() => setActiveTab("crop")}
                    style={{ width: "100%", justifyContent: "center", padding: "10px", fontSize: "13px" }}
                  >
                    <Crop size={15} style={{ marginRight: 6 }} /> Quay lại chỉnh khung cắt
                  </MaterialButton>

                  {reviewId && (
                    <MaterialButton
                      variant="tonal"
                      disabled={approving || processing}
                      onClick={handleApprove}
                      style={{ width: "100%", justifyContent: "center", padding: "10px", fontSize: "13px", background: "#15803d", color: "#fff" }}
                    >
                      <Check size={16} style={{ marginRight: 6 }} />
                      {approving ? "Đang lưu..." : "Duyệt ảnh này"}
                    </MaterialButton>
                  )}
                </div>
              </div>
            </>
          )}

          {/* TAB 3: PREVIEW PNG CUTOUT RESULT */}
          {activeTab === "preview" && (
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                background: "#030712",
                borderRadius: "12px",
                padding: "20px",
                position: "relative",
              }}
            >
              {currentCutoutUrl ? (
                <div
                  className="cutout-checker"
                  style={{
                    maxHeight: "100%",
                    maxWidth: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "20px",
                    borderRadius: "12px",
                    boxShadow: "0 10px 25px -5px rgba(0,0,0,0.5)",
                  }}
                >
                  <img
                    src={currentCutoutUrl}
                    alt="Kết quả PNG Tách Nền"
                    style={{ maxHeight: "calc(90vh - 220px)", maxWidth: "100%", objectFit: "contain" }}
                  />
                </div>
              ) : (
                <div style={{ textAlign: "center", color: "#64748b" }}>
                  <Scissors size={48} style={{ opacity: 0.5, marginBottom: "12px" }} />
                  <p>Chưa có file PNG tách nền. Hãy chuyển qua tab "Khung cắt & AI" hoặc "Cọ vẽ chỉ định" để tạo.</p>
                </div>
              )}

              <div style={{ position: "absolute", bottom: "20px", right: "20px", display: "flex", gap: "10px" }}>
                <MaterialButton variant="tonal" onClick={() => setActiveTab("brush")}>
                  <Paintbrush size={15} style={{ marginRight: 6 }} /> Tỉa viền bằng cọ vẽ
                </MaterialButton>
                <MaterialButton variant="tonal" onClick={() => setActiveTab("crop")}>
                  <Crop size={15} style={{ marginRight: 6 }} /> Chỉnh lại khung cắt
                </MaterialButton>
                {reviewId && (
                  <MaterialButton
                    variant="filled"
                    disabled={approving}
                    onClick={handleApprove}
                    style={{ background: "#15803d" }}
                  >
                    <Check size={16} style={{ marginRight: 6 }} />
                    Duyệt ảnh đạt chuẩn
                  </MaterialButton>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
