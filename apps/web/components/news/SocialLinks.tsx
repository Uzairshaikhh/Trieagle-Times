import type { LanguageCode } from '@trieagle/shared';
import { getPublic } from '@/lib/site';

const NETWORKS: { key: string; name: string; bg: string; icon: React.ReactNode }[] = [
  { key: 'facebook', name: 'Facebook', bg: '#1b5fc7', icon: <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H8v3h2.5V21h3z" fill="currentColor" /> },
  { key: 'x', name: 'X', bg: '#111111', icon: <path d="M5 4h4.2l3.3 4.6L16.4 4H19l-5.3 6.2L19.5 20h-4.2l-3.6-5-4.3 5H4.8l5.7-6.6L5 4z" fill="currentColor" /> },
  { key: 'instagram', name: 'Instagram', bg: '#b4306b', icon: <g fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="4" y="4" width="16" height="16" rx="4.5" /><circle cx="12" cy="12" r="3.6" /><circle cx="17" cy="7" r="0.6" fill="currentColor" /></g> },
  { key: 'youtube', name: 'YouTube', bg: '#c4302b', icon: <g><rect x="3" y="6" width="18" height="12" rx="3.5" fill="currentColor" /><path d="M10.2 9.3v5.4l4.6-2.7z" fill="#c4302b" /></g> },
  { key: 'whatsapp', name: 'WhatsApp', bg: '#1f8f4e', icon: <g fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M4.5 19.5l1.2-3.7A8 8 0 1 1 8.4 18.6z" strokeLinejoin="round" /><path d="M9.3 9c.3 1.9 1.8 3.6 3.9 4.4l1-1 1.4.7-.3 1.3c-3 .2-6.4-3-6.5-6l1.2-.4.7 1.3z" fill="currentColor" stroke="none" /></g> },
  { key: 'linkedin', name: 'LinkedIn', bg: '#0a5c94', icon: <g fill="currentColor"><rect x="5" y="9.5" width="3" height="9" /><circle cx="6.5" cy="6.3" r="1.7" /><path d="M10.5 9.5h2.9v1.3c.5-.9 1.6-1.5 2.9-1.5 2.4 0 3.2 1.6 3.2 3.9v5.3h-3v-4.7c0-1.1-.2-2-1.4-2s-1.6.9-1.6 2v4.7h-3z" /></g> },
  { key: 'telegram', name: 'Telegram', bg: '#2a8bc9', icon: <path d="M20 5L3.8 11.3c-.8.3-.8 1 0 1.2l4 1.3 1.5 4.7c.2.6.5.7 1 .3l2.2-1.8 4.2 3.1c.6.4 1.1.2 1.3-.6L21 6c.2-.9-.3-1.3-1-1zM9.4 13.4l7.7-4.8-6.2 5.8-.3 2.7z" fill="currentColor" /> },
  { key: 'threads', name: 'Threads', bg: '#222222', icon: <path d="M15.6 11.3c-.1-.1-.2-.1-.3-.2-.2-2.8-1.7-4.4-4.3-4.4-1.6 0-2.9.7-3.7 1.9l1.4 1c.6-.9 1.5-1.1 2.3-1.1 1.4 0 2.2.7 2.4 2-.6-.1-1.2-.2-1.9-.1-2.1.1-3.5 1.3-3.4 3 .1 1.6 1.6 2.6 3.4 2.5 2.4-.1 3.6-1.9 3.8-4.4.6.4 1 1 1.2 1.7.4 1.4-.2 3.3-2.1 4.2-2.6 1.2-6.6.4-7.2-4.2-.5-3.6 1.1-6.6 4.7-6.9 2.1-.2 3.8.4 4.9 2l1.5-1C17.7 5.6 15.6 4.6 13 4.8 8.5 5.1 6.4 8.8 6.9 13.4c.6 5.4 5.2 6.8 8.6 5.3 2.6-1.2 3.5-3.9 2.9-5.9-.4-1.1-1.1-1.9-1.8-2.5zm-4 4c-1 0-1.6-.5-1.6-1.1 0-.8.8-1.2 1.8-1.3.6 0 1.1 0 1.6.1-.1 1.5-.8 2.3-1.8 2.3z" fill="currentColor" /> },
];

/** The publisher's official social pages (Settings → Social media). Nothing renders until links are set. */
export async function SocialLinks({ lang, className }: { lang: LanguageCode; className?: string }) {
  const links = (await getPublic<Record<string, string>>('/social', { revalidate: 60 }).catch(() => null)) ?? {};
  const shown = NETWORKS.filter((n) => typeof links[n.key] === 'string' && links[n.key]!.startsWith('https://'));
  if (!shown.length) return null;
  return (
    <div className={className}>
      <p className="mb-2.5 text-[12px] font-bold uppercase tracking-[0.14em] text-white">{lang === 'hi' ? 'हमसे जुड़ें' : 'Follow us'}</p>
      <ul className="flex flex-wrap gap-2" data-testid="social-links">
        {shown.map((n) => (
          <li key={n.key}>
            <a
              href={links[n.key]}
              target="_blank"
              rel="noopener noreferrer me"
              aria-label={lang === 'hi' ? `${n.name} पर Trieagle Times` : `Trieagle Times on ${n.name}`}
              title={n.name}
              className="flex h-9 w-9 items-center justify-center rounded-full text-white transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
              style={{ background: n.bg }}
            >
              <svg aria-hidden width="18" height="18" viewBox="0 0 24 24">{n.icon}</svg>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
