import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Onboarding",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePageUser();
  return <>{children}</>;
}
