import { Global, Module } from '@nestjs/common';
import { RbacService } from './rbac.service.js';
import { RolesService } from './roles.service.js';
import { RolesController } from './roles.controller.js';

@Global()
@Module({ providers: [RbacService, RolesService], controllers: [RolesController], exports: [RbacService] })
export class RbacModule {}
