import { describe, expect, it } from "vitest";
import { createCaptchaChallenge, verifyCaptchaChallenge } from "@/lib/captcha";
import { formatIDR } from "@/lib/format";
import { MAX_FILE_SIZE_BYTES, documentFileSchema } from "@/lib/validators/file";

describe("Milestone 0 Core Utilities", () => {
  it("membuat dan memverifikasi captcha challenge dengan tepat", () => {
    const challenge = createCaptchaChallenge();
    expect(challenge.token).toContain(".");
    expect(challenge.svg).toContain("<svg");
    expect(verifyCaptchaChallenge(challenge.token, "WRONG1")).toBe(false);
    expect(verifyCaptchaChallenge("tampered.token", "ABCDEF")).toBe(false);
  });

  it("menegakkan batas maksimal upload file 5 MB sesuai parameter sistem", () => {
    expect(MAX_FILE_SIZE_BYTES).toBe(5 * 1024 * 1024);

    const validPdf = new File([new Uint8Array(1024)], "akta.pdf", {
      type: "application/pdf",
    });
    expect(documentFileSchema.safeParse(validPdf).success).toBe(true);

    const oversizedPdf = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "besar.pdf", {
      type: "application/pdf",
    });
    expect(documentFileSchema.safeParse(oversizedPdf).success).toBe(false);

    const wrongMime = new File([new Uint8Array(512)], "script.exe", {
      type: "application/x-msdownload",
    });
    expect(documentFileSchema.safeParse(wrongMime).success).toBe(false);
  });

  it("memformat nominal Rupiah dengan benar", () => {
    const formatted = formatIDR(1250000);
    expect(formatted).toContain("1.250.000");
  });
});
