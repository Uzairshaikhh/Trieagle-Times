/**
 * Self-hosted OFL fonts (Fontsource). No build-time or runtime calls to third-party font
 * CDNs, no reader data leaves the site, and the same font files are available to the
 * print pipeline for PDF embedding.
 */
import '@fontsource-variable/source-serif-4/wght.css';
import '@fontsource-variable/source-serif-4/wght-italic.css';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/noto-serif-devanagari/wght.css';
import '@fontsource/mukta/400.css';
// Mukta 500 is not loaded: medium text uses 400, which looks almost the same and saves ~125 KB per Hindi page.
// Mukta 600 is not loaded either: semibold text uses 700 (nearly the same); ~100 KB less per Hindi page.
import '@fontsource/mukta/700.css';
import '@fontsource/mukta/800.css';
