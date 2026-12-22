import type { AuthResponseData } from "@/lib/api/types";
import { useAuthStore } from "@/stores/auth.store";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5001/api/v1"
).replace(/\/+$/, "");

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ path: string; message: string }>;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    details?: Array<{ path: string; message: string }>
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        useAuthStore.getState().clearSession();
        return null;
      }

      const json = (await response.json()) as {
        success: boolean;
        data?: AuthResponseData;
      };

      if (!json.success || !json.data?.accessToken) {
        useAuthStore.getState().clearSession();
        return null;
      }

      useAuthStore.getState().setSession({
        accessToken: json.data.accessToken,
        user: json.data.user,
        tenant: json.data.tenant,
      });

      return json.data.accessToken;
    } catch {
      useAuthStore.getState().clearSession();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export interface ApiFetchOptions extends RequestInit {
  skipAuth?: boolean;
  skipAuthRefresh?: boolean;
  bearerToken?: string;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const {
    skipAuth = false,
    skipAuthRefresh = false,
    bearerToken,
    headers: customHeaders,
    ...fetchOptions
  } = options;

  const makeRequest = async (tokenOverride?: string | null) => {
    const headers = new Headers(customHeaders);
    if (
      fetchOptions.body !== undefined &&
      !headers.has("Content-Type") &&
      typeof fetchOptions.body === "string"
    ) {
      headers.set("Content-Type", "application/json");
    }

    const token =
      bearerToken ??
      (skipAuth ? null : tokenOverride ?? useAuthStore.getState().accessToken);

    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    return fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      credentials: "include",
      headers,
    });
  };

  let response = await makeRequest();

  if (
    response.status === 401 &&
    !skipAuth &&
    !skipAuthRefresh &&
    !bearerToken &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/register") &&
    !path.startsWith("/auth/refresh")
  ) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      response = await makeRequest(nextToken);
    }
  }

  let body: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    body = await response.json();
  }

  if (!response.ok) {
    const errObj =
      body && typeof body === "object" && "error" in body
        ? (body as {
            error?: {
              code?: string;
              message?: string;
              details?: Array<{ path: string; message: string }>;
            };
          }).error
        : undefined;

    throw new ApiClientError(
      errObj?.message || `Request failed with status ${response.status}.`,
      response.status,
      errObj?.code || "API_ERROR",
      errObj?.details
    );
  }

  const typed = body as { success: boolean; data: T };
  return (typed && "data" in typed ? typed.data : (body as T));
}
