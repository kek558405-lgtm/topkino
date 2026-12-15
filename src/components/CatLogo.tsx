import React from "react";

export function CatLogo({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 512 512"
      className={className}
      role="img"
      aria-label="TopKino — логотип с котом"
    >
      <rect width="512" height="512" rx="104" fill="#ffffff" />
      <g fill="#0b0b0b">
        <path d="M122 254 L96 78 L240 188 Z" />
        <path d="M390 254 L416 78 L272 188 Z" />
        <ellipse cx="256" cy="322" rx="170" ry="142" />
      </g>
      <circle cx="197" cy="302" r="31" fill="#ffffff" />
      <circle cx="213" cy="291" r="27" fill="#0b0b0b" />
      <circle cx="315" cy="302" r="31" fill="#ffffff" />
      <circle cx="299" cy="291" r="27" fill="#0b0b0b" />
      <path d="M240 346 L272 346 L256 366 Z" fill="#ffffff" />
      <path d="M256 376 C 245 408 212 430 199 452 C 235 476 277 476 313 452 C 300 430 267 408 256 376 Z" fill="#ffffff" />
      <g stroke="#ffffff" strokeWidth="12" strokeLinecap="round" fill="none">
        <path d="M176 386 L110 374" />
        <path d="M182 412 L116 420" />
        <path d="M198 434 L146 458" />
        <path d="M336 386 L402 374" />
        <path d="M330 412 L396 420" />
        <path d="M314 434 L366 458" />
      </g>
    </svg>
  );
}
