/**
 * Permission catalogue. Every permission is `<module>.<action>`.
 * The catalogue is the single source of truth: the seed writes it to the `permissions`
 * table, the API guards check against it, and the admin UI renders role editors from it.
 */
export const PERMISSION_CATALOGUE = {
  dashboard: { label: 'Dashboard', actions: ['read'] },
  articles: {
    label: 'Articles',
    actions: ['read', 'read_own', 'create', 'update', 'update_own', 'delete', 'submit', 'review', 'approve', 'reject', 'publish', 'archive', 'correct'],
  },
  categories: { label: 'Categories & Subcategories', actions: ['read', 'create', 'update', 'delete'] },
  tags: { label: 'Tags', actions: ['read', 'create', 'update', 'delete'] },
  reporters: { label: 'Reporters', actions: ['read', 'create', 'update', 'delete'] },
  assignments: { label: 'Story assignments', actions: ['read', 'create', 'update', 'delete'] },
  liveblogs: { label: 'Live blogs', actions: ['read', 'create', 'update', 'publish'] },
  engagement: { label: 'Polls & reader comments', actions: ['read', 'manage', 'moderate'] },
  podcasts: { label: 'Podcasts', actions: ['read', 'create', 'update', 'publish'] },
  translations: { label: 'Website translations', actions: ['read', 'create', 'review', 'approve', 'publish'] },
  languages: { label: 'Website languages & translation models', actions: ['manage'] },
  users: { label: 'Users', actions: ['read', 'create', 'update', 'deactivate', 'reset_mfa'] },
  roles: { label: 'Roles & Permissions', actions: ['read', 'manage'] },
  media: { label: 'Media Library', actions: ['read', 'upload', 'update', 'delete'] },
  videos: { label: 'Videos & Shorts', actions: ['read', 'create', 'update', 'delete', 'publish'] },
  galleries: { label: 'Photo Galleries & Stories', actions: ['read', 'create', 'update', 'delete'] },
  homepage: { label: 'Homepage Curation', actions: ['manage'] },
  pages: { label: 'Static & Policy Pages', actions: ['read', 'update', 'publish'] },
  editions: { label: 'Editions', actions: ['read', 'create', 'update', 'delete'] },
  schedules: { label: 'Publication Schedules', actions: ['read', 'manage'] },
  issues: {
    label: 'Newspaper Issues',
    actions: ['read', 'create', 'update', 'submit', 'approve', 'publish', 'archive', 'export_proof', 'export_print'],
  },
  designer: { label: 'Newspaper Designer', actions: ['use', 'edit_protected_zones'] },
  templates: { label: 'Template & Design Library', actions: ['read', 'create', 'update', 'archive', 'approve'] },
  advertisers: { label: 'Advertisers', actions: ['read', 'create', 'update', 'delete'] },
  ad_bookings: { label: 'Advertisement Bookings', actions: ['read', 'create', 'update', 'cancel', 'approve_creative'] },
  ad_invoices: { label: 'Advertisement Invoices', actions: ['read', 'create', 'update', 'record_payment', 'void'] },
  careers: { label: 'Careers', actions: ['read', 'create', 'update', 'publish', 'close'] },
  applications: { label: 'Job Applications', actions: ['read', 'update_status', 'download_resume', 'delete'] },
  epaper: { label: 'E-paper Archive', actions: ['read', 'publish', 'replace', 'archive'] },
  compliance: { label: 'Compliance', actions: ['read', 'manage_rules', 'run', 'override'] },
  analytics: { label: 'Analytics', actions: ['read', 'export'] },
  notifications: { label: 'Notifications', actions: ['read', 'manage'] },
  settings: { label: 'Settings', actions: ['read', 'update_brand', 'update_publication', 'update_system'] },
  audit: { label: 'Audit Logs', actions: ['read'] },
  grievances: { label: 'Grievances', actions: ['read', 'respond'] },
} as const;

type Catalogue = typeof PERMISSION_CATALOGUE;
export type PermissionModule = keyof Catalogue;
export type Permission = {
  [M in PermissionModule]: `${M}.${Catalogue[M]['actions'][number]}`;
}[PermissionModule];

export const ALL_PERMISSIONS: Permission[] = (Object.keys(PERMISSION_CATALOGUE) as PermissionModule[]).flatMap(
  (m) => (PERMISSION_CATALOGUE[m].actions as readonly string[]).map((a) => `${m}.${a}` as Permission),
);

export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as string[]).includes(value);
}

/** Permissions that can bypass safety controls. Using them is always audit-logged. */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = [
  'roles.manage',
  'users.reset_mfa',
  'compliance.override',
  'designer.edit_protected_zones',
  'issues.export_print',
  'issues.publish',
  'epaper.replace',
  'settings.update_brand',
  'settings.update_publication',
  'settings.update_system',
  'ad_invoices.void',
  'applications.delete',
];
