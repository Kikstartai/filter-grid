import { NextResponse, type NextRequest } from "next/server";

import { getLanguage } from "@/core/localized/languages";
import { isPartName } from "@/lib/site";

export const config = {
  matcher: ["/localized/:lang", "/parts/:part"],
};

// A streamed page answers 200 before its notFound() runs, so an unknown segment is refused here.
export function proxy(request: NextRequest) {
  const [, section, segment] = request.nextUrl.pathname.split("/");
  const known =
    section === "localized"
      ? getLanguage(segment) !== null
      : isPartName(segment);
  if (known) {
    return NextResponse.next();
  }
  return NextResponse.rewrite(new URL("/not-found", request.url), {
    status: 404,
  });
}
