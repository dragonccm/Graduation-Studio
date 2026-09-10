import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api } from "../../services/apiClient";
import type { BatchRecord, CampaignDraft, StudentRecord } from "./types";

type WorkflowValue = {
  campaign?: CampaignDraft;
  students: StudentRecord[];
  batches: BatchRecord[];
  approvedCount: number;
  selectedMajorKeys: string[];
  graduationScopeIds: string[];
  restoringWorkspace: boolean;
  setCampaign: (campaign?: CampaignDraft) => void;
  setStudents: (students: StudentRecord[]) => void;
  setBatches: (batches: BatchRecord[]) => void;
  recordApproval: () => void;
  setSelectedMajorKeys: (keys: string[]) => void;
  setGraduationScopeIds: (ids: string[]) => void;
  openCampaign: (campaign: CampaignDraft, students: StudentRecord[], batches: BatchRecord[], approvedCount: number) => void;
  restoreCampaign: () => Promise<boolean>;
  startNewCampaign: () => void;
  clearBatches: () => void;
};

const WorkflowContext = createContext<WorkflowValue | null>(null);
function restore<T>(key: string, fallback: T): T {
  try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function persist(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage is only a convenience cache. The API remains the source of
    // truth, so quota errors must never take down the React application.
  }
}
function storedCampaign(value?: CampaignDraft) {
  return value ? { ...value, template: undefined } : undefined;
}

export function WorkflowProvider({ children }: { children: ReactNode }) {
  const legacyCampaign = restore<CampaignDraft | undefined>("graduation.campaign", undefined);
  const workspaceLegacy = restore<Partial<Record<"banner" | "graduation", CampaignDraft>>>(
    "graduation.workspaceCampaigns",
    {},
  );
  const initialCampaign = legacyCampaign
    ?? workspaceLegacy.graduation
    ?? workspaceLegacy.banner;
  // Campaign trong localStorage chỉ là con trỏ tiện dụng. Phải xác nhận nó vẫn
  // tồn tại trong API trước khi dùng; đặc biệt quan trọng khi đổi sang database
  // mới vì ID cũ sẽ không còn hợp lệ.
  const [restoredCampaign] = useState<CampaignDraft | undefined>(initialCampaign);
  const [campaign, setCampaignState] = useState<CampaignDraft | undefined>(undefined);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>(() => restore("graduation.batches", []));
  const [approvedCount, setApprovedCount] = useState(() => restore("graduation.approvedCount", 0));
  const [selectedMajorKeys, setSelectedMajorKeys] = useState<string[]>(() =>
    restore(initialCampaign?.id ? `graduation.selectedMajorKeys.${initialCampaign.id}` : "graduation.selectedMajorKeys", []),
  );
  const [restoringWorkspace, setRestoringWorkspace] = useState(Boolean(restoredCampaign?.id));
  const graduationScopeIds = students
    .filter((student) => student.graduationAiSelected)
    .map((student) => student.id);

  useEffect(() => { persist("graduation.campaign", storedCampaign(campaign)); }, [campaign]);
  // Student lists can contain thousands of records and exceed browser quota.
  // They are always restored from the API when a campaign is opened.
  useEffect(() => { window.localStorage.removeItem("graduation.students"); }, []);
  useEffect(() => { persist("graduation.batches", batches); }, [batches]);
  useEffect(() => { persist("graduation.approvedCount", approvedCount); }, [approvedCount]);
  useEffect(() => { persist("graduation.selectedMajorKeys", selectedMajorKeys); }, [selectedMajorKeys]);
  useEffect(() => { persist("graduation.activeWorkspace", "graduation"); }, []);
  useEffect(() => {
    persist("graduation.workspaceCampaigns", { graduation: storedCampaign(campaign) });
  }, [campaign]);

  useEffect(() => {
    if (!restoredCampaign?.id) {
      setRestoringWorkspace(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [detail, nextStudents, nextBatches] = await Promise.all([
          api.getCampaign(restoredCampaign.id!),
          api.listAllStudents(restoredCampaign.id!),
          api.listOutfitBatches(restoredCampaign.id!),
        ]);
        if (cancelled) return;
        setCampaignState(detail);
        setStudents(nextStudents);
        setBatches(nextBatches);
        setSelectedMajorKeys(restore(`graduation.selectedMajorKeys.${detail.id}`, []));
      } catch {
        if (cancelled) return;
        // Database mới hoặc campaign đã bị xóa: bỏ con trỏ cũ để những trang
        // phía dưới không gọi lặp API bằng ID không tồn tại.
        window.localStorage.removeItem("graduation.campaign");
        window.localStorage.removeItem("graduation.workspaceCampaigns");
        setCampaignState(undefined);
        setStudents([]);
        setBatches([]);
        setApprovedCount(0);
      } finally {
        if (!cancelled) setRestoringWorkspace(false);
      }
    })();
    return () => { cancelled = true; };
  }, [restoredCampaign?.id]);

  const setCampaign = (next?: CampaignDraft) => setCampaignState(next);
  const setGraduationScopeIds = (_ids: string[]) => {
    // The server persists the AI scope on Student.graduationAiSelected.
    // Kept only for backward-compatible callers during the transition.
  };
  const openCampaign = (selected: CampaignDraft, nextStudents: StudentRecord[], nextBatches: BatchRecord[], nextApproved: number) => {
    setCampaignState(selected);
    setStudents(nextStudents);
    setBatches(nextBatches);
    setApprovedCount(nextApproved);
    setSelectedMajorKeys(restore(`graduation.selectedMajorKeys.${selected.id}`, []));
  };
  const restoreCampaign = async () => {
    if (!campaign?.id) return false;
    try {
      setRestoringWorkspace(true);
      const [detail, nextStudents, nextBatches] = await Promise.all([
        api.getCampaign(campaign.id),
        api.listAllStudents(campaign.id),
        api.listOutfitBatches(campaign.id),
      ]);
      setCampaignState(detail);
      setStudents(nextStudents);
      setBatches(nextBatches);
      setSelectedMajorKeys(restore(`graduation.selectedMajorKeys.${detail.id}`, []));
      return true;
    } catch {
      setCampaignState(undefined);
      setStudents([]);
      setBatches([]);
      setApprovedCount(0);
      return false;
    } finally {
      setRestoringWorkspace(false);
    }
  };
  const startNewCampaign = () => {
    setCampaignState(undefined);
    setStudents([]);
    setBatches([]);
    setApprovedCount(0);
    setSelectedMajorKeys([]);
  };
  const clearBatches = () => setBatches([]);
  const setMajors = (keys: string[]) => {
    setSelectedMajorKeys(keys);
    if (campaign?.id) {
      persist(`graduation.selectedMajorKeys.${campaign.id}`, keys);
    }
  };

  return (
    <WorkflowContext.Provider
      value={{
        campaign,
        students,
        batches,
        approvedCount,
        selectedMajorKeys,
        graduationScopeIds,
        restoringWorkspace,
        setCampaign,
        setStudents,
        setBatches,
        recordApproval: () => setApprovedCount((count) => count + 1),
        setSelectedMajorKeys: setMajors,
        setGraduationScopeIds,
        openCampaign,
        restoreCampaign,
        startNewCampaign,
        clearBatches,
      }}
    >
      {children}
    </WorkflowContext.Provider>
  );
}
export function useWorkflow() {
  const value = useContext(WorkflowContext);
  if (!value) throw new Error("useWorkflow must be used inside WorkflowProvider");
  return value;
}
