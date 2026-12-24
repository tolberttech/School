import "@fontsource-variable/schibsted-grotesk";
import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { ApiError } from "./api";
import App from "./App";
import { Toasts } from "./ui/kit";

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      networkMode: "always", // Show "no connection" instead of waiting silently.
      retry: (n, e) => n < 2 && e instanceof ApiError && (e.offline || e.status >= 500),
    },
  },
});

// After an update, a page opened earlier may ask for a file that has been replaced.
window.addEventListener("vite:preloadError", () => {
  if (navigator.onLine && !sessionStorage.getItem("reloaded")) { sessionStorage.setItem("reloaded", "1"); location.reload(); }
});

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}><BrowserRouter><App /><Toasts /></BrowserRouter></QueryClientProvider>,
);
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");
