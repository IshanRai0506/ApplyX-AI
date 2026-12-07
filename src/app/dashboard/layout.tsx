import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth";
import { DashboardShell } from "@/components/dashboard/sidebar";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePageUser();

  return <DashboardShell userEmail={user.email}>{children}</DashboardShell>;
}
