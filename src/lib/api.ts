export type Course = { id:string; title:string };
export type SourceVersion = {
  uploadId:string; sourceId:string; filename:string; version:number; status:string;
  createdAt?:string; courseIds:string[]; stage?:string; progress?:number; error?:string; chunkCount?:number;
};

export const BASE_URL = import.meta.env.VITE_PORTFOLIO === "true" ? "" : (import.meta.env.VITE_API_URL ?? "");

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem("authToken");
  const { headers: optHeaders, ...restOptions } = options ?? {};
  const res = await fetch(`${BASE_URL}${path}`, {
    ...restOptions,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...optHeaders,
    },
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  }

  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: { id: string; email: string } }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  uploadFile: async (file: File, sourceId?: string): Promise<{ uploadId: string; sourceId:string; status:string; reused?:boolean }> => {
  const token = localStorage.getItem("authToken");
  const formData = new FormData();
  formData.append("file", file);
  if (sourceId) formData.append("sourceId",sourceId);

  const response = await fetch(`${BASE_URL}/api/upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Upload failed");
  }
  return data as { uploadId: string; sourceId:string; status:string; reused?:boolean };
},

  signup: (email: string, password: string) =>
    request<{ id: string; email: string; createdAt: string }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  me: () =>
    request<{ userId: string }>("/api/me"),

  forgotPassword: (email: string) =>
    request<{ message: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  resetPassword: (token: string, newPassword: string) =>
    request<{ message: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),
  extractText: (uploadId: string) =>
    request<{text:string}>("/api/extract", { method: "POST", body: JSON.stringify({ uploadId }) }),

  submitYoutubeUrl: (youtubeUrl: string, sourceId?:string) =>
    request<{ uploadId: string; sourceId:string; status:string; reused?:boolean }>("/api/youtube", { method: "POST", body: JSON.stringify({ youtubeUrl,sourceId }) }),

  createJob: (uploadId: string, mode: string, language: string, length: string, voice?: string, key?: string, signal?: AbortSignal) =>
    request<{ jobId: string; status: string }>("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ uploadId, mode, language, length, voice }),
      headers: key ? { "Idempotency-Key": key } : {}, signal,
    }),
  getJobStatus: (jobId: string, signal?: AbortSignal) =>
    request<{ jobId: string; status: string; stage?: string; progress?: number; errorMessage: string | null; transcript: string | null; audioUrl: string | null }>(`/api/jobs/${jobId}/status`, { signal }),
  courses: () => request<{courses:Course[]}>("/api/courses"),
  sources: () => request<{sources:SourceVersion[]}>("/api/sources"),
  saveCourse: (title:string,id?:string) => request<Course>("/api/courses"+(id?"/"+id:""),{
    method:id?"PATCH":"POST",body:JSON.stringify({title})}),
  archive: (kind:"courses"|"sources",id:string) => request("/api/"+kind+"/"+id,{method:"DELETE"}),
  associate: (course:string,source:string,add:boolean) =>
    request("/api/courses/"+course+"/sources/"+source,{method:add?"PUT":"DELETE"}),
  indexSource: (uploadId:string) => request("/api/sources/versions/"+uploadId+"/retry",{method:"POST"}),
  getHistory: () => request<{ history: Array<{ jobId: string; uploadId?:string; filename: string; createdAt: string; audioUrl: string | null }> }>("/api/history"),
  getProfile: () => request<{ generationCount: number; freeLimit: number }>("/api/profile"),
};
