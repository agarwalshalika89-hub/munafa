import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** Metadata only. */
function log(event: string, data: Record<string, unknown> = {}) {
  console.info(JSON.stringify({ route: "/api/demo/reset", event, ...data }));
}

/**
 * Resets the demo vendor's data by calling the Supabase function reset_demo()
 * with the secret key. The browser can't call reset_demo() directly.
 */
export async function POST(request: Request) {
  // Stop other websites from resetting the demo from a visitor's browser.
  // Browsers set Sec-Fetch-Site themselves and pages can't change it. This
  // doesn't stop scripts; the demo is public and resetting it is harmless.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    log("rejected", { reason: "cross_site" });
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  const { error } = await supabaseAdmin().rpc("reset_demo");
  if (error) {
    log("db_error", { code: error.code });
    return NextResponse.json({ error: "Could not reset the demo." }, { status: 500 });
  }

  log("ok");
  return NextResponse.json({ reset: true });
}
