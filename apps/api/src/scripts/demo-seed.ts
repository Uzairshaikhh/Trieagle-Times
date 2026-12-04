/**
 * OPTIONAL SAMPLE DATA for demonstrations and training — never part of the normal seed.
 *
 *   npm run db:seed:demo      # adds clearly labelled sample content
 *   npm run db:unseed:demo    # removes exactly what was added (from the manifest)
 *
 * Every item goes through the real services (validation, media processing, editorial
 * workflow), is credited to the "Sample Desk" reporter and tagged "Sample content",
 * and is recorded in the `demo.manifest` system setting so it can be removed cleanly.
 * Stories are fictional civic news without real people. Refused in production and for any
 * database not on this computer, with no override. Legal/policy pages are deliberately NOT created.
 */
import '../load-env.js';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import sharp from 'sharp';
import type { Permission } from '@trieagle/shared';
import { ALL_PERMISSIONS } from '@trieagle/shared';
import { AppModule } from '../app.module.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { MediaService } from '../media/media.service.js';
import { ArticlesService } from '../articles/articles.service.js';
import { ReportersService } from '../reporters/reporters.service.js';
import { TaxonomyService } from '../taxonomy/taxonomy.service.js';
import { SiteCmsService } from '../site-cms/site-cms.service.js';
import { NewspapersService } from '../newspapers/newspapers.service.js';
import { IssuesService } from '../newspapers/issues.service.js';
import { IssueWorkflowService } from '../print/issue-workflow.service.js';
import { PageDesignService } from '../newspapers/page-design.service.js';
import { AdvertisersService } from '../advertising/advertisers.service.js';
import { BookingsService } from '../advertising/bookings.service.js';
import { CareersService } from '../careers/careers.service.js';

const MANIFEST_KEY = 'demo.manifest';
type Manifest = Record<'articles' | 'media' | 'reporters' | 'tags' | 'editions' | 'slots' | 'topics' | 'galleries' | 'advertisers' | 'bookings' | 'issues' | 'jobs' | 'publications', string[]>;
const empty = (): Manifest => ({ articles: [], media: [], reporters: [], tags: [], editions: [], slots: [], topics: [], galleries: [], advertisers: [], bookings: [], issues: [], jobs: [], publications: [] });

const doc = (...ps: string[]) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const file = (buffer: Buffer, name: string, mimetype: string) => ({ buffer, originalname: name, mimetype, size: buffer.length, fieldname: 'file', encoding: '7bit' }) as Express.Multer.File;

const COLOURS = [['#0f3057', '#00587a'], ['#5c2a1e', '#a0522d'], ['#1b4332', '#40916c'], ['#3d0e61', '#7b2cbf'], ['#212529', '#6c757d'], ['#7f1d1d', '#c60202'], ['#0b3954', '#087e8b'], ['#3a2e0f', '#b08d57'], ['#22333b', '#5e503f'], ['#003049', '#d62828']] as const;
async function samplePhoto(i: number) {
  const [a, b] = COLOURS[i % COLOURS.length]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${700 + (i % 4) * 300}" cy="620" r="330" fill="#fff" opacity="0.18"/><rect y="1120" width="2400" height="480" fill="#000" opacity="0.25"/><text x="80" y="1500" font-family="Arial" font-size="72" fill="#fff" opacity="0.85">SAMPLE IMAGE</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer();
}

