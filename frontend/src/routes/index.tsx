import { Navigate, Route, Routes } from "react-router-dom";

import { Layout } from "@/components/Layout";
import { ArtifactsPage } from "@/pages/ArtifactsPage";
import { BaselinesPage } from "@/pages/BaselinesPage";
import { DataSplitsPage } from "@/pages/DataSplitsPage";
import { EvaluationPage } from "@/pages/EvaluationPage";
import { LauncherPage } from "@/pages/LauncherPage";
import { ReleasePage } from "@/pages/ReleasePage";
import { ScorecardPage } from "@/pages/ScorecardPage";
import { TimelinePage } from "@/pages/TimelinePage";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<LauncherPage />} />
        <Route path="/runs/:id" element={<TimelinePage />} />
        <Route path="/runs/:id/data" element={<DataSplitsPage />} />
        <Route path="/runs/:id/release" element={<ReleasePage />} />
        <Route path="/runs/:id/baselines" element={<BaselinesPage />} />
        <Route path="/runs/:id/evaluation" element={<EvaluationPage />} />
        <Route path="/runs/:id/scorecard" element={<ScorecardPage />} />
        <Route path="/runs/:id/artifacts" element={<ArtifactsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
