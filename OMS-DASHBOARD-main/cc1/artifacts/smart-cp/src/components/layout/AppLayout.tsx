import { useState, useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { AUTH_SESSION_CHANGED_EVENT, getAuthSession, roleToNavigationRole, type NavigationRole } from "@/lib/auth";

function getCurrentNavigationRole(): NavigationRole {
  const session = getAuthSession();
  return session ? roleToNavigationRole(session.user.role) : "admin";
}

export function AppLayout({
  children,
  chatUnreadCount = 0,
  fullWidth = false,
}: {
  children: React.ReactNode;
  chatUnreadCount?: number;
  fullWidth?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem("sidebar-collapsed");
    return saved !== null ? saved === "true" : false;
  });
  const [role, setRole] = useState<NavigationRole>(getCurrentNavigationRole);

  useEffect(() => {
    const updateRole = () => setRole(getCurrentNavigationRole());
    updateRole();
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, updateRole);
    window.addEventListener("storage", updateRole);

    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, updateRole);
      window.removeEventListener("storage", updateRole);
    };
  }, []);

  const handleSetCollapsed = (value: boolean) => {
    setCollapsed(value);
    localStorage.setItem("sidebar-collapsed", String(value));
  };

  return (
    <div className="app-shell flex h-[100dvh] w-full min-w-0 overflow-hidden bg-background font-sans">
      <Sidebar collapsed={collapsed} setCollapsed={handleSetCollapsed} role={role} chatUnreadCount={chatUnreadCount} />
      <div className="app-main-shell flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar />
        <main className="app-main min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-5 lg:px-6">
          <div className={`${fullWidth ? "w-full" : "max-w-7xl mx-auto"} app-page-content min-h-full min-w-0 w-full animate-in fade-in slide-in-from-bottom-4 duration-500`}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
