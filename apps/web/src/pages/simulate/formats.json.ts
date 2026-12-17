import type { APIRoute } from "astro";
import { buildFormats } from "../../lib/studio-data";

export const GET: APIRoute = () =>
  new Response(JSON.stringify(buildFormats()), {
    headers: { "Content-Type": "application/json" },
  });
