import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public } from '../../common/auth/decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { AuthService } from './auth.service.js';
import { OtpService } from './otp.service.js';
import { LoginDto, PinLoginDto, RefreshDto, RegisterDto, SendOtpDto, TokensResponse, VerifyOtpDto } from './auth.dto.js';

const STRICT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
  ) {}

  @Public() @Throttle(STRICT) @Post('otp/send') @HttpCode(200)
  sendOtp(@Body() dto: SendOtpDto) {
    return this.otp.send(dto.target, dto.purpose);
  }

  @Public() @Throttle(STRICT) @Post('otp/verify') @HttpCode(200)
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.otp.verify(dto.target, dto.purpose, dto.code);
  }

  @Public() @Throttle(STRICT) @Post('register')
  register(@Body() dto: RegisterDto): Promise<TokensResponse> {
    return this.auth.register(dto);
  }

  @Public() @Throttle(STRICT) @Post('login') @HttpCode(200)
  login(@Body() dto: LoginDto): Promise<TokensResponse> {
    return this.auth.login(dto);
  }

  /** Kasir masuk di perangkat terdaftar memakai PIN. Dibatasi ketat: PIN pendek. */
  @Public() @Throttle(STRICT) @Post('pin-login') @HttpCode(200)
  pinLogin(@Body() dto: PinLoginDto): Promise<TokensResponse> {
    return this.auth.pinLogin(dto);
  }

  @Public() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('refresh') @HttpCode(200)
  refresh(@Body() dto: RefreshDto): Promise<TokensResponse> {
    return this.auth.refresh(dto.refreshToken);
  }

  @Public() @Post('logout') @HttpCode(200)
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @ApiBearerAuth() @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.userId);
  }
}
