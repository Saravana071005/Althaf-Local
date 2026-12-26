import React from 'react';
import officialLogoImg from '../assets/althaf-logo.jpg';
import { BRAND } from '../constants/brand.js';

/**
 * Official ALTHAF FOOD COURT Brand Emblem & Wordmark Lockup.
 * Preserves exact logo artwork without distortion, cropping, or redrawing.
 */
export default function BrandLogo({
  variant = 'default',
  size = 'md',
  subtitle = '',
  showWordmark = true,
  className = '',
}) {
  return (
    <div
      className={`brand-logo brand-logo--${variant} brand-logo--${size} ${
        showWordmark ? '' : 'brand-logo--emblem-only'
      } ${className}`.trim()}
    >
      <span className="brand-logo__seal-frame">
        <img
          src={officialLogoImg}
          alt={BRAND.name}
          className="brand-logo__artwork"
        />
      </span>
      {showWordmark ? (
        <span className="brand-logo__text">
          <span className="brand-logo__top">{BRAND.shortTop}</span>
          <span className="brand-logo__bottom">{BRAND.shortBottom}</span>
          {subtitle ? <span className="brand-logo__subtitle">{subtitle}</span> : null}
        </span>
      ) : null}
    </div>
  );
}
