import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Req } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { Public, Roles } from "./auth.decorators";
import { AuthService } from "./auth.service";
import type { AuthUser } from "./auth.types";
import { CreateUserDto } from "./dto/create-user.dto";
import { LoginDto } from "./dto/login.dto";
import { SetUserActiveDto } from "./dto/set-user-active.dto";
import { ChangePasswordDto } from "./dto/change-password.dto";

@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Get("config")
  config() {
    return { enabled: this.auth.enabled };
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Get("me")
  me(@Req() request: FastifyRequest & { user: AuthUser }) {
    return request.user;
  }

  @Get("users")
  @Roles(UserRole.ADMIN)
  users() {
    return this.auth.listUsers();
  }

  @Post("users")
  @Roles(UserRole.ADMIN)
  createUser(@Body() dto: CreateUserDto) {
    return this.auth.createUser(dto);
  }

  @Patch("users/:id/active")
  @Roles(UserRole.ADMIN)
  setActive(@Param("id") id: string, @Body() dto: SetUserActiveDto, @Req() request: FastifyRequest & { user: AuthUser }) {
    if (id === request.user.sub && !dto.active) throw new BadRequestException("Không thể tự khóa tài khoản đang đăng nhập.");
    return this.auth.setActive(id, dto.active);
  }

  @Patch("password")
  changePassword(@Body() dto: ChangePasswordDto, @Req() request: FastifyRequest & { user: AuthUser }) {
    return this.auth.changePassword(request.user.sub, dto.currentPassword, dto.newPassword);
  }
}
