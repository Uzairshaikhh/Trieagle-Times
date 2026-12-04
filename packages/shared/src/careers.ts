/**
 * Careers & recruitment constants shared by the API, website and admin.
 *
 * The privacy notice is VERSIONED: every application stores the version the applicant
 * agreed to. Change the version whenever the notice text changes. The text itself lives
 * in the website (CAREERS_NOTICE in apps/web/lib/careers.ts) and requires publisher/legal approval.
 */
export const CAREERS_NOTICE_VERSION = 'careers-notice-2026-11-draft';

export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE'] as const;
export type EmploymentTypeKey = (typeof EMPLOYMENT_TYPES)[number];

export const APPLICATION_STATUSES = ['RECEIVED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW', 'OFFERED', 'HIRED', 'REJECTED', 'WITHDRAWN'] as const;
export type ApplicationStatusKey = (typeof APPLICATION_STATUSES)[number];

/** Applications in these stages are not purged automatically even after the retention date. */
export const ACTIVE_APPLICATION_STATUSES: readonly ApplicationStatusKey[] = ['SHORTLISTED', 'INTERVIEW', 'OFFERED'];

export const DEFAULT_APPLICATION_RETENTION_MONTHS = 12;
export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
