import { request, authPost } from "../../shared/apiClient";

export const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export const authApi = {
  me: (signal) => request("/me", { signal }),
  signIn: (credential) => authPost("/auth/google", { credential }),
  signOut: () => authPost("/auth/logout", {}),
};
