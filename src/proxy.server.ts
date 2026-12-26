import { authkitProxy } from "@workos-inc/authkit-nextjs";
import { NextResponse } from "next/server";
import { SIGN_IN } from "@/lib/auth";

// Keeps the WorkOS session cookie fresh. It does not decide access: Convex
// checks the token on every query and mutation.
export default SIGN_IN ? authkitProxy() : () => NextResponse.next();

export const config = { matcher: ["/app/:path*", "/sign-in", "/sign-up"] };
