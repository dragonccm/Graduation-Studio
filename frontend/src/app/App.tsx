import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { WorkflowProvider } from "../features/workflow/WorkflowProvider";
import { CampaignSetupPage } from "../pages/CampaignSetupPage";
import { StudentImportPage } from "../pages/StudentImportPage";
import { OutfitsPage } from "../pages/OutfitsPage";
import { PreflightPage } from "../pages/PreflightPage";
import { BatchesPage } from "../pages/BatchesPage";
import { ReviewPage } from "../pages/ReviewPage";
import { ExportPage } from "../pages/ExportPage";
import { DashboardPage } from "../pages/DashboardPage";
import { AuthProvider, useAuth } from "../features/auth/AuthProvider";
import { LoginPage } from "../pages/LoginPage";
import { AccountsPage } from "../pages/AccountsPage";
import { ProfilePage } from "../pages/ProfilePage";
import { GraduationTryOnPage } from "../pages/GraduationTryOnPage";

function AuthenticatedApp() {
  const { user, checking } = useAuth();
  if (checking) return <div className="app-loading"><span className="loading-dot" />Đang kiểm tra phiên đăng nhập...</div>;
  if (!user) return <LoginPage />;
  return (
    <BrowserRouter>
      <WorkflowProvider>
        <AppShell>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/campaign" element={<CampaignSetupPage />} />
            <Route path="/students" element={<StudentImportPage />} />
            <Route path="/outfits" element={<OutfitsPage />} />
            <Route path="/graduation-tryon" element={<GraduationTryOnPage />} />
            <Route path="/preflight" element={<PreflightPage />} />
            <Route path="/batches" element={<BatchesPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/export" element={<ExportPage />} />
            {user.role === "ADMIN" && <Route path="/accounts" element={<AccountsPage />} />}
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </WorkflowProvider>
    </BrowserRouter>
  );
}

export function App() {
  return <AuthProvider><AuthenticatedApp /></AuthProvider>;
}
