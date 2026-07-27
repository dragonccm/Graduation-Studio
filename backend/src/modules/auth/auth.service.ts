import { UserRole } from "@prisma/client";
import { ConflictException, Inject, Injectable, OnModuleInit, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { compare, hash } from "bcryptjs";
import { PrismaService } from "../../common/prisma.service";
import type { AuthUser } from "./auth.types";
import type { CreateUserDto } from "./dto/create-user.dto";

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly sessionCache = new Map<string, { expiresAt: number; user: AuthUser }>();
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    if (!this.enabled) return;
    const email = this.config.get<string>("BOOTSTRAP_ADMIN_EMAIL");
    const password = this.config.get<string>("BOOTSTRAP_ADMIN_PASSWORD");
    const name = this.config.get<string>("BOOTSTRAP_ADMIN_NAME", "Quản trị viên");
    if (!email || !password) throw new Error("AUTH_ENABLED=true nhưng thiếu BOOTSTRAP_ADMIN_EMAIL hoặc BOOTSTRAP_ADMIN_PASSWORD.");
    if (!(await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } }))) {
      await this.prisma.user.create({ data: { email: email.toLowerCase(), name, passwordHash: await hash(password, 12), role: UserRole.ADMIN } });
    }
  }

  get enabled() {
    // The local operations app is intentionally passwordless by default. A
    // deployment that needs account controls can opt in explicitly.
    return this.config.get<string>("AUTH_ENABLED", "false") === "true";
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user?.active || !(await compare(password, user.passwordHash))) throw new UnauthorizedException("Email hoặc mật khẩu không đúng.");
    const profile: AuthUser = { sub: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.updatedAt.getTime() };
    return { accessToken: await this.jwt.signAsync(profile), user: profile };
  }

  listUsers() {
    return this.prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, email: true, name: true, role: true, active: true, createdAt: true } });
  }

  async validateSession(payload: AuthUser) {
    const cached = this.sessionCache.get(payload.sub);
    if (cached && cached.expiresAt > Date.now()) return cached.user;
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, name: true, role: true, active: true, updatedAt: true } });
    if (!user?.active || payload.sessionVersion !== user.updatedAt.getTime()) return undefined;
    const profile: AuthUser = { sub: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.updatedAt.getTime() };
    this.sessionCache.set(user.id, { expiresAt: Date.now() + 60_000, user: profile });
    return profile;
  }

  async createUser(dto: CreateUserDto) {
    const email = dto.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException("Email này đã có tài khoản.");
    return this.prisma.user.create({ data: { email, name: dto.name, role: dto.role, passwordHash: await hash(dto.password, 12) }, select: { id: true, email: true, name: true, role: true, active: true, createdAt: true } });
  }

  setActive(id: string, active: boolean) {
    this.sessionCache.delete(id);
    return this.prisma.user.update({ where: { id }, data: { active }, select: { id: true, active: true } });
  }

  async changePassword(id: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || !(await compare(currentPassword, user.passwordHash))) throw new UnauthorizedException("Mật khẩu hiện tại không đúng.");
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await hash(newPassword, 12) } });
    this.sessionCache.delete(id);
    return { changed: true };
  }
}
