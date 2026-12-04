import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { Login } from "./pages/Login";
import { Account } from "./pages/Account";
import { Events } from "./pages/Events";
import { EventDetail } from "./pages/EventDetail";
import { Family } from "./pages/Family";
import { PublicProfile } from "./pages/PublicProfile";
import { VerifyEmail, ForgotPassword, ResetPassword } from "./pages/AuthFlows";
import { token } from "./lib/api";

const queryClient = new QueryClient();

function RequireAuth({ children }: { children: React.ReactNode }) {
  return token.get() ? <>{children}</> : <Navigate to="/login" replace />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/verify" element={<VerifyEmail />} />
          <Route path="/forgot" element={<ForgotPassword />} />
          <Route path="/reset" element={<ResetPassword />} />
          <Route path="/u/:slug" element={<PublicProfile />} />
          <Route path="/events" element={<RequireAuth><Events /></RequireAuth>} />
          <Route path="/events/:id" element={<RequireAuth><EventDetail /></RequireAuth>} />
          <Route path="/family" element={<RequireAuth><Family /></RequireAuth>} />
          <Route path="/" element={<RequireAuth><Account /></RequireAuth>} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
