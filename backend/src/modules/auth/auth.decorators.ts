import type { UserRole } from "@prisma/client";
import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "auth.isPublic";
export const ROLES_KEY = "auth.roles";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
