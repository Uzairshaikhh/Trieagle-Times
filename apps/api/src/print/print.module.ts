import { Module } from '@nestjs/common';
import { NewspapersModule } from '../newspapers/newspapers.module.js';
import { PrintController } from './print.controller.js';
import { PrintService } from './print.service.js';
import { IssueWorkflowService } from './issue-workflow.service.js';
import { ComplianceModule } from '../compliance/compliance.module.js';
import { HindiIssueService } from './hindi-issue.service.js';

@Module({ imports: [NewspapersModule, ComplianceModule], controllers: [PrintController], providers: [PrintService, IssueWorkflowService, HindiIssueService] })
export class PrintModule {}
