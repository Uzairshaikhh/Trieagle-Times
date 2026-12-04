import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/dto/pagination.dto.js';

export class CreateUserDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() @MaxLength(254) email!: string;
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(2, 80) displayName!: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayUnique() @IsUUID('4', { each: true }) roleIds!: string[];
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) preferredLanguage?: 'en' | 'hi';
}

export class UpdateUserDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(2, 80) displayName?: string;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] }) @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']) status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayUnique() @IsUUID('4', { each: true }) roleIds?: string[];
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) preferredLanguage?: 'en' | 'hi';
}

export class UserQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['PENDING', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED']) status?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') roleId?: string;
}
