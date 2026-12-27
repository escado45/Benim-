import React, { useId } from 'react';

interface CaddeGsmLogoProps {
  size?: 'sm' | 'lg';
  className?: string;
}

export const CaddeGsmLogo: React.FC<CaddeGsmLogoProps> = ({
  size = 'lg',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const isSmall = size === 'sm';

  return (
    <div
      className={
        isSmall
          ? `w-11 h-11 rounded-[12px] overflow-hidden shrink-0 shadow-[0_3px_10px_rgba(29,78,216,0.22)] ${className}`
          : `w-[132px] h-[132px] sm:w-[144px] sm:h-[144px] rounded-[28px] overflow-hidden shrink-0 shadow-[0_14px_32px_rgba(14,74,203,0.28)] ${className}`
      }
      aria-hidden="true"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        className="w-full h-full block"
        fill="none"
      >
        <defs>
          <radialGradient id={`${uid}_bg`} cx="50%" cy="46%" r="66%">
            <stop offset="0%" stopColor="#04102E" />
            <stop offset="54%" stopColor="#0B2D7E" />
            <stop offset="100%" stopColor="#1E52D8" />
          </radialGradient>
          <radialGradient id={`${uid}_cyan`} cx="92%" cy="88%" r="58%">
            <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.95" />
            <stop offset="46%" stopColor="#0284C7" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}_top`} cx="88%" cy="10%" r="48%">
            <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
          </radialGradient>
          <linearGradient
            id={`${uid}_stroke`}
            x1="160"
            y1="84"
            x2="352"
            y2="338"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#BAE6FD" />
            <stop offset="50%" stopColor="#7DD3FC" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
        </defs>

        <rect width="512" height="512" fill={`url(#${uid}_bg)`} />
        <rect width="512" height="512" fill={`url(#${uid}_cyan)`} />
        <rect width="512" height="512" fill={`url(#${uid}_top)`} />

        {/* Smartphone top & bottom silhouette */}
        <path
          d="M214 96 H298 C312 96 322 106 322 120 V158"
          stroke={`url(#${uid}_stroke)`}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M190 158 V120 C190 106 200 96 214 96"
          stroke={`url(#${uid}_stroke)`}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M190 256 V300 C190 314 200 324 214 324 H298 C312 324 322 314 322 300 V254"
          stroke={`url(#${uid}_stroke)`}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Speaker notch and bottom bar */}
        <rect x="234" y="114" width="44" height="8" rx="4" fill="#93C5FD" />
        <rect x="238" y="302" width="36" height="8" rx="4" fill="#93C5FD" />

        {/* Bold stylized G emblem */}
        <path
          d="M312 162 C295 142 271 132 246 134 C198 138 164 176 166 218 C168 262 204 294 252 294 C296 294 332 264 336 214 H254 V236 H308 C301 258 278 272 252 272 C216 272 190 248 188 216 C186 184 212 156 248 156 C268 156 286 164 297 178 Z"
          fill={`url(#${uid}_stroke)`}
        />

        {/* Circuit traces */}
        <path
          d="M216 180 H238 L248 190 V214"
          stroke="#38BDF8"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M210 212 H232 L240 222"
          stroke="#7DD3FC"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M222 246 H244 L256 234"
          stroke="#38BDF8"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M268 172 V192 L282 204"
          stroke="#7DD3FC"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="216" cy="180" r="6.5" fill="#E0F2FE" />
        <circle cx="210" cy="212" r="5.5" fill="#BAE6FD" />
        <circle cx="222" cy="246" r="6" fill="#E0F2FE" />
        <circle cx="268" cy="172" r="6" fill="#E0F2FE" />
        <circle cx="282" cy="204" r="5.5" fill="#7DD3FC" />

        {/* Brand wordmark */}
        <text
          x="256"
          y="394"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
          fontWeight="800"
          fontSize="44"
          letterSpacing="1"
          textRendering="geometricPrecision"
        >
          CADDE GSM
        </text>
        <text
          x="256"
          y="428"
          textAnchor="middle"
          fill="#38BDF8"
          fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
          fontWeight="700"
          fontSize="20"
          letterSpacing="3.5"
          textRendering="geometricPrecision"
        >
          TURGUTLU
        </text>
      </svg>
    </div>
  );
};
