import { useState } from 'react';
import { companyLogoUrl } from '../lib/companyLogos';
import { initials, tintFor } from '../lib/jobDisplay';

interface CompanyLogoProps {
  company: string;
  size?: number;
  className?: string;
}

/**
 * A company mark on a consistent white tile. The monogram sits underneath the
 * image, so a missing or broken logo still leaves a readable card.
 */
export default function CompanyLogo({ company, size = 32, className = '' }: CompanyLogoProps) {
  const [failedCompany, setFailedCompany] = useState<string | null>(null);
  const source = companyLogoUrl(company);
  const failed = failedCompany === company;
  const padding = Math.max(2, Math.round(size * 0.07));

  return (
    <span
      aria-hidden="true"
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-black/[0.07] bg-white shadow-[0_1px_2px_rgba(28,27,24,0.05)] ${tintFor(company)} ${className}`}
      style={{ width: size, height: size }}
    >
      <span
        className="absolute inset-0 flex items-center justify-center font-semibold text-text-primary"
        style={{ fontSize: Math.max(9, Math.round(size * 0.31)) }}
      >
        {initials(company)}
      </span>
      {source && !failed && (
        <img
          src={source}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setFailedCompany(company)}
          className="absolute inset-0 h-full w-full bg-white object-contain"
          style={{ padding }}
        />
      )}
    </span>
  );
}
