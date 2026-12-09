import type { Project } from "./model";

export async function api<T>(action: string, project: Project, options?: RequestInit, query?: URLSearchParams): Promise<T> {
  const search = new URLSearchParams(query);
  search.set("project",project);
  const response = await fetch("/api/" + action + "?" + search.toString(), { cache:"no-store", ...options });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Unable to complete the request.");
  }
  return response.json();
}
export function saveFile(blob: Blob,name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;link.download = name;link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
export const requestJson = (body: unknown): RequestInit => ({ method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });

