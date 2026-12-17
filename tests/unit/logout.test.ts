import { describe, expect, it, vi } from "vitest";
import { performSignOut } from "@/lib/logout";

describe("Dashboard sign-out navigation helper", () => {
  it("awaits signOut and redirects once to /login on success", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const redirect = vi.fn();

    const result = await performSignOut(signOut, redirect);

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith("/login");
    expect(result).toEqual({ ok: true });
  });

  it("does not redirect when Supabase signOut returns an error", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: { message: "Network error" } });
    const redirect = vi.fn();

    const result = await performSignOut(signOut, redirect);

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Network error" });
  });

  it("does not redirect when signOut throws", async () => {
    const signOut = vi.fn().mockRejectedValue(new Error("Unexpected sign-out failure"));
    const redirect = vi.fn();

    const result = await performSignOut(signOut, redirect);

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Unexpected sign-out failure" });
  });
});
