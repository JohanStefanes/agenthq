import { NextResponse, type NextRequest } from "next/server";

// Shared password for Johan and Dion (browser Basic Auth prompt, any username).
export function proxy(req: NextRequest) {
  const expected = process.env.DASHBOARD_PASSWORD;
  const [scheme, encoded] = (req.headers.get("authorization") ?? "").split(" ");
  const password = scheme === "Basic" && encoded ? atob(encoded).split(":").slice(1).join(":") : "";
  if (expected && password === expected) return NextResponse.next();
  return new NextResponse("Password required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Agent Board"' },
  });
}
