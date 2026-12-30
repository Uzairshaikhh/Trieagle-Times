/**
 * "TRIEAGLE TIMES" mark drawn over a photo on the website (bottom-right corner; top-right where text sits at the bottom). It is a layer over
 * the picture, not burned into the file: print pages, the e-paper and the admin keep clean photos,
 * but any screenshot of the site carries the mark. Its parent needs the `tt-wm-box` class.
 */
export function Watermark({ className, top }: { className?: string; top?: boolean }) {
  return (
    <span aria-hidden className={`tt-wm ${top ? 'tt-wm-top' : 'tt-wm-bottom'}${className ? ` ${className}` : ''}`} data-watermark>
      Trieagle Times
    </span>
  );
}