const EN_STORIES: [string, string, string, string[], { breaking?: boolean; featured?: boolean; editions?: string[] }?][] = [
  ['national', 'Railways to add 40 festive-season trains on busy routes', 'Bookings open next week on the official app and at counters.', ['The railway ministry said the additional services would run on the busiest corridors between the second week of October and the end of November.', 'Officials said the timetable had been drawn up after analysing waiting lists from the last three years, and that coaches would be drawn from the existing fleet.', 'Passenger groups welcomed the move but asked for more unreserved coaches on short-distance routes, where crowding is most severe.'], { featured: true }],
  ['maharashtra', 'Coastal road’s northern stretch opens to traffic', 'Commuters on the western corridor can expect shorter journeys, the civic body says.', ['The final section of the coastal road opened to traffic on Sunday morning after a brief inspection by civic engineers.', 'The civic body said peak-hour journeys between the southern business district and the northern suburbs could fall by up to twenty-five minutes.', 'Traffic police have issued an advisory for the first week, with diversions at two junctions while signage work is completed.'], { breaking: true, editions: ['mumbai'] }],
  ['politics', 'Assembly winter session to begin on December 4', 'Five bills, including a revised urban planning law, are listed for discussion.', ['The legislature secretariat said the session would run for three weeks and that the business advisory committee would meet next Monday.', 'Opposition parties said they would press for a discussion on crop losses after the late rains and on drinking water in drought-prone districts.', 'The government has listed five bills, including amendments to the urban planning law and a new framework for municipal bonds.']],
  ['business', 'Tractor sales rise 18% in October on good monsoon', 'Dealers report strong demand from rural markets in the north and west.', ['Domestic tractor sales rose eighteen per cent in October compared with the same month last year, according to figures released by manufacturers.', 'Dealers said a good monsoon, healthy reservoir levels and higher procurement prices had lifted farm incomes and sentiment.', 'Analysts cautioned that the base effect from a weak October last year flattered the numbers, but expected steady growth through the sowing season.']],
  ['legal', 'High Court asks civic body to explain pothole repair delays', 'The bench sought a compliance report within two weeks.', ['A division bench of the High Court on Tuesday directed the municipal corporation to file a report on the status of pothole repairs across the city.', 'The court was hearing a public interest petition that cited the time taken to fill potholes reported through the civic complaint app.', 'The corporation told the court that work had been delayed by extended rains and that contractors had been instructed to complete repairs within a fortnight.']],
  ['investigation', 'How tender rules changed weeks before bids opened', 'Documents reviewed by the sample desk show three eligibility clauses were rewritten late.', ['Tender documents for a road-resurfacing contract were amended three times in the four weeks before bids were opened, the documents show.', 'Each amendment narrowed the eligibility criteria, including a new requirement for prior work of a specific value within the same district.', 'The department said the changes followed queries from bidders and were published on the procurement portal in line with the rules.'], { featured: true }],
  ['world', 'Climate finance pledges announced at regional summit', 'Developing nations call the commitments a first step.', ['Delegates at the regional summit announced new pledges for adaptation finance, with a focus on early-warning systems and drought resilience.', 'Representatives of smaller economies said the amounts fell short of what was needed but welcomed commitments on simpler access to funds.', 'A follow-up meeting will review progress before the global climate conference next year.']],
  ['technology', 'City to pilot adaptive traffic signals at 50 junctions', 'The system adjusts signal timing using live traffic counts.', ['The traffic police and the civic body will pilot adaptive signals at fifty junctions from next month, officials said.', 'The system uses cameras and road sensors to count vehicles and adjust green-light durations in real time.', 'If the six-month pilot reduces waiting times, the system will be extended to two hundred junctions next year.'], { editions: ['pune'] }],
  ['sports', 'Hosts clinch series with a final-over win', 'The captain praised the bowlers for holding their nerve.', ['The home side won the deciding match by three wickets with two balls to spare, chasing a target of 287 under lights.', 'A fifth-wicket partnership of 104 steadied the innings after early wickets, before the lower order finished the chase.', 'The captain said the bowlers deserved credit for restricting the visitors in the final ten overs.'], { breaking: true }],
  ['entertainment', 'Film festival opens with a restored classic', 'The restoration took three years and used the original negatives.', ['The city film festival opened on Friday with a screening of a restored classic from the archive.', 'The restoration team said they had worked frame by frame from the original negatives, repairing scratches and colour fading.', 'More than 120 films from twenty countries will be screened over the next nine days.']],
  ['lifestyle', 'Weekend trekking groups report record sign-ups', 'Trail organisers say first-time trekkers make up a third of participants.', ['Trekking groups in the hills around the city say sign-ups for weekend treks have reached a record this season.', 'Organisers said first-time trekkers now make up about a third of participants, and many groups have added beginner trails.', 'Forest officials have reminded trekkers to stay on marked trails and carry back all waste.']],
  ['education', 'Board results: pass rate rises in rural schools', 'Officials credit remedial classes and teacher training.', ['The pass rate in rural schools rose by four percentage points this year, according to the state board.', 'Officials attributed the improvement to remedial classes held after school hours and to a teacher-training programme in mathematics and science.', 'The board said it would publish school-wise results next week so that parents could compare performance.']],
  ['state', 'Cabinet approves irrigation projects in drought districts', 'The projects will irrigate 1.2 lakh hectares, the minister said.', ['The state cabinet on Wednesday approved seven irrigation projects in districts that have faced repeated drought.', 'The minister said the projects, to be built over four years, would bring 1.2 lakh hectares under irrigation.', 'Farmers’ groups welcomed the decision but asked for a timetable for land acquisition and compensation.'], { editions: ['nagpur'] }],
  ['city', 'Ward offices to open on Saturdays for tax payments', 'Residents can also pay online without a late fee until month-end.', ['Ward offices will stay open on the next four Saturdays so that residents can pay property tax before the deadline, the civic body said.', 'Residents can also pay online; the late fee has been waived until the end of the month.', 'The civic body said collections were running ten per cent behind last year’s figures.'], { editions: ['mumbai', 'pune'] }],
];

