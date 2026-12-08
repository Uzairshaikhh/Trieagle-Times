/**
 * The block printed after every story on the website ("disclaimer" + "stay connected"), edited by the
 * newsroom in Pages & policies. The defaults below are a starting draft: neutral wording that makes
 * no factual claim about anyone; the publisher reviews and changes them. The advisory appears after
 * every story; a section can have its own note instead.
 */
export interface FooterText {
  heading: string;
  text: string;
}
export interface ArticleFooterLang {
  enabled: boolean;
  /** Advisory shown after every story (empty text = none). A section's own note replaces it there. */
  advisory: FooterText;
  disclaimer: FooterText;
  closing: FooterText;
  /** Extra note for stories in a section, by section slug. */
  sections: Record<string, FooterText>;
}
export type ArticleFooter = Record<'en' | 'hi', ArticleFooterLang>;

export const DEFAULT_ARTICLE_FOOTER: ArticleFooter = {
  en: {
    enabled: true,
    advisory: {
      heading: 'Consumer advisory',
      text: 'Buy from authorised dealers and check products for genuine branding and certification before use. Counterfeit goods can be unsafe. Report suspected counterfeit products to the local police or to the brand owner.',
    },
    disclaimer: {
      heading: 'Disclaimer',
      text: 'This report is based on information available to Trieagle Times at the time of publication, including official statements, records and the accounts of the people involved. Trieagle Times does not endorse any product, company or claim mentioned in it. Readers are advised to verify details independently before acting on them. If you notice an error, please write to us; corrections are published openly.',
    },
    closing: { heading: 'Stay informed. Stay alert.', text: 'For continuous updates, stay connected with Trieagle Times.' },
    sections: {},
  },
  hi: {
    enabled: true,
    advisory: {
      heading: 'उपभोक्ता सलाह',
      text: 'सामान केवल अधिकृत विक्रेताओं से खरीदें और इस्तेमाल से पहले असली ब्रांडिंग व प्रमाणन की जाँच करें। नकली सामान असुरक्षित हो सकता है। नकली उत्पाद का संदेह हो तो स्थानीय पुलिस या ब्रांड मालिक को सूचित करें।',
    },
    disclaimer: {
      heading: 'अस्वीकरण',
      text: 'यह रिपोर्ट प्रकाशन के समय Trieagle Times को उपलब्ध जानकारी पर आधारित है, जिसमें आधिकारिक बयान, रिकॉर्ड और संबंधित लोगों के विवरण शामिल हैं। Trieagle Times इसमें उल्लिखित किसी उत्पाद, कंपनी या दावे का समर्थन नहीं करता। पाठकों को सलाह दी जाती है कि किसी भी निर्णय से पहले जानकारी की स्वतंत्र रूप से पुष्टि करें। कोई त्रुटि दिखे तो हमें लिखें; सुधार खुले तौर पर प्रकाशित किए जाते हैं।',
    },
    closing: { heading: 'जागरूक रहें। सतर्क रहें।', text: 'लगातार अपडेट के लिए Trieagle Times से जुड़े रहें।' },
    sections: {},
  },
};

/** Saved settings merged over the defaults (missing parts fall back to the draft). */
export function articleFooterOf(saved: unknown): ArticleFooter {
  const s = (saved ?? {}) as Partial<Record<'en' | 'hi', Partial<ArticleFooterLang>>>;
  const one = (l: 'en' | 'hi'): ArticleFooterLang => ({
    enabled: s[l]?.enabled ?? DEFAULT_ARTICLE_FOOTER[l].enabled,
    advisory: { ...DEFAULT_ARTICLE_FOOTER[l].advisory, ...(s[l]?.advisory ?? {}) },
    disclaimer: { ...DEFAULT_ARTICLE_FOOTER[l].disclaimer, ...(s[l]?.disclaimer ?? {}) },
    closing: { ...DEFAULT_ARTICLE_FOOTER[l].closing, ...(s[l]?.closing ?? {}) },
    sections: s[l]?.sections ?? DEFAULT_ARTICLE_FOOTER[l].sections,
  });
  return { en: one('en'), hi: one('hi') };
}
