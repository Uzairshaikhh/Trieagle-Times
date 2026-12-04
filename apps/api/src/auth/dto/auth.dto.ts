import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength, MinLength, IsOptional, IsIn } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'editor@example.com' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  /** Which sign-in page was used. Super Admin accounts use the Super Admin panel; everyone else the Admin panel. */
  @ApiPropertyOptional({ enum: ['super-admin', 'admin'] })
  @IsOptional()
  @IsIn(['super-admin', 'admin'])
  panel?: 'super-admin' | 'admin';
}

export class MfaVerifyDto {
  @ApiProperty({ description: 'Challenge token returned by /auth/login when status is MFA_REQUIRED' })
  @IsString()
  @MinLength(10)
  @MaxLength(2048)
  challengeToken!: string;

  @ApiProperty({ description: '6-digit TOTP code or a recovery code (ABCDE-12345)' })
  @IsString()
  @Matches(/^(\d{6}|[A-Za-z0-9]{5}-[A-Za-z0-9]{5})$/)
  code!: string;
}

export class TotpCodeDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  @Matches(/^\d{6}$/)
  code!: string;
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @ApiProperty({ minLength: 12 }) @IsString() @MinLength(12) @MaxLength(128) newPassword!: string;
}
