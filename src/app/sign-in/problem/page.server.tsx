import type { Metadata } from "next";
import { Door } from "@/components/app/door";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Sign-in did not finish" };

export default function SignInProblem() {
  return (
    <Door title="Sign-in did not finish">
      <p>The link may have expired, or cookies may be blocked. Starting again usually fixes it.</p>
      <Button asChild size="lg" className="mt-7">
        {/* A plain link: prefetching this route would start a sign-in. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/sign-in">Try again</a>
      </Button>
    </Door>
  );
}
