import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { Contacts } from "./pages/Contacts";
import { ContactProfile } from "./pages/ContactProfile";
import { Lists } from "./pages/Lists";
import { Fundraising } from "./pages/Fundraising";
import { Events } from "./pages/Events";
import { EventDetail } from "./pages/EventDetail";
import { Store } from "./pages/Store";
import { Volunteers } from "./pages/Volunteers";
import { Comms } from "./pages/Comms";
import { AskAI } from "./pages/AskAI";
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
          <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
          <Route path="/contacts" element={<RequireAuth><Contacts /></RequireAuth>} />
          <Route path="/contacts/:id" element={<RequireAuth><ContactProfile /></RequireAuth>} />
          <Route path="/lists" element={<RequireAuth><Lists /></RequireAuth>} />
          <Route path="/fundraising" element={<RequireAuth><Fundraising /></RequireAuth>} />
          <Route path="/events" element={<RequireAuth><Events /></RequireAuth>} />
          <Route path="/events/:id" element={<RequireAuth><EventDetail /></RequireAuth>} />
          <Route path="/store" element={<RequireAuth><Store /></RequireAuth>} />
          <Route path="/volunteers" element={<RequireAuth><Volunteers /></RequireAuth>} />
          <Route path="/comms" element={<RequireAuth><Comms /></RequireAuth>} />
          <Route path="/ask-ai" element={<RequireAuth><AskAI /></RequireAuth>} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
