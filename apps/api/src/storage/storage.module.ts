import { Global, Module } from '@nestjs/common';
import { StorageService } from './storage.service.js';
import { VirusScanService } from '../common/virus-scan.service.js';
import { VirusSweepService } from '../common/virus-sweep.service.js';

/** Storage and virus scanning are available everywhere files are received. */
@Global()
@Module({ providers: [StorageService, VirusScanService, VirusSweepService], exports: [StorageService, VirusScanService, VirusSweepService] })
export class StorageModule {}
