const PATHS: Record<string, string> = {
  "/": "M3 17l5-5 4 4 8-8M14 8h6v6",
  "/sectors": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  "/board": "M5 20V10M12 20V4M19 20v-7",
  "/journal": "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11",
  "/patterns": "M7 3v4M7 17v4M5 7h4v10H5zM17 3v6M17 15v6M15 9h4v6h-4z",
  "/backtest/patterns": "M4 20h16M6 4v3M6 13v3M4 7h4v6H4zM14 10l3 3 4-5",
  "/backtest": "M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2",
  "/watchlist": "M12 17.3l-6.2 3.7 1.6-7L2 9.2l7.1-.6L12 2l2.9 6.6 7.1.6-5.4 4.8 1.6 7z",
  "/paper": "M3 7h18v12H3zM16 13h2M3 10h18M7 4h10",
  "/fno": "M3 18c6 0 8-12 18-12M3 6c10 0 12 12 18 12",
  "/daily": "M4 5h13v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM17 9h3v10a2 2 0 0 1-2 2M7 9h7M7 13h7M7 17h4",
  "/system": "M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  more: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-3.5-3.5",
};

/** Line icon for a page (by its href) or for "more" / "search". */
export function NavIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name] ?? PATHS["/"]} />
    </svg>
  );
}
