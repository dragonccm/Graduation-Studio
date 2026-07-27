import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { IS_PUBLIC_KEY } from "./auth.decorators";
import { AuthService } from "./auth.service";
import type { AuthUser } from "./auth.types";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();
    if (!this.auth.enabled) {
      request.user = { sub: "local", email: "local@system", name: "Quản trị cục bộ", role: "ADMIN", sessionVersion: 0 };
      return true;
    }
    const [type, token] = request.headers.authorization?.split(" ") ?? [];
    if (type !== "Bearer" || !token) throw new UnauthorizedException("Hãy đăng nhập để tiếp tục.");
    try {
      const payload = await this.jwt.verifyAsync<AuthUser>(token);
      const user = await this.auth.validateSession(payload);
      if (!user) throw new UnauthorizedException("Tài khoản đã bị khóa.");
      request.user = user;
      return true;
    } catch (reason) {
      if (reason instanceof UnauthorizedException) throw reason;
      throw new UnauthorizedException("Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.");
    }
  }
}
