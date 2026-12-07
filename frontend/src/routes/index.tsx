import { Navigate, Route, Routes } from "react-router-dom";

import { Layout } from "@/components/Layout";
import { PlaceholderPage } from "@/pages/PlaceholderPage";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route
          path="/"
          element={
            <PlaceholderPage
              title="Run launcher"
              description="Configure a simulated SynthGuard run or pick a preset."
              moduleTag="M0"
            />
          }
        />
        <Route
          path="/runs/:id"
          element={
            <PlaceholderPage
              title="Pipeline timeline"
              description="Live execution stages and CLI-style log output."
              moduleTag="M0"
            />
          }
        />
        <Route
          path="/runs/:id/data"
          element={
            <PlaceholderPage
              title="Data and splits"
              description="UNSW-NB15 rare-class partitions (D_G, D_S, sealed D_H) and IDS_TEST."
              moduleTag="M1"
            />
          }
        />
        <Route
          path="/runs/:id/release"
          element={
            <PlaceholderPage
              title="Generate, score, release"
              description="Slot-level acceptance, regeneration, drops, and what-if tau exploration."
              moduleTag="M2 / M3 / M4"
            />
          }
        />
        <Route
          path="/runs/:id/baselines"
          element={
            <PlaceholderPage
              title="Baselines"
              description="Matched-size uniform subsampling, noise control, and DP status."
              moduleTag="M5"
            />
          }
        />
        <Route
          path="/runs/:id/evaluation"
          element={
            <PlaceholderPage
              title="Audit and utility"
              description="Independent privacy audit on sealed D_H, IDS utility, and fidelity."
              moduleTag="M6 / M7"
              showLimits
            />
          }
        />
        <Route
          path="/runs/:id/scorecard"
          element={
            <PlaceholderPage
              title="Scorecard"
              description="Aggregated findings, limits statement, and report downloads."
              moduleTag="M8"
              showLimits
            />
          }
        />
        <Route
          path="/runs/:id/artifacts"
          element={
            <PlaceholderPage
              title="Artifact explorer"
              description="Run file tree, SHA-256 checksums, previews, and M0–M8 dataflow."
              moduleTag="M0–M8"
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