const HI_STORIES: [string, string, string, string[], { breaking?: boolean; featured?: boolean; editions?: string[] }?][] = [
  ['national', 'त्योहारों के लिए रेलवे चलाएगा 40 अतिरिक्त ट्रेनें', 'बुकिंग अगले सप्ताह से ऐप और काउंटरों पर शुरू होगी।', ['रेल मंत्रालय ने कहा कि अतिरिक्त ट्रेनें अक्टूबर के दूसरे सप्ताह से नवंबर के अंत तक सबसे व्यस्त मार्गों पर चलेंगी।', 'अधिकारियों के अनुसार समय-सारणी पिछले तीन वर्षों की प्रतीक्षा सूची के विश्लेषण के बाद तैयार की गई है।', 'यात्री संगठनों ने फ़ैसले का स्वागत किया, लेकिन कम दूरी के मार्गों पर अधिक सामान्य डिब्बों की माँग की।'], { featured: true }],
  ['maharashtra', 'कोस्टल रोड का उत्तरी हिस्सा यातायात के लिए खुला', 'नगर निगम के अनुसार पश्चिमी कॉरिडोर पर यात्रा का समय घटेगा।', ['कोस्टल रोड का अंतिम हिस्सा रविवार सुबह इंजीनियरों के निरीक्षण के बाद यातायात के लिए खोल दिया गया।', 'नगर निगम ने कहा कि व्यस्त समय में यात्रा का समय पच्चीस मिनट तक कम हो सकता है।', 'यातायात पुलिस ने पहले सप्ताह के लिए परामर्श जारी किया है।'], { breaking: true, editions: ['mumbai'] }],
  ['politics', 'विधानसभा का शीतकालीन सत्र 4 दिसंबर से', 'चर्चा के लिए पाँच विधेयक सूचीबद्ध किए गए हैं।', ['विधानमंडल सचिवालय ने बताया कि सत्र तीन सप्ताह चलेगा।', 'विपक्षी दलों ने कहा कि वे देर से हुई बारिश से फ़सलों के नुकसान पर चर्चा की माँग करेंगे।', 'सरकार ने शहरी नियोजन क़ानून में संशोधन सहित पाँच विधेयक सूचीबद्ध किए हैं।']],
  ['business', 'अच्छे मानसून से अक्टूबर में ट्रैक्टर बिक्री 18% बढ़ी', 'उत्तर और पश्चिम के ग्रामीण बाज़ारों में मज़बूत माँग।', ['घरेलू ट्रैक्टर बिक्री अक्टूबर में पिछले वर्ष की तुलना में अठारह प्रतिशत बढ़ी।', 'डीलरों के अनुसार अच्छे मानसून और भरे जलाशयों से किसानों की आय और भरोसा बढ़ा है।', 'विश्लेषकों ने कहा कि पिछले वर्ष के कमज़ोर आधार ने आँकड़ों को बढ़ाकर दिखाया है।']],
  ['sports', 'आख़िरी ओवर में जीत के साथ मेज़बान ने सीरीज़ जीती', 'कप्तान ने गेंदबाज़ों के धैर्य की सराहना की।', ['मेज़बान टीम ने निर्णायक मैच दो गेंद शेष रहते तीन विकेट से जीता।', 'पाँचवें विकेट के लिए 104 रन की साझेदारी ने पारी को सँभाला।', 'कप्तान ने कहा कि अंतिम दस ओवरों में गेंदबाज़ों ने शानदार प्रदर्शन किया।'], { breaking: true }],
  ['education', 'बोर्ड परिणाम: ग्रामीण स्कूलों में उत्तीर्ण प्रतिशत बढ़ा', 'अधिकारियों ने उपचारात्मक कक्षाओं को श्रेय दिया।', ['राज्य बोर्ड के अनुसार इस वर्ष ग्रामीण स्कूलों में उत्तीर्ण प्रतिशत चार अंक बढ़ा।', 'अधिकारियों ने इसका श्रेय स्कूल के बाद होने वाली उपचारात्मक कक्षाओं को दिया।', 'बोर्ड अगले सप्ताह स्कूलवार परिणाम जारी करेगा।']],
  ['legal', 'हाईकोर्ट ने गड्ढों की मरम्मत में देरी पर जवाब माँगा', 'पीठ ने दो सप्ताह में अनुपालन रिपोर्ट माँगी।', ['हाईकोर्ट की खंडपीठ ने नगर निगम को शहर में गड्ढों की मरम्मत की स्थिति पर रिपोर्ट दाख़िल करने का निर्देश दिया।', 'अदालत एक जनहित याचिका पर सुनवाई कर रही थी।', 'निगम ने कहा कि लंबी बारिश के कारण काम में देरी हुई।']],
  ['technology', 'शहर के 50 चौराहों पर स्मार्ट सिग्नल का प्रयोग', 'सिस्टम वाहनों की गिनती के आधार पर समय बदलेगा।', ['यातायात पुलिस और नगर निगम अगले महीने से पचास चौराहों पर स्मार्ट सिग्नल का प्रयोग करेंगे।', 'सिस्टम कैमरों और सेंसरों से वाहनों की गिनती कर हरी बत्ती का समय तय करेगा।', 'छह महीने के प्रयोग के सफल होने पर इसे दो सौ चौराहों तक बढ़ाया जाएगा।'], { editions: ['pune'] }],
];

