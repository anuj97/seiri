import type { SVGProps } from 'react';

export function TidalIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      {/* Official 4-diamond TIDAL mark */}
      <polygon points="5,6 8,9 5,12 2,9" />
      <polygon points="12,6 15,9 12,12 9,9" />
      <polygon points="19,6 22,9 19,12 16,9" />
      <polygon points="12,13 15,16 12,19 9,16" />
    </svg>
  );
}
