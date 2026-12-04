import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { AdminAccountsController, AdminAccountsService } from './admin-accounts.js';

@Module({ imports: [AuthModule], controllers: [UsersController, AdminAccountsController], providers: [UsersService, AdminAccountsService] })
export class UsersModule {}
