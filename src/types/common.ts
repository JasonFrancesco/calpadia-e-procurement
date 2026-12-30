export type UserRoleCode =
  | "SUPER_ADMIN"
  | "FINANCE_TEAM"
  | "FINANCE_HEAD"
  | "REQUESTOR"
  | "APPROVER"
  | "EPROC_TEAM"
  | "PROCUREMENT_OFFICER"
  | "HPS_QS"
  | "VENDOR";

export type AccountType = "INTERNAL" | "VENDOR";

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  accountType: AccountType;
  roles: UserRoleCode[];
  orgUnitName?: string;
}

export type ActionResult<T = void> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
