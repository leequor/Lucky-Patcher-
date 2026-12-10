const paths = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 7h6 M9 11h6 M9 15h3",
  customers: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M20 21v-2a4 4 0 0 0-3-3.87 M14 3.13a4 4 0 0 1 0 7.75 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  box: "m12 3 9 5-9 5-9-5z M3 8v9l9 5 9-5V8 M12 13v9 M7.5 5.5l9 5",
  building: "M5 21V3h14v18 M2 21h20 M9 7h1 M14 7h1 M9 11h1 M14 11h1 M9 15h1 M14 15h1 M10 21v-3h4v3",
  briefcase: "M8 7V4h8v3 M3 7h18v14H3z M3 12a20 20 0 0 0 18 0 M10 12v3h4v-3",
  chart: "M4 3v17h17 M8 15v-4 M13 15V6 M18 15V9",
  shield: "M12 3 3 7v5c0 5 9 10 9 10s9-5 9-10V7z m-4 9 3 3 5-6",
  history: "M3 11a9 9 0 1 1 2 7 M3 3v8h8 M12 7v5l3 2",
  search: "M21 21l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  arrow: "M5 12h14 m-6-6 6 6-6 6",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  close: "m6 6 12 12 M6 18 18 6",
  sun: "M12 2v2 M12 20v2 M2 12h2 M20 12h2 m-17-7 1.5 1.5 M18.5 18.5 20 20 M4 20l1.5-1.5 M18.5 5.5 20 4 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  logout: "M9 3H4v18h5 M9 12h12 m-5-5 5 5-5 5",
};

export default function WorkspaceIcon({ name, className = "" }) {
  return (
    <svg aria-hidden="true" className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name] || paths.overview} />
    </svg>
  );
}

export function HopeMark() {
  return (
    <svg aria-hidden="true" className="hope-mark" width="30" height="30" viewBox="0 0 30 30" fill="none">
      <path d="M5 4v22M25 4v22M5 15h20" stroke="currentColor" strokeWidth="3" />
      <path d="m11 9 4 6-4 6M19 9l-4 6 4 6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
