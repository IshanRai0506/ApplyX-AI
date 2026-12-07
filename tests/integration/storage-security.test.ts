import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const userAEmail = process.env.TEST_USER_A_EMAIL;
const userAPassword = process.env.TEST_USER_A_PASSWORD;
const userBEmail = process.env.TEST_USER_B_EMAIL;
const userBPassword = process.env.TEST_USER_B_PASSWORD;

const canRunLiveStorageTests = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    userAEmail &&
    userAPassword &&
    userBEmail &&
    userBPassword
);

describe.skipIf(!canRunLiveStorageTests)(
  "Supabase Storage Private 'resumes' Bucket Security (Live Anon-Key Sessions)",
  () => {
    it("enforces strict per-user UUID folder isolation without service-role key", async () => {
      const clientA = createClient(supabaseUrl!, supabaseAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const clientB = createClient(supabaseUrl!, supabaseAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const authA = await clientA.auth.signInWithPassword({
        email: userAEmail!,
        password: userAPassword!,
      });
      expect(authA.error).toBeNull();
      const userAId = authA.data.user!.id;

      const authB = await clientB.auth.signInWithPassword({
        email: userBEmail!,
        password: userBPassword!,
      });
      expect(authB.error).toBeNull();
      const userBId = authB.data.user!.id;
      expect(userAId).not.toBe(userBId);

      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const pathA = `${userAId}/__storage_sec_test_${stamp}.pdf`;
      const pathB = `${userBId}/__storage_sec_test_${stamp}.pdf`;
      const testPdf = Buffer.from("%PDF-1.4\n% ApplyX Storage Security Test\n%%EOF");

      try {
        // 1. User A uploads temporary PDF into own UUID folder
        const upA = await clientA.storage.from("resumes").upload(pathA, testPdf, {
          contentType: "application/pdf",
          upsert: false,
        });
        expect(upA.error).toBeNull();

        // 2. User A can download and create signed URL for own object
        const dlA = await clientA.storage.from("resumes").download(pathA);
        expect(dlA.error).toBeNull();
        expect(dlA.data).not.toBeNull();

        const signedA = await clientA.storage.from("resumes").createSignedUrl(pathA, 60);
        expect(signedA.error).toBeNull();
        expect(signedA.data?.signedUrl).toBeTruthy();

        const signedFetch = await fetch(signedA.data!.signedUrl);
        expect(signedFetch.status).toBe(200);

        // 3. User B cannot list, download, update, create signed URL, or delete User A's object
        const listB = await clientB.storage.from("resumes").list(userAId);
        expect(listB.data ?? []).toHaveLength(0);

        const dlB = await clientB.storage.from("resumes").download(pathA);
        expect(dlB.error).not.toBeNull();

        const updB = await clientB.storage.from("resumes").update(pathA, testPdf, {
          contentType: "application/pdf",
        });
        expect(updB.error).not.toBeNull();

        const signedB = await clientB.storage.from("resumes").createSignedUrl(pathA, 60);
        expect(signedB.error).not.toBeNull();

        const delB = await clientB.storage.from("resumes").remove([pathA]);
        expect(delB.data ?? []).toHaveLength(0);

        // 4. User B cannot upload into User A's folder, but CAN upload into User B's own folder
        const crossUpB = await clientB.storage
          .from("resumes")
          .upload(`${userAId}/__spoof_${stamp}.pdf`, testPdf, { contentType: "application/pdf" });
        expect(crossUpB.error).not.toBeNull();

        const ownUpB = await clientB.storage.from("resumes").upload(pathB, testPdf, {
          contentType: "application/pdf",
          upsert: false,
        });
        expect(ownUpB.error).toBeNull();
      } finally {
        // Clean up only the temporary test objects created by this test
        await clientA.storage.from("resumes").remove([pathA]);
        await clientB.storage.from("resumes").remove([pathB]);
        await clientA.auth.signOut();
        await clientB.auth.signOut();
      }
    });
  }
);
