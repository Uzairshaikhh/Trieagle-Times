import { BRAND } from '@trieagle/shared';

export interface LogoProps {
  /** Rendered width in CSS pixels. Height is always derived from the official aspect ratio. */
  width: number;
  src?: string;
  className?: string;
  /** Set on the most important above-the-fold instance only. */
  priority?: boolean;
  alt?: string;
}

/**
 * The official Trieagle Times logo. Never stretched: only width is configurable and
 * height follows the artwork's aspect ratio. The source file is the transparent variant
 * derived losslessly from the master artwork (see brand/BRAND.md). The .webp is a lossless copy of
 * the .png (every visible pixel identical, scaled evenly from the 2101×395 trimmed high-resolution logo) at half the download.
 */
export function Logo({ width, src = '/brand/trieagle-times-logo.webp', className, priority, alt = 'Trieagle Times' }: LogoProps) {
  const height = Math.round(width / BRAND.logoAspectRatio);
  return (
    <img
      src={src}
      width={width}
      height={height}
      alt={alt}
      className={className ? `tt-logo ${className}` : 'tt-logo'}
      // Responsive: never wider than its container, never stretched.
      style={{ width: '100%', maxWidth: width, height: 'auto', aspectRatio: `${BRAND.logoAspectRatio}`, objectFit: 'contain' }}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      loading={priority ? 'eager' : 'lazy'}
      draggable={false}
    />
  );
}
