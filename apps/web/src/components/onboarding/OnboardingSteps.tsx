/**
 * The onboarding stepper (FR-003a): "Create your first workspace", "Invite your colleagues",
 * then "You're all set." Each step can be skipped.
 */
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { nextStep, type OnboardingStep } from "../../lib/onboarding";
import { Button } from "../ui/button";
import { InviteStep } from "./InviteStep";
import { WorkspaceStep } from "./WorkspaceStep";

function DoneStep() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-ink">{t("onboarding.done")}</h1>
      <Button className="self-start" onClick={() => navigate({ to: "/" })}>
        {t("common.continue")}
      </Button>
    </div>
  );
}

export function OnboardingSteps({ initialStep }: { initialStep: OnboardingStep }) {
  const [step, setStep] = useState(initialStep);
  const [workspaceId, setWorkspaceId] = useState<string | undefined>();
  const advance = () => setStep(nextStep);

  if (step === "workspace") {
    return (
      <WorkspaceStep
        onNext={(created) => {
          setWorkspaceId(created);
          advance();
        }}
      />
    );
  }
  if (step === "invite") return <InviteStep workspaceId={workspaceId} onNext={advance} />;
  return <DoneStep />;
}
