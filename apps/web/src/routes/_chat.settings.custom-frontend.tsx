import { createFileRoute } from "@tanstack/react-router";
import { CustomFrontendSettingsPanel } from "../components/settings/CustomFrontendSettingsPanel";

export const Route = createFileRoute("/_chat/settings/custom-frontend")({
  component: CustomFrontendSettingsPanel,
});
