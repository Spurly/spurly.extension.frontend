/**
 * Global configuration constants
 */

// Extraction timing (milliseconds)
export const EXTRACTION_TIMING = {
  CARD_READ_MIN: 2000,
  CARD_READ_MAX: 5000,
  BETWEEN_CARDS_MIN: 500,
  BETWEEN_CARDS_MAX: 1500,
};

// Limits
export const LIMITS = {
  MAX_PROFILES_PER_SESSION: 200,
};

// Pagination
export const PAGINATION = {
  MAX_PAGES: 10,
  PAGE_LOAD_MIN: 2500,
  PAGE_LOAD_MAX: 4500,
  POLL_INTERVAL: 500,
  POLL_TIMEOUT: 8000,
};

// Page type detection
export const PAGE_TYPES = {
  SALES_NAVIGATOR: 'SALES_NAVIGATOR',
  LINKEDIN_SEARCH: 'LINKEDIN_SEARCH',
};

// Highlight styling
export const HIGHLIGHT_STYLE = `
  highlight-card-linkedin-capture {
    display: contents;
  }

  /* Parent row owns all the visuals — single continuous lavender surface
     that covers the checkbox gutter and the inner card uniformly. */
  li:has([data-linkedin-capture-highlight]) {
    background-color: #ede9fe !important;
    background-image: linear-gradient(
      110deg,
      #ede9fe 0%,
      #ede9fe 38%,
      #c4b5fd 50%,
      #ede9fe 62%,
      #ede9fe 100%
    ) !important;
    background-size: 220% 100% !important;
    background-repeat: no-repeat !important;
    animation:
      lin-cap-shimmer 2.4s linear infinite,
      lin-cap-glow 2s ease-in-out infinite !important;
    transition: background-color 0.3s ease !important;
  }

  /* Inner card is transparent so the parent's surface flows through with
     no seam between the checkbox area and the card body. */
  [data-linkedin-capture-highlight],
  [data-linkedin-capture-highlight] > * {
    background-color: transparent !important;
  }

  @keyframes lin-cap-shimmer {
    0%   { background-position: 220% 0; }
    100% { background-position: -220% 0; }
  }

  @keyframes lin-cap-glow {
    0%, 100% { box-shadow: 0 0 12px rgba(139, 92, 246, 0.35); }
    50%      { box-shadow: 0 0 28px rgba(139, 92, 246, 0.65); }
  }
`;
