import { CAREERS_NOTICE_VERSION, type LanguageCode } from '@trieagle/shared';
import { ssrHeaders } from './site';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

export interface PublicJob {
  slug: string;
  title: string;
  language: LanguageCode;
  department: string | null;
  location: string;
  employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP' | 'FREELANCE';
  experienceMinYears: number | null;
  experienceMaxYears: number | null;
  positions: number | null;
  salaryRange: string | null;
  description: string;
  requirements: string | null;
  applicationDeadline: string | null;
  publishedAt: string | null;
  acceptingApplications?: boolean;
  noticeVersion?: string;
}

export async function getJobs(): Promise<PublicJob[] | null> {
  try {
    const r = await fetch(`${API}/api/v1/public/careers/jobs`, { cache: 'no-store', headers: ssrHeaders() });
    return r.ok ? ((await r.json()) as PublicJob[]) : null;
  } catch {
    return null;
  }
}

export async function getJob(slug: string): Promise<PublicJob | null | 'error'> {
  try {
    const r = await fetch(`${API}/api/v1/public/careers/jobs/${encodeURIComponent(slug)}`, { cache: 'no-store', headers: ssrHeaders() });
    if (r.status === 404) return null;
    return r.ok ? ((await r.json()) as PublicJob) : 'error';
  } catch {
    return 'error';
  }
}

export const EMPLOYMENT_LABEL: Record<LanguageCode, Record<PublicJob['employmentType'], string>> = {
  en: { FULL_TIME: 'Full-time', PART_TIME: 'Part-time', CONTRACT: 'Contract', INTERNSHIP: 'Internship', FREELANCE: 'Freelance' },
  hi: { FULL_TIME: 'पूर्णकालिक', PART_TIME: 'अंशकालिक', CONTRACT: 'अनुबंध', INTERNSHIP: 'इंटर्नशिप', FREELANCE: 'फ्रीलांस' },
};

export function experienceLabel(lang: LanguageCode, min: number | null, max: number | null) {
  const y = lang === 'hi' ? 'वर्ष' : 'years';
  if (min == null && max == null) return null;
  if (min != null && max != null) return `${min}–${max} ${y}`;
  if (min != null) return lang === 'hi' ? `${min}+ ${y}` : `${min}+ ${y}`;
  return lang === 'hi' ? `${max} ${y} तक` : `up to ${max} ${y}`;
}

export const fmtDate = (lang: LanguageCode, d: string) =>
  new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(d));

/**
 * Applicant privacy notice — DRAFT describing exactly what this platform does with the
 * data. It must be reviewed by the publisher's legal adviser (DPDP Act 2023 and rules)
 * before go-live; change CAREERS_NOTICE_VERSION in @trieagle/shared whenever it changes.
 */
export const CAREERS_NOTICE: Record<LanguageCode, { title: string; points: string[] }> = {
  en: {
    title: 'How we use your application data',
    points: [
      'We collect the details in this form and your resume only to assess your application for this vacancy.',
      'Your data is seen only by authorised Trieagle Times recruitment staff. Every access to your resume is logged.',
      'Your resume is stored privately and is never published.',
      'We keep your application for the retention period set by our HR policy (normally 12 months) and then delete it automatically, unless you are still in an active stage of selection.',
      'You can ask us to correct or delete your data at any time by writing to our Grievance Officer (contact details on our Grievance page).',
    ],
  },
  hi: {
    title: 'हम आपके आवेदन डेटा का उपयोग कैसे करते हैं',
    points: [
      'हम इस फ़ॉर्म की जानकारी और आपका बायोडाटा केवल इस पद के लिए आपके आवेदन का मूल्यांकन करने हेतु एकत्र करते हैं।',
      'आपका डेटा केवल Trieagle Times के अधिकृत भर्ती कर्मचारी देख सकते हैं। आपके बायोडाटा तक हर पहुँच दर्ज की जाती है।',
      'आपका बायोडाटा निजी रूप से संग्रहीत किया जाता है और कभी प्रकाशित नहीं किया जाता।',
      'हम आपका आवेदन अपनी मानव संसाधन नीति में तय अवधि (सामान्यतः 12 महीने) तक रखते हैं और उसके बाद स्वतः हटा देते हैं, जब तक कि आप चयन के सक्रिय चरण में न हों।',
      'आप किसी भी समय हमारे शिकायत अधिकारी को लिखकर अपने डेटा में सुधार या उसे हटाने का अनुरोध कर सकते हैं।',
    ],
  },
};
export { CAREERS_NOTICE_VERSION };
