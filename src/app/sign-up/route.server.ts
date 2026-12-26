import { getSignUpUrl } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";
import { SIGN_IN } from "@/lib/auth";

export async function GET() {
  redirect(SIGN_IN ? await getSignUpUrl({ returnTo: "/app" }) : "/app");
}
