import { NextResponse } from "next/server";
import { createCaptchaChallenge } from "@/lib/captcha";

export const dynamic = "force-dynamic";

export async function GET() {
  const challenge = createCaptchaChallenge();
  return NextResponse.json(
    {
      token: challenge.token,
      svg: challenge.svg,
      expiresAt: challenge.expiresAt,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
