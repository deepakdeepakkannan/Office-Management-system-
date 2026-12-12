import type { UserRole } from "@workspace/db";

export function roleHasAccess(role: UserRole, allowedRoles: readonly UserRole[]): boolean {
  return (
    role === "SUPER_ADMIN" ||
    allowedRoles.includes(role) ||
    (role === "RESOURCE" && allowedRoles.includes("EMPLOYEE")) ||
    (role === "EMPLOYEE" && allowedRoles.includes("RESOURCE"))
  );
}

export function isAdminRole(role: UserRole): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}
