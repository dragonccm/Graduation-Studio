import type { UserRole } from "@prisma/client";

export type AuthUser = {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  sessionVersion: number;
};
