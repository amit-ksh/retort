import { handleAuth } from "@workos-inc/authkit-nextjs";
import { NextResponse } from "next/server";

export const GET = handleAuth({
  returnPathname: "/app",
  onError: ({ request }) => NextResponse.redirect(new URL("/sign-in/problem", request.url)),
});
