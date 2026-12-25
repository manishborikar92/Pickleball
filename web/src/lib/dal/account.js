import "server-only";
import { cookies } from "next/headers";

import { apiRequest } from "@/lib/dal/httpClient";
import { verifySession } from "@/lib/dal/session";

import { COOKIE_NAMES } from "@/config/auth.config";

export async function readAccount(path) {
  const session = await verifySession();
  if (!session) throw new Error("Authentication required");
  const store = await cookies();
  const { payload } = await apiRequest(`/api/v1/users/me/${path}`, {
    accessToken: store.get(COOKIE_NAMES.ACCESS_TOKEN)?.value,
    refreshToken: store.get(COOKIE_NAMES.REFRESH_TOKEN)?.value,
    retryOnUnauthorized: true,
  });
  return payload;
}
