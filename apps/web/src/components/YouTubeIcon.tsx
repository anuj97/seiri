import type { SVGProps } from 'react';

export function YouTubeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <rect x="2.5" y="5" width="19" height="14" rx="4" />
      <polygon points="10,9 15.5,12 10,15" fill="currentColor" stroke="none" />
    </svg>
  );
}
