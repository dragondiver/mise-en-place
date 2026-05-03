import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const url = searchParams.get("url") ?? searchParams.get("text") ?? "";

  const isValidUrl = url.startsWith("http://") || url.startsWith("https://");
  if (!isValidUrl) {
    return NextResponse.redirect(new URL("/de/recipes", req.url));
  }

  const target = new URL("/de/recipes/import", req.url);
  target.searchParams.set("url", url);
  return NextResponse.redirect(target);
}
