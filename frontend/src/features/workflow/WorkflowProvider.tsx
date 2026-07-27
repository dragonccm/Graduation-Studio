import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api } from "../../services/apiClient";
import type { BatchRecord, CampaignDraft, StudentRecord } from "./types";

export type WorkspaceKind = "banner" | "graduation";

type WorkflowValue = {
  campaign?: CampaignDraft;
  students: StudentRecord[];
  batches: BatchRecord[];
  approvedCount: number;
  selectedMajorKeys: string[];
  graduationScopeIds: string[];
  activeWorkspace: WorkspaceKind;
  workspaceCampaigns: Partial<Record<WorkspaceKind, CampaignDraft>>;
  restoringWorkspace: boolean;
  setCampaign: (campaign?: CampaignDraft) => void;
  setStudents: (students: StudentRecord[]) => void;
  setBatches: (batches: BatchRecord[]) => void;
  recordApproval: () => void;
  setSelectedMajorKeys: (keys: string[]) => void;
  setGraduationScopeIds: (ids: string[]) => void;
  openCampaign: (campaign: CampaignDraft, students: StudentRecord[], batches: BatchRecord[], approvedCount: number, workspace?: WorkspaceKind) => void;
  openWorkspace: (workspace: WorkspaceKind) => Promise<boolean>;
  startNewCampaign: (workspace?: WorkspaceKind) => void;
  clearBatches: () => void;
};

const WorkflowContext = createContext<WorkflowValue | null>(null);
function restore<T>(key: string, fallback: T): T {
  try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function storedCampaign(value?: CampaignDraft) {
  return value ? { ...value, template: undefined } : undefined;
}

export function WorkflowProvider({ children }: { children: ReactNode }) {
  const legacyCampaign = restore<CampaignDraft | undefined>("graduation.campaign", undefined);
  const [campaign, setCampaignState] = useState<CampaignDraft | undefined>(legacyCampaign);
  const [students, setStudents] = useState<StudentRecord[]>(() => restore("graduation.students", []));
  const [batches, setBatches] = useState<BatchRecord[]>(() => restore("graduation.batches", []));
  const [approvedCount, setApprovedCount] = useState(() => restore("graduation.approvedCount", 0));
  const [selectedMajorKeys, setSelectedMajorKeys] = useState<string[]>(() => restore("graduation.selectedMajorKeys", []));
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceKind>(() => restore("graduation.activeWorkspace", "banner"));
  const [workspaceCampaigns, setWorkspaceCampaigns] = useState<Partial<Record<WorkspaceKind, CampaignDraft>>>(() => restore("graduation.workspaceCampaigns", legacyCampaign ? { banner: storedCampaign(legacyCampaign) } : {}));
  const [scopeByCampaign, setScopeByCampaign] = useState<Record<string, string[]>>(() => restore("graduation.graduationScopes", {}));
  const [restoringWorkspace, setRestoringWorkspace] = useState(false);
  const graduationScopeIds = campaign?.id ? scopeByCampaign[campaign.id] ?? [] : [];

  useEffect(() => { window.localStorage.setItem("graduation.campaign", JSON.stringify(storedCampaign(campaign))); }, [campaign]);
  useEffect(() => { window.localStorage.setItem("graduation.students", JSON.stringify(students)); }, [students]);
  useEffect(() => { window.localStorage.setItem("graduation.batches", JSON.stringify(batches)); }, [batches]);
  useEffect(() => { window.localStorage.setItem("graduation.approvedCount", JSON.stringify(approvedCount)); }, [approvedCount]);
  useEffect(() => { window.localStorage.setItem("graduation.selectedMajorKeys", JSON.stringify(selectedMajorKeys)); }, [selectedMajorKeys]);
  useEffect(() => { window.localStorage.setItem("graduation.activeWorkspace", JSON.stringify(activeWorkspace)); }, [activeWorkspace]);
  useEffect(() => { window.localStorage.setItem("graduation.workspaceCampaigns", JSON.stringify(workspaceCampaigns)); }, [workspaceCampaigns]);
  useEffect(() => { window.localStorage.setItem("graduation.graduationScopes", JSON.stringify(scopeByCampaign)); }, [scopeByCampaign]);

  const setCampaign = (next?: CampaignDraft) => {
    setCampaignState(next);
    if (next) setWorkspaceCampaigns((current) => ({ ...current, [activeWorkspace]: storedCampaign(next) }));
  };
  const setGraduationScopeIds = (ids: string[]) => {
    if (!campaign?.id) return;
    setScopeByCampaign((current) => ({ ...current, [campaign.id!]: [...new Set(ids)] }));
  };
  const openCampaign = (selected: CampaignDraft, nextStudents: StudentRecord[], nextBatches: BatchRecord[], nextApproved: number, workspace: WorkspaceKind = "banner") => {
    setActiveWorkspace(workspace); setCampaignState(selected); setStudents(nextStudents); setBatches(nextBatches); setApprovedCount(nextApproved);
    setWorkspaceCampaigns((current) => ({ ...current, [workspace]: storedCampaign(selected) }));
    if (workspace === "graduation") setSelectedMajorKeys(restore(`graduation.selectedMajorKeys.${selected.id}`, [])); else setSelectedMajorKeys([]);
  };
  const openWorkspace = async (workspace: WorkspaceKind) => {
    const saved = workspaceCampaigns[workspace];
    setActiveWorkspace(workspace);
    if (!saved?.id) { setCampaignState(undefined); setStudents([]); setBatches([]); setApprovedCount(0); return false; }
    try {
      setRestoringWorkspace(true);
      const [detail, nextStudents, nextBatches] = await Promise.all([
        api.getCampaign(saved.id), api.listAllStudents(saved.id), workspace === "graduation" ? api.listOutfitBatches(saved.id) : api.listBatches(saved.id),
      ]);
      setCampaignState(detail); setStudents(nextStudents); setBatches(nextBatches);
      setApprovedCount(workspace === "banner" ? approvedCount : 0);
      setSelectedMajorKeys(workspace === "graduation" ? restore(`graduation.selectedMajorKeys.${saved.id}`, []) : []);
      return true;
    } catch {
      setWorkspaceCampaigns((current) => { const next = { ...current }; delete next[workspace]; return next; });
      setCampaignState(undefined); setStudents([]); setBatches([]); setApprovedCount(0); return false;
    } finally { setRestoringWorkspace(false); }
  };
  const startNewCampaign = (workspace: WorkspaceKind = activeWorkspace) => {
    setActiveWorkspace(workspace); setCampaignState(undefined); setStudents([]); setBatches([]); setApprovedCount(0); setSelectedMajorKeys([]);
  };
  const clearBatches = () => setBatches([]);
  const setMajors = (keys: string[]) => {
    setSelectedMajorKeys(keys);
    if (campaign?.id && activeWorkspace === "graduation") window.localStorage.setItem(`graduation.selectedMajorKeys.${campaign.id}`, JSON.stringify(keys));
  };

  return <WorkflowContext.Provider value={{ campaign, students, batches, approvedCount, selectedMajorKeys, graduationScopeIds, activeWorkspace, workspaceCampaigns, restoringWorkspace, setCampaign, setStudents, setBatches, recordApproval: () => setApprovedCount((count) => count + 1), setSelectedMajorKeys: setMajors, setGraduationScopeIds, openCampaign, openWorkspace, startNewCampaign, clearBatches }}>{children}</WorkflowContext.Provider>;
}
export function useWorkflow() { const value = useContext(WorkflowContext); if (!value) throw new Error("useWorkflow must be used inside WorkflowProvider"); return value; }
