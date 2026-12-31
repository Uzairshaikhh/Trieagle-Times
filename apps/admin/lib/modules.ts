/**
 * Admin navigation. Each module declares the permission that reveals it and the phase in
 * which it is delivered. Modules not yet built are shown as disabled with their phase —
 * they never route to placeholder screens.
 */
export interface AdminModule {
  label: string;
  href: string;
  permission: string;
  phase: number;
  group: 'Overview' | 'Editorial' | 'Newspaper' | 'Commercial' | 'People' | 'Governance';
}

export const CURRENT_PHASE = 8;

export const ADMIN_MODULES: AdminModule[] = [
  { label: 'Platform control', href: '/super-admin/dashboard', permission: 'roles.manage', phase: 1, group: 'Overview' },
  { label: 'Dashboard', href: '/', permission: 'dashboard.read', phase: 1, group: 'Overview' },
  { label: 'Articles', href: '/articles', permission: 'articles.read', phase: 2, group: 'Editorial' },
  { label: 'My Stories', href: '/articles/mine', permission: 'articles.read_own', phase: 2, group: 'Editorial' },
  { label: 'Import stories', href: '/story-import', permission: 'articles.create', phase: 2, group: 'Editorial' },
  { label: 'Categories', href: '/categories', permission: 'categories.read', phase: 2, group: 'Editorial' },
  { label: 'Tags', href: '/tags', permission: 'tags.read', phase: 2, group: 'Editorial' },
  { label: 'Topic pages', href: '/topics', permission: 'tags.create', phase: 2, group: 'Editorial' },
  { label: 'Reporters', href: '/reporters', permission: 'reporters.read', phase: 2, group: 'Editorial' },
  { label: 'Assignments', href: '/assignments', permission: 'articles.create', phase: 5, group: 'Editorial' },
  { label: 'Live blogs', href: '/live', permission: 'liveblogs.read', phase: 5, group: 'Editorial' },
  { label: 'Podcasts', href: '/podcasts', permission: 'podcasts.read', phase: 5, group: 'Editorial' },
  { label: 'Polls', href: '/polls', permission: 'engagement.read', phase: 5, group: 'Editorial' },
  { label: 'Reader comments', href: '/comments', permission: 'engagement.moderate', phase: 5, group: 'Editorial' },
  { label: 'Translation glossary', href: '/glossary', permission: 'translations.read', phase: 5, group: 'Editorial' },
  { label: 'Media Library', href: '/media', permission: 'media.read', phase: 2, group: 'Editorial' },
  { label: 'Videos', href: '/videos', permission: 'videos.read', phase: 5, group: 'Editorial' },
  { label: 'Photo Galleries', href: '/galleries', permission: 'galleries.read', phase: 5, group: 'Editorial' },
  { label: 'Homepage', href: '/homepage', permission: 'homepage.manage', phase: 5, group: 'Editorial' },
  { label: 'Hindi translation', href: '/languages', permission: 'translations.read', phase: 5, group: 'Governance' },
  { label: 'Pages & Policies', href: '/pages', permission: 'pages.read', phase: 5, group: 'Governance' },
  { label: 'Editions', href: '/editions', permission: 'editions.read', phase: 4, group: 'Newspaper' },
  { label: 'Schedules', href: '/schedules', permission: 'schedules.read', phase: 8, group: 'Newspaper' },
  { label: 'Approvals (articles, videos, newspapers)', href: '/super-admin/approvals', permission: 'issues.approve', phase: 1, group: 'Overview' },
  { label: 'Issues & Designer', href: '/issues', permission: 'issues.read', phase: 6, group: 'Newspaper' },
  { label: 'Templates & designs', href: '/templates', permission: 'templates.read', phase: 7, group: 'Newspaper' },
  { label: 'Design library (uploads)', href: '/design-library', permission: 'templates.read', phase: 7, group: 'Newspaper' },
  { label: 'E-paper Archive', href: '/epaper', permission: 'epaper.read', phase: 8, group: 'Newspaper' },
  { label: 'Ad enquiries', href: '/ad-enquiries', permission: 'advertisers.read', phase: 4, group: 'Commercial' },
  { label: 'Advertisers', href: '/advertisers', permission: 'advertisers.read', phase: 4, group: 'Commercial' },
  { label: 'Advertisements', href: '/advertisements', permission: 'ad_bookings.read', phase: 4, group: 'Commercial' },
  { label: 'Ad Bookings', href: '/ad-bookings', permission: 'ad_bookings.read', phase: 4, group: 'Commercial' },
  { label: 'Public notices', href: '/notices', permission: 'ad_bookings.read', phase: 4, group: 'Commercial' },
  { label: 'Rate Cards', href: '/ad-rate-cards', permission: 'ad_bookings.read', phase: 4, group: 'Commercial' },
  { label: 'Invoices', href: '/invoices', permission: 'ad_invoices.read', phase: 4, group: 'Commercial' },
  { label: 'Revenue Reports', href: '/ad-reports', permission: 'ad_invoices.read', phase: 4, group: 'Commercial' },
  { label: 'Analytics', href: '/analytics', permission: 'analytics.read', phase: 5, group: 'Commercial' },
  { label: 'Admin accounts', href: '/super-admin/admins', permission: 'roles.manage', phase: 1, group: 'People' },
  { label: 'Users', href: '/users', permission: 'users.read', phase: 2, group: 'People' },
  { label: 'Roles & Permissions', href: '/roles', permission: 'roles.read', phase: 1, group: 'People' },
  { label: 'Careers', href: '/careers', permission: 'careers.read', phase: 3, group: 'People' },
  { label: 'Applications', href: '/applications', permission: 'applications.read', phase: 3, group: 'People' },
  { label: 'Compliance', href: '/compliance', permission: 'compliance.read', phase: 8, group: 'Governance' },
  { label: 'Grievances', href: '/grievances', permission: 'grievances.read', phase: 8, group: 'Governance' },
  { label: 'Notifications', href: '/notifications', permission: 'notifications.read', phase: 2, group: 'Governance' },
  { label: 'Settings', href: '/settings', permission: 'settings.read', phase: 2, group: 'Governance' },
  { label: 'Audit Logs', href: '/audit', permission: 'audit.read', phase: 2, group: 'Governance' },
];