/** Further paragraphs for each sample story (same order as above), so pages of the sample newspaper are filled. */
const EN_MORE: string[][] = [["Officials said the extra trains would include sleeper and general coaches, with a larger share of unreserved seats than in previous years.", "Station managers have been asked to open additional ticket windows and to post staff at platforms to guide passengers during peak hours.", "Passenger groups welcomed the decision but asked for better cleaning and water supply on long-distance services."], ["Engineers said the new stretch includes two interchanges and a dedicated lane for buses during morning and evening peaks.", "Residents of neighbouring areas have asked the civic body to monitor noise levels and to complete the promised landscaping along the promenade.", "Officials said a full review of traffic patterns would be carried out after the first month of operation."], ["The government is expected to present supplementary demands for grants in the first week, followed by debate on the revised urban planning law.", "Opposition leaders said they would also raise questions on delays in crop insurance payments and on the condition of rural roads.", "The presiding officer has called a meeting of all party leaders on the eve of the session to agree on the schedule."], ["Industry representatives said full reservoirs and higher crop prices had encouraged farmers to replace older machines.", "Smaller dealers in rural districts reported waiting lists for some popular models, while financing companies said loan approvals had risen.", "Analysts cautioned that demand could ease after the festive season, depending on the winter sowing outlook."], ["The petitioners told the court that several arterial roads had remained damaged for months despite repeated complaints.", "Counsel for the civic body said work had been delayed by rain and that contractors had been asked to complete repairs before the deadline.", "The bench said it would examine the report and could appoint an independent engineer to inspect the roads."], ["The changes were published on the procurement portal, but bidders said the deadline was not extended to allow them to respond.", "Two firms that had attended the pre-bid meeting did not submit bids after the final amendment, according to the documents.", "The department said all amendments were approved at the appropriate level and that the tender process remained open and fair."], ["Several countries said they would channel part of the funds through existing regional development banks to speed up disbursement.", "Representatives of island nations said the amounts announced were small compared with the losses caused by storms and rising seas.", "The summit's closing statement called for a review of progress at next year's meeting."], ["The signals use cameras and sensors to count vehicles approaching a junction and adjust green time every cycle.", "Officials said the pilot would focus on junctions near schools, hospitals and markets, where congestion is most severe.", "Traffic data from the pilot will be published every month so that residents can judge whether journey times have improved."], ["The visiting side had set a challenging total after a century from their opening batsman and a quick half-century in the final overs.", "The home side's spinners kept the run rate in check through the middle overs, taking four wickets between them.", "The series win lifts the hosts to second place in the rankings ahead of next month's tournament."], ["The restoration team said every frame had been cleaned and scanned before the colours were matched to the original release prints.", "More than two hundred films from twenty countries will be shown over ten days at five venues across the city.", "Organisers said student passes and morning shows had sold out within hours of bookings opening."], ["Organisers said they had added more guides and limited group sizes to reduce pressure on popular trails.", "Forest officials have reminded trekkers to carry back all plastic and to avoid routes closed for the season.", "Several groups now offer short introductory treks for families and older participants."], ["The board said results for supplementary examinations would be declared within six weeks.", "Teachers said smaller class sizes and regular tests had helped students who had fallen behind during the previous year.", "The education department plans to extend the remedial programme to more districts next year."], ["The minister said the projects would be completed in phases over four years, with priority to districts that received the least rainfall.", "Farmers' organisations welcomed the decision but asked the government to ensure fair compensation for land acquired for canals.", "The cabinet also approved funds for repairing existing check dams before the next monsoon."], ["Officials said extra counters would be opened at the busiest ward offices and that queues would be managed with token numbers.", "Residents can also check their tax dues and download receipts from the civic body's website.", "The civic body said collections this year were ahead of last year's figures for the same period."]];
const HI_MORE: string[][] = [["अधिकारियों ने बताया कि अतिरिक्त ट्रेनों में स्लीपर और सामान्य डिब्बे होंगे, और अनारक्षित सीटों की संख्या पिछले वर्षों से अधिक होगी।", "स्टेशन प्रबंधकों को अतिरिक्त टिकट खिड़कियाँ खोलने और भीड़ के समय प्लेटफ़ॉर्म पर कर्मचारी तैनात करने को कहा गया है।", "यात्री संगठनों ने फ़ैसले का स्वागत किया, लेकिन लंबी दूरी की ट्रेनों में सफ़ाई और पानी की बेहतर व्यवस्था की माँग की।"], ["इंजीनियरों ने बताया कि नए हिस्से में दो इंटरचेंज हैं और सुबह-शाम के व्यस्त समय में बसों के लिए अलग लेन रहेगी।", "आसपास के निवासियों ने नगर निगम से शोर के स्तर पर नज़र रखने और सैरगाह के किनारे वादा किया गया हरियाली का काम पूरा करने को कहा है।", "अधिकारियों ने कहा कि पहले महीने के बाद यातायात की पूरी समीक्षा की जाएगी।"], ["सत्र के पहले सप्ताह में सरकार पूरक माँगें पेश करेगी, जिसके बाद संशोधित शहरी नियोजन क़ानून पर चर्चा होगी।", "विपक्ष के नेताओं ने कहा कि वे फ़सल बीमा के भुगतान में देरी और ग्रामीण सड़कों की हालत पर भी सवाल उठाएँगे।", "पीठासीन अधिकारी ने सत्र से एक दिन पहले सभी दलों के नेताओं की बैठक बुलाई है।"], ["उद्योग प्रतिनिधियों ने कहा कि भरे जलाशयों और फ़सलों के बेहतर दाम से किसान पुरानी मशीनें बदल रहे हैं।", "ग्रामीण ज़िलों के छोटे डीलरों के पास कुछ लोकप्रिय मॉडलों के लिए प्रतीक्षा सूची है, और ऋण स्वीकृतियाँ भी बढ़ी हैं।", "विश्लेषकों का कहना है कि त्योहारों के बाद माँग कुछ कम हो सकती है।"], ["मेहमान टीम ने सलामी बल्लेबाज़ के शतक और आख़िरी ओवरों में तेज़ अर्धशतक की बदौलत बड़ा स्कोर खड़ा किया था।", "मेज़बान स्पिनरों ने बीच के ओवरों में रन गति पर अंकुश रखा और चार विकेट लिए।", "इस जीत से मेज़बान टीम अगले महीने के टूर्नामेंट से पहले रैंकिंग में दूसरे स्थान पर पहुँच गई है।"], ["बोर्ड ने कहा कि पूरक परीक्षाओं के परिणाम छह सप्ताह में घोषित किए जाएँगे।", "शिक्षकों के अनुसार छोटी कक्षाओं और नियमित परीक्षाओं से पिछड़ रहे विद्यार्थियों को मदद मिली।", "शिक्षा विभाग अगले वर्ष यह कार्यक्रम और ज़िलों में लागू करेगा।"], ["याचिकाकर्ताओं ने अदालत को बताया कि कई प्रमुख सड़कें बार-बार शिकायतों के बावजूद महीनों से ख़राब हैं।", "नगर निगम के वकील ने कहा कि बारिश के कारण काम में देरी हुई और ठेकेदारों को समय सीमा से पहले मरम्मत पूरी करने को कहा गया है।", "पीठ ने कहा कि वह रिपोर्ट की जाँच करेगी और सड़कों के निरीक्षण के लिए स्वतंत्र इंजीनियर नियुक्त कर सकती है।"], ["अधिकारियों ने बताया कि प्रयोग स्कूलों, अस्पतालों और बाज़ारों के पास के चौराहों पर होगा, जहाँ जाम सबसे ज़्यादा लगता है।", "हर चक्र में हरी बत्ती का समय वाहनों की संख्या के अनुसार बदलेगा।", "प्रयोग के आँकड़े हर महीने प्रकाशित किए जाएँगे ताकि नागरिक देख सकें कि यात्रा का समय घटा या नहीं।"]];

