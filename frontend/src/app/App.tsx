import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { WorkflowProvider } from "../features/workflow/WorkflowProvider";
import { CampaignSetupPage } from "../pages/CampaignSetupPage";
import { ReviewPage } from "../pages/ReviewPage";
import { ExportPage } from "../pages/ExportPage";
import { DashboardPage } from "../pages/DashboardPage";
import { AuthProvider, useAuth } from "../features/auth/AuthProvider";
import { LoginPage } from "../pages/LoginPage";
import { AccountsPage } from "../pages/AccountsPage";
import { ProfilePage } from "../pages/ProfilePage";
import { GraduationTryOnPage } from "../pages/GraduationTryOnPage";
import { LedRepairPage } from "../pages/LedRepairPage";
import { CutoutReviewPage } from "../pages/CutoutReviewPage";
import { StudentLookupPage } from "../pages/StudentLookupPage";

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
            <Route path="/student-lookup" element={<StudentLookupPage />} />
            <Route path="/campaign" element={<CampaignSetupPage />} />
            <Route path="/graduation-tryon" element={<GraduationTryOnPage />} />
            <Route path="/led-repair" element={<LedRepairPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/cutout-review" element={<CutoutReviewPage />} />
            <Route path="/export" element={<ExportPage />} />
            {user.role === "ADMIN" && <Route path="/accounts" element={<AccountsPage />} />}
            <Route path="/profile" element={<ProfilePage />} />
            {/* Luồng banner đã gỡ — điều hướng về composer lễ phục. */}
            <Route path="/students" element={<Navigate to="/graduation-tryon" replace />} />
            <Route path="/outfits" element={<Navigate to="/graduation-tryon" replace />} />
            <Route path="/preflight" element={<Navigate to="/graduation-tryon" replace />} />
            <Route path="/batches" element={<Navigate to="/graduation-tryon" replace />} />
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
