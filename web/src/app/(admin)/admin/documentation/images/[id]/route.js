import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { verifySession } from "@/lib/dal/session";
import { canAccessAdminPage } from "@/lib/rbac";
import { getGuide } from "@/lib/admin-documentation/guide";
import { screenshots } from "@/lib/admin-documentation/screenshots";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(_request, { params }) {
  const { id } = await params;
  const session = await verifySession();
  if (!session) return new Response(null, { status: 401, headers });
  if (session.role === "customer" || session.forcePasswordChange ||
      !canAccessAdminPage("/admin/documentation", session.permissions)) {
    return new Response(null, { status: 403, headers });
  }
  const image = screenshots.find(item => item.id === id);
  if (!image) return new Response(null, { status: 404, headers });
  const { article } = await getGuide(session);
  if (!article(image.topic)?.images.includes(image)) return new Response(null, { status: 404, headers });
  try {
    const bytes = await readFile(join(process.cwd(), "src/lib/admin-documentation/images", image.id + ".webp"));
    return new Response(bytes, { headers: { ...headers, "Content-Type": "image/webp" } });
  } catch (error) {
    return new Response(null, { status: error.code === "ENOENT" ? 404 : 503, headers });
  }
}