async function main() {
  // Sample data never reaches a live site (publisher's rule, 2026-12-04). No override exists:
  // refused in production mode, and refused for any database that is not on this computer.
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing: sample data is never added to a production (live) site.');
  const dbHost = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? '').hostname;
    } catch {
      return '';
    }
  })();
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(dbHost)) throw new Error(`Refusing: sample data is only for a database on this computer (this one is on "${dbHost || 'unknown'}").`);
  const remove = process.argv.includes('--remove');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  try {
    const existing = await prisma.systemSetting.findUnique({ where: { key: MANIFEST_KEY } });
    if (remove) {
      if (!existing) return console.log('No sample data recorded; nothing to remove.');
      await removeAll(prisma, app.get(StorageService), existing.value as unknown as Manifest);
      await prisma.systemSetting.delete({ where: { key: MANIFEST_KEY } });
      return console.log('✓ Sample data removed.');
    }
    if (process.argv.includes('--epaper')) {
      if (!existing) throw new Error('Add the sample data first (npm run db:seed:demo), then the sample e-paper.');
      const mf = { ...empty(), ...(existing.value as unknown as Partial<Manifest>) } as Manifest;
      if (mf.publications.length) return console.log('The sample e-paper is already present.');
      return await demoEpaper(app, prisma, mf);
    }
    if (existing) return console.log('Sample data is already present (remove it first with db:unseed:demo).');

    const admin = await prisma.user.findFirst({ where: { roles: { some: { role: { key: 'SUPER_ADMIN' } } } }, orderBy: { createdAt: 'asc' } });
    if (!admin) throw new Error('Run the normal seed first (no Super Admin found).');
    const actor: AuthenticatedUser = { id: admin.id, email: admin.email, displayName: admin.displayName, sessionId: 'demo-seed', mfaVerified: true, mfaEnabled: true, requiresMfa: false, mustChangePassword: false, roles: [{ key: 'SUPER_ADMIN', name: 'Super Admin' }], permissions: new Set(ALL_PERMISSIONS as Permission[]) };
    const m = empty();
    const save = () => prisma.systemSetting.upsert({ where: { key: MANIFEST_KEY }, create: { key: MANIFEST_KEY, value: m as never, updatedById: admin.id }, update: { value: m as never } });
    await save(); // record early so a failed run can still be cleaned up

    const policy = await prisma.systemSetting.findUnique({ where: { key: 'editorial.policy' } });
    await prisma.systemSetting.upsert({ where: { key: 'editorial.policy' }, create: { key: 'editorial.policy', value: { allowSelfApproval: true } }, update: { value: { ...((policy?.value as object) ?? {}), allowSelfApproval: true } } });

    // Editions
    const pubs = await prisma.publication.findMany();
    // The real dailies (never the sample e-paper publication, which is also an English daily).
    const real = pubs.filter((p) => p.slug !== 'trieagle-times-sample-epaper');
    const en = real.find((p) => p.slug === 'trieagle-times-en-daily') ?? real.find((p) => p.language === 'en' && p.frequency === 'DAILY')!;
    const hi = real.find((p) => p.slug === 'trieagle-times-hi-daily') ?? real.find((p) => p.language === 'hi' && p.frequency === 'DAILY')!;
    const editions: Record<string, Record<string, string>> = { en: {}, hi: {} };
    for (const [pub, lang, list] of [[en, 'en', [['mumbai', 'Mumbai'], ['pune', 'Pune'], ['nagpur', 'Nagpur']]], [hi, 'hi', [['mumbai', 'मुंबई'], ['pune', 'पुणे']]]] as const) {
      for (const [slug, name] of list) {
        let e = await prisma.edition.findFirst({ where: { publicationId: pub.id, slug } });
        if (!e) {
          e = await prisma.edition.create({ data: { publicationId: pub.id, slug, name, type: 'CITY', city: name } });
          m.editions.push(e.id);
        }
        editions[lang]![slug] = e.id;
      }
    }

    // Reporter, tags, photos
    const reporter = await app.get(ReportersService).create({ displayNameEn: 'Sample Desk', displayNameHi: 'नमूना डेस्क', designation: 'Sample content — not real reporting', beat: 'Demonstration' } as never, actor);
    m.reporters.push(reporter.id);
    const tax = app.get(TaxonomyService);
    const tagEn = await tax.createTag({ language: 'en', name: 'Sample content' } as never, actor);
    const tagHi = await tax.createTag({ language: 'hi', name: 'नमूना सामग्री' } as never, actor);
    m.tags.push(tagEn.id, tagHi.id);
    const media = app.get(MediaService);
    const photos: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = await media.upload(file(await samplePhoto(i), `sample-${i + 1}.jpg`, 'image/jpeg'), { altTextEn: `Sample photograph ${i + 1} (illustration)`, altTextHi: `नमूना तस्वीर ${i + 1} (चित्रण)`, credit: 'Sample image' } as never, actor);
      const id = r.media.id;
      photos.push(id);
      m.media.push(id);
    }
    await save();

    // Stories through the editorial workflow
    const cats = new Map((await prisma.category.findMany()).map((c) => [c.slug, c.id]));
    const articles = app.get(ArticlesService);
    const created: Record<'en' | 'hi', { id: string; slug: string }[]> = { en: [], hi: [] };
    for (const [lang, list, tag] of [['en', EN_STORIES, tagEn.id], ['hi', HI_STORIES, tagHi.id]] as const) {
      for (const [i, [cat, headline, summary, paras, flags]] of list.entries()) {
        const a = await articles.create({ language: lang, headline, categoryId: cats.get(cat) ?? cats.get('national')!, reporterId: reporter.id } as never, actor);
        m.articles.push(a.id);
        const u = await articles.update(a.id, { expectedVersion: a.version, summary, body: doc(...paras, ...((lang === 'hi' ? HI_MORE : EN_MORE)[i] ?? [])), featuredMediaId: i % 5 === 4 ? undefined : photos[i % photos.length], featuredCaption: lang === 'hi' ? 'नमूना तस्वीर' : 'Sample photograph', tagIds: [tag], isBreaking: Boolean(flags?.breaking), isFeatured: Boolean(flags?.featured), editionIds: (flags?.editions ?? []).map((s) => editions[lang]![s]).filter(Boolean) } as never, actor);
        for (const action of ['submit', 'start_review', 'approve', 'publish']) await articles.transition(a.id, { action } as never, actor);
        created[lang].push({ id: a.id, slug: (u as { slug: string }).slug });
      }
    }
    await save();
    console.log(`✓ ${created.en.length} English and ${created.hi.length} Hindi sample stories published`);

    // Homepage curation, trending, photo stories
    const cms = app.get(SiteCmsService);
    const slot = async (dto: object) => m.slots.push((await cms.addSlot(dto as never, actor)).id);
    await slot({ language: 'en', zone: 'LEAD', articleId: created.en[5]!.id, position: 0 });
    for (const [n, k] of [0, 3, 7].entries()) await slot({ language: 'en', zone: 'SUPPORTING', articleId: created.en[k]!.id, position: n });
    await slot({ language: 'hi', zone: 'LEAD', articleId: created.hi[0]!.id, position: 0 });
    for (const [lang, labels] of [['en', ['Coastal Road', 'Winter Session', 'Board Results']], ['hi', ['कोस्टल रोड', 'शीतकालीन सत्र']]] as const)
      for (const [n, label] of labels.entries()) m.topics.push((await cms.addTopic({ language: lang, label, sortOrder: n } as never, actor)).id);
    for (const [lang, title, caps] of [['en', 'Sample photo story: a day at the city market', ['Early morning deliveries', 'Vegetable stalls open', 'Evening crowds']], ['hi', 'नमूना फ़ोटो स्टोरी: शहर के बाज़ार में एक दिन', ['सुबह की आवक', 'सब्ज़ियों की दुकानें', 'शाम की भीड़']]] as const) {
      const g = await cms.createGallery({ language: lang, kind: 'STORY', title, summary: lang === 'hi' ? 'प्रदर्शन के लिए नमूना सामग्री।' : 'Sample content for demonstration.' } as never, actor);
      m.galleries.push(g.id);
      await cms.setGalleryItems(g.id, caps.map((caption, i) => ({ mediaId: photos[(i * 3 + (lang === 'hi' ? 1 : 0)) % photos.length]!, caption })) as never, actor);
      await cms.publishGallery(g.id, true, actor);
    }
    await save();

    // A website advertisement (clearly a sample)
    const adv = await app.get(AdvertisersService).create({ companyName: 'Sample Advertiser (demo)' } as never, actor);
    m.advertisers.push(adv.id);
    const bookings = app.get(BookingsService);
    const b = (await bookings.create({ advertiserId: adv.id, channel: 'WEB', adType: 'WEBSITE_BANNER', webSlot: 'home-top-banner', webStartAt: new Date(Date.now() - 3600_000), webEndAt: new Date(Date.now() + 30 * 86400_000), flatRate: '1.00', gstRatePercent: 18, notes: 'Sample booking — not a real campaign' } as never, actor)) as { bookings: { id: string }[] };
    const bookingId = b.bookings[0]!.id;
    m.bookings.push(bookingId);
    const adSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="970" height="90"><rect width="100%" height="100%" fill="#183451"/><text x="485" y="56" text-anchor="middle" font-family="Arial" font-size="30" fill="#fff">SAMPLE ADVERTISEMENT — demonstration only</text></svg>`;
    const up = (await bookings.uploadCreative(bookingId, file(await sharp(Buffer.from(adSvg)).png().toBuffer(), 'sample-ad.png', 'image/png'), actor)) as { creatives: { id: string }[] };
    await bookings.reviewCreative(up.creatives[0]!.id, { decision: 'APPROVE' } as never, actor);
    await bookings.setStatus(bookingId, { status: 'CONFIRMED' } as never, actor);
    await save();

    // A newspaper issue built from the reference template with the lead story placed
    const papers = app.get(NewspapersService);
    const tpl = await prisma.newspaperTemplate.findUnique({ where: { familyKey: 'TT-CLE-001' } });
    if (tpl) {
      const date = new Date(Date.now() + 86400_000 + 330 * 60_000).toISOString().slice(0, 10);
      const issue = await papers.create({ publicationId: en.id, editionId: editions['en']!['mumbai']!, issueDate: date, templateId: tpl.id, title: 'Sample issue' } as never, actor);
      m.issues.push(issue.id);
      const p1 = await papers.page(issue.id, 1);
      await papers.place(issue.id, 1, 'lead', created.en[5]!.id, p1.page.revision, actor);
      const p1b = await papers.page(issue.id, 1);
      await papers.place(issue.id, 1, 'second', created.en[0]!.id, p1b.page.revision, actor);
    }
    await save();

    // A sample vacancy
    const careers = app.get(CareersService);
    const job = await careers.createJob({ title: 'Sample vacancy: Sub-Editor (demonstration)', language: 'en', department: 'Desk', location: 'Mumbai', employmentType: 'FULL_TIME', positions: 1, description: 'This is a sample vacancy created for demonstration. It shows how a published job post looks on the careers page. Do not apply.' } as never, actor);
    m.jobs.push(job.id);
    await careers.publishJob(job.id, actor);
    await save();
    console.log('✓ Sample homepage curation, photo stories, a sample web advertisement, a sample issue and a sample vacancy added.');
    console.log('  Remove everything with: npm run db:unseed:demo');
  } finally {
    await app.close();
  }
}

async function removeAll(prisma: PrismaService, storage: StorageService, m: Manifest) {
  const ids = (k: keyof Manifest) => m[k] ?? [];
  const creativeMedia = (await prisma.adCreative.findMany({ where: { bookingId: { in: ids('bookings') } }, select: { mediaId: true } })).map((c) => c.mediaId);
  // Sample e-paper: archives, their page images/PDFs and the issue's print files.
  const issueIds = ids('issues');
  const archives = await prisma.epaperArchive.findMany({ where: { OR: [{ newspaperId: { in: issueIds } }, { publicationId: { in: ids('publications') } }] }, include: { pages: true } });
  const exportsMedia = await prisma.newspaperExport.findMany({ where: { newspaperId: { in: issueIds }, mediaId: { not: null } }, select: { mediaId: true } });
  const printMedia = [...archives.flatMap((a) => [a.pdfMediaId, a.coverMediaId, ...a.pages.flatMap((pg) => [pg.imageMediaId, pg.thumbMediaId])]), ...exportsMedia.map((e) => e.mediaId)].filter((x): x is string => Boolean(x));
  await prisma.epaperArchive.deleteMany({ where: { id: { in: archives.map((a) => a.id) } } });
  await prisma.newspaper.deleteMany({ where: { id: { in: issueIds } } });
  for (const id of new Set(printMedia)) {
    const row = await prisma.media.findUnique({ where: { id } });
    if (!row) continue;
    await prisma.media.delete({ where: { id } }).catch(() => undefined);
    await storage.delete(row.bucket as never, row.storageKey).catch(() => undefined);
  }
  await prisma.articlePlacement.deleteMany({ where: { articleId: { in: ids('articles') } } });
  await prisma.homepageSlot.deleteMany({ where: { OR: [{ id: { in: ids('slots') } }, { articleId: { in: ids('articles') } }] } });
  await prisma.trendingTopic.deleteMany({ where: { id: { in: ids('topics') } } });
  await prisma.photoGallery.deleteMany({ where: { id: { in: ids('galleries') } } });
  await prisma.jobApplication.deleteMany({ where: { jobPostId: { in: ids('jobs') } } });
  await prisma.jobPost.deleteMany({ where: { id: { in: ids('jobs') } } });
  await prisma.adCreative.deleteMany({ where: { bookingId: { in: ids('bookings') } } });
  await prisma.adBooking.deleteMany({ where: { id: { in: ids('bookings') } } });
  await prisma.advertiser.deleteMany({ where: { id: { in: ids('advertisers') } } });
  await prisma.websiteAnalyticsDaily.deleteMany({ where: { dimension: 'ARTICLE', dimensionKey: { in: ids('articles') } } });
  await prisma.article.deleteMany({ where: { id: { in: ids('articles') } } });
  await prisma.storyGroup.deleteMany({ where: { articles: { none: {} } } });
  await prisma.tag.deleteMany({ where: { id: { in: ids('tags') } } });
  await prisma.reporter.deleteMany({ where: { id: { in: ids('reporters') } } });
  // Delete media rows and their stored files (originals and renditions).
  for (const id of [...ids('media'), ...creativeMedia]) {
    const row = await prisma.media.findUnique({ where: { id } });
    if (!row) continue;
    if (await prisma.article.count({ where: { featuredMediaId: id } })) {
      console.warn(`Sample photo ${id} is now used by a real story and was kept.`);
      continue;
    }
    await prisma.media.delete({ where: { id } });
    // Renditions are flat (web, thumb, print) or nested sets (auto/original versions from the photo pipeline).
    const keys = new Set<string>();
    for (const v of Object.values((row.renditions ?? {}) as Record<string, unknown>)) {
      if (v && typeof v === 'object' && typeof (v as { key?: unknown }).key === 'string') keys.add((v as { key: string }).key);
      else if (v && typeof v === 'object') for (const x of Object.values(v as Record<string, { key?: unknown }>)) if (x && typeof x.key === 'string') keys.add(x.key);
    }
    await Promise.all([storage.delete('private', row.storageKey), ...[...keys].map((k) => storage.delete('media', k))]).catch(() => undefined);
  }
  for (const id of ids('editions')) await prisma.edition.delete({ where: { id } }).catch(() => console.warn(`Edition ${id} is now in use and was kept.`));
  for (const id of ids('publications')) {
    await prisma.edition.deleteMany({ where: { publicationId: id } }).catch(() => undefined);
    await prisma.publication.delete({ where: { id } }).catch(() => console.warn(`Sample publication ${id} is now in use and was kept.`));
  }
}

/**
 * A complete sample e-newspaper, made through the REAL workflow: a 4-page issue is filled
 * from the sample stories, submitted (preflight included), approved and published — which
 * renders the final PDF and the e-paper pages and releases them to the public E-Paper.
 *
 * It uses its own clearly labelled sample publication, so the publisher's real profile and
 * registration are never changed or marked verified. The imprint is filled with SAMPLE
 * particulars (owner, publisher, printer, press, places, editor — the particulars a printed
 * newspaper carries); nothing claims government registration or approval.
 * Needs the API and admin apps running (the print renderer uses the admin's print route).
 */
async function demoEpaper(app: INestApplicationContext, prisma: PrismaService, m: Manifest) {
  const admin = await prisma.user.findFirst({ where: { roles: { some: { role: { key: 'SUPER_ADMIN' } } } }, orderBy: { createdAt: 'asc' } });
  if (!admin) throw new Error('No Super Admin found.');
  const actor: AuthenticatedUser = { id: admin.id, email: admin.email, displayName: admin.displayName, sessionId: 'demo-seed', mfaVerified: true, mfaEnabled: true, requiresMfa: false, mustChangePassword: false, roles: [{ key: 'SUPER_ADMIN', name: 'Super Admin' }], permissions: new Set(ALL_PERMISSIONS as Permission[]) };
  const save = () => prisma.systemSetting.update({ where: { key: MANIFEST_KEY }, data: { value: m as never } });

  // Reuse the sample publication if an earlier run left it (it is kept while other issues use it).
  const existing = await prisma.publication.findUnique({ where: { slug: 'trieagle-times-sample-epaper' } });
  const pub = existing ?? (await prisma.publication.create({ data: { slug: 'trieagle-times-sample-epaper', name: 'Trieagle Times — sample e-paper (demonstration)', language: 'en', frequency: 'DAILY' } }));
  if (!m.publications.includes(pub.id)) m.publications.push(pub.id);
  await save();
  await prisma.publicationProfile.deleteMany({ where: { publicationId: pub.id } });
  await prisma.publicationProfile.create({
    data: {
      publicationId: pub.id,
      mastheadTitle: 'TRIEAGLE TIMES',
      tagline: 'SAMPLE NEWSPAPER · FOR DEMONSTRATION ONLY',
      sectionLabels: ['National', 'Business', 'Legal', 'Investigation', 'Technology', 'Lifestyle'],
      ownerName: 'Sample Owner (demonstration)',
      publisherName: 'Sample Publisher (demonstration)',
      printerName: 'Sample Printer (demonstration)',
      printingPress: 'Sample Press (demonstration)',
      placeOfPrinting: 'Mumbai',
      placeOfPublication: 'Mumbai',
      editorName: 'Sample Editor (demonstration)',
      coverPrice: '₹ 5/-',
      imprintTemplate: 'SAMPLE IMPRINT — demonstration only. Owned by {{ownerName}}. Printed by {{printerName}} and published by {{publisherName}}, printed at {{printingPress}}, {{placeOfPrinting}} and published at {{placeOfPublication}}. Editor: {{editorName}}.',
      typography: { headline: 'Source Serif 4', body: 'Source Serif 4', ui: 'Inter' },
    },
  });
  const ed = (await prisma.edition.findFirst({ where: { publicationId: pub.id, slug: 'mumbai' } })) ?? (await prisma.edition.create({ data: { publicationId: pub.id, slug: 'mumbai', name: 'Mumbai (sample)', type: 'CITY', city: 'Mumbai' } }));
  // The publisher's official design; pages 3–4 in Hindi, as in the reference issue.
  const tpl = (await prisma.newspaperTemplate.findUnique({ where: { familyKey: 'TT-REF-001' } })) ?? (await prisma.newspaperTemplate.findUnique({ where: { familyKey: 'TT-CLE-001' } }));
  if (!tpl) throw new Error('The template library is not installed (run the normal seed).');

  const papers = app.get(NewspapersService);
  const issues = app.get(IssuesService);
  const workflow = app.get(IssueWorkflowService);
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const issue = await papers.create({ publicationId: pub.id, editionId: ed.id, issueDate: today, templateId: tpl.id, title: 'Sample e-paper', volumeNumber: 1 } as never, actor);
  m.issues.push(issue.id);
  await save();
  if (tpl.familyKey === 'TT-REF-001') {
    const design = app.get(PageDesignService);
    for (const n of [3, 4]) await design.replacePage(issue.id, n, { templateId: tpl.id, language: 'hi', pageIndex: n - 1 }, actor);
  }
  await issues.autofill(issue.id, actor);
  const errors = (await issues.checks(issue.id, 'compliance')).filter((c) => c.level === 'error');
  if (errors.length) throw new Error(`The sample issue is not ready:\n${errors.map((e) => `  • ${e.message}`).join('\n')}`);
  const sub = await workflow.transition(issue.id, 'submit', 'Sample issue submitted for approval (demonstration).', [], actor);
  console.log(`✓ Sample issue submitted (${sub.reference ?? 'no reference'}), preflight ${sub.preflight?.passed ? 'passed' : 'failed'}`);
  const pubd = await workflow.transition(issue.id, 'approve_publish', 'Approved for the demonstration e-paper.', [], actor);
  if (!pubd.epaperArchiveId) throw new Error('Publication did not produce an e-paper.');
  await save();
  console.log(`✓ Sample e-paper published: http://localhost:3000/en/epaper/${pubd.epaperArchiveId}`);
  console.log('  Remove everything with: npm run db:unseed:demo');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
