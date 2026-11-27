/** First-admin onboarding (FR-003a): create the first workspace, then invite, then done. */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

export const ONBOARDING_STEPS = ["workspace", "invite", "done"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

type OnboardingResponse = InferResponseType<typeof api.api.onboarding.$get, 200>;

export const onboardingQuery = queryOptions({
  queryKey: ["onboarding"],
  queryFn: () => unwrap<OnboardingResponse>(api.api.onboarding.$get()),
  // The stepper reads its starting step once, so never start it from a cached result.
  gcTime: 0,
  refetchOnMount: "always",
});

/** The first step not yet done, in onboarding order; "done" when every step is. */
export function firstOpenStep(steps: OnboardingResponse["steps"]): OnboardingStep {
  const done = new Set(steps.filter((s) => s.done).map((s) => s.id));
  return ONBOARDING_STEPS.find((step) => step === "done" || !done.has(step)) ?? "done";
}

/** The step after `step`; "done" stays "done". */
export function nextStep(step: OnboardingStep): OnboardingStep {
  const i = ONBOARDING_STEPS.indexOf(step);
  return ONBOARDING_STEPS[Math.min(i + 1, ONBOARDING_STEPS.length - 1)] ?? "done";
}
