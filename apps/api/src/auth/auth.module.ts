import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { MfaService } from './mfa.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

@Module({
  imports: [JwtModule.register({})], // secrets are passed per call; no defaults to misuse
  controllers: [AuthController],
  providers: [AuthService, TokenService, MfaService, PasswordService],
  exports: [TokenService, PasswordService],
})
export class AuthModule {}
