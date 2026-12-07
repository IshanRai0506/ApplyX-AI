import type { ApplicationStatus } from "@prisma/client";

const ALLOWED_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  DISCOVERED: ["SAVED", "INTERESTED", "PREPARING", "READY_TO_APPLY", "SUBMITTED", "WITHDRAWN"],
  SAVED: ["INTERESTED", "PREPARING", "READY_TO_APPLY", "SUBMITTED", "WITHDRAWN"],
  INTERESTED: ["SAVED", "PREPARING", "READY_TO_APPLY", "SUBMITTED", "WITHDRAWN"],
  PREPARING: ["READY_TO_APPLY", "AWAITING_SUBMISSION", "SUBMITTED", "WITHDRAWN"],
  READY_TO_APPLY: ["AUTOFILLED", "AWAITING_SUBMISSION", "SUBMITTED", "WITHDRAWN"],
  AUTOFILLED: ["AWAITING_SUBMISSION", "SUBMITTED", "WITHDRAWN"],
  AWAITING_SUBMISSION: ["SUBMITTED", "WITHDRAWN"],
  SUBMITTED: ["ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED", "WITHDRAWN"],
  ASSESSMENT: ["INTERVIEW", "OFFER", "REJECTED", "WITHDRAWN"],
  INTERVIEW: ["OFFER", "REJECTED", "WITHDRAWN"],
  OFFER: ["WITHDRAWN"],
  REJECTED: [],
  WITHDRAWN: ["SAVED"],
};

export function canTransitionStatus(
  from: ApplicationStatus,
  to: ApplicationStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function validateStatusTransition(input: {
  from: ApplicationStatus;
  to: ApplicationStatus;
  userConfirmed?: boolean;
}): { valid: boolean; error?: string } {
  if (!canTransitionStatus(input.from, input.to)) {
    return {
      valid: false,
      error: `Invalid status transition from ${input.from} to ${input.to}.`,
    };
  }

  if (input.to === "SUBMITTED" && !input.userConfirmed) {
    return {
      valid: false,
      error:
        "An application cannot be marked SUBMITTED without explicit user confirmation or a verified integration response.",
    };
  }

  return { valid: true };
}
