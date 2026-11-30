import { RiLinksLine } from "react-icons/ri";
const iconPaths = {
  logo: (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path fill="currentColor" d="M5 4h6.5a7.5 7.5 0 0 1 0 15H5V4Zm4 4v7h2.5a3.5 3.5 0 1 0 0-7H9Zm7.5 11 2.7-2.7L21 18.1 19.1 20l-1.8-1.8L15.5 20l-1.8-1.9 2.8-2.8 1.9 1.9L20.3 15 22 16.8 18.5 20l-2-1Z" />
    </svg>
  ),
  dashboard: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M4 4h7v7H4V4Zm9 0h7v4h-7V4ZM4 13h7v7H4v-7Zm9-3h7v10h-7V10Z" />
    </svg>
  ),
  projects: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.2l2 2H19a2 2 0 0 1 2 2v1H3V6.5ZM3 10h18l-1.4 8.2A2.2 2.2 0 0 1 17.4 20H6.6a2.2 2.2 0 0 1-2.2-1.8L3 10Z" />
    </svg>
  ),
  campaigns: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M3 10v4a1 1 0 0 0 1 1h2l4.5 3.5a1 1 0 0 0 1.6-.8V6.3a1 1 0 0 0-1.6-.8L6 9H4a1 1 0 0 0-1 1Zm15.5-3.5 1.6-1.2a7.5 7.5 0 0 1 0 9.4l-1.6-1.2a5.5 5.5 0 0 0 0-7Zm-2.6 1.9 1.5-1.1a4 4 0 0 1 0 5.4l-1.5-1.1a2 2 0 0 0 0-3.2Z" />
    </svg>
  ),
  users: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.3 0-8 1.7-8 5v2h16v-2c0-3.3-4.7-5-8-5Zm8.5-2a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm0 1.5c-.6 0-1.4.06-2.2.2 1.7 1 2.7 2.5 2.7 4.3v2H23v-1.8c0-2.5-3.4-4.7-5.5-4.7Z" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M7 2h2v3h6V2h2v3h3a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3V2Zm13 8H4v10h16V10Z" />
    </svg>
  ),
   prototype: (
    <RiLinksLine />
   ),
  plus: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z" />
    </svg>
  ),
  upload: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M11 16V7.8l-3.6 3.6L6 10l6-6 6 6-1.4 1.4L13 7.8V16h-2ZM5 18h14v2H5v-2Z" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="m9.2 16.6-4.1-4.1L3.7 14l5.5 5.5L21 7.7l-1.4-1.4L9.2 16.6Z" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M4 17.5V21h3.5L18 10.5 14.5 7 4 17.5ZM20.7 7.8a1 1 0 0 0 0-1.4l-3.1-3.1a1 1 0 0 0-1.4 0l-1.3 1.3 4.5 4.5 1.3-1.3Z" />
    </svg>
  ),
  logout: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M4 4h9v2H6v12h7v2H4V4Zm12.6 4.4L21.2 13l-4.6 4.6-1.4-1.4 2.2-2.2H10v-2h7.4l-2.2-2.2 1.4-1.4Z" />
    </svg>
  ),
  share: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M18 16.1c-.8 0-1.5.3-2 .8l-6.1-3.6c.1-.3.1-.6.1-.9s0-.6-.1-.9l6-3.5c.6.5 1.3.9 2.1.9 1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3c0 .3 0 .6.1.9l-6 3.5c-.6-.5-1.3-.9-2.1-.9-1.7 0-3 1.3-3 3s1.3 3 3 3c.8 0 1.5-.3 2.1-.9l6.1 3.6c-.1.3-.1.5-.1.8 0 1.7 1.3 3 3 3s3-1.3 3-3-1.3-3-3-3Z" />
    </svg>
  ),
  link: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M10.6 13.4a1 1 0 0 1 0-1.4l3-3a1 1 0 1 1 1.4 1.4l-3 3a1 1 0 0 1-1.4 0Zm-2.1 2.1L6.4 17.6a2.5 2.5 0 1 1-3.5-3.5l2.1-2.1a1 1 0 1 1 1.4 1.4l-2.1 2.1a.5.5 0 1 0 .7.7l2.1-2.1a1 1 0 1 1 1.4 1.4Zm10-4.9-2.1 2.1a1 1 0 1 1-1.4-1.4l2.1-2.1a.5.5 0 1 0-.7-.7l-2.1 2.1a1 1 0 1 1-1.4-1.4l2.1-2.1a2.5 2.5 0 1 1 3.5 3.5Z" />
    </svg>
  ),
  globe: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 8h-3.1a15.6 15.6 0 0 0-1.2-4.9A8 8 0 0 1 18.9 10ZM12 4.1c.8 1.1 1.5 2.9 1.8 5.9h-3.6c.3-3 1-4.8 1.8-5.9ZM9.4 5.1A15.6 15.6 0 0 0 8.2 10H5.1a8 8 0 0 1 4.3-4.9ZM5.1 12h3.1c.1 1.9.5 3.5 1.2 4.9A8 8 0 0 1 5.1 12ZM12 19.9c-.8-1.1-1.5-2.9-1.8-5.9h3.6c-.3 3-1 4.8-1.8 5.9Zm2.6-1a15.6 15.6 0 0 0 1.2-4.9h3.1a8 8 0 0 1-4.3 4.9Z" />
    </svg>
  ),
  lock: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M12 1a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-1V6a5 5 0 0 0-5-5Zm-3 5a3 3 0 1 1 6 0v3H9V6Zm3 8a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z" />
    </svg>
  ),
  activity: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2.5 7L14 5l2.5 7H21" />
    </svg>
  ),
  filter: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M3 4h18v2.2l-6.8 7.4V20l-4.4-2.5v-4L3 6.2V4Z" />
    </svg>
  ),
  kebab: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M12 6.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Zm0 7a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Zm0 7a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-.9 11.1a2 2 0 0 1-2 1.9H9.9a2 2 0 0 1-2-1.9L7 9Zm3 2v8h1v-8h-1Zm4 0v8h1v-8h-1Z" />
    </svg>
  ),
  menu:(
    <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M4 6H20M4 12H20M4 18H20"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
  ),
  chevronDown: (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path fill="currentColor" d="M6.7 8.7 12 14l5.3-5.3L19 10.4l-7 7-7-7 1.7-1.7Z" />
    </svg>
  ),
  target: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z" />
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </svg>
  ),
  file: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm7 1.5V8h4.5L13 3.5Z" />
    </svg>
  ),
  alert: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M12 2 1 21h22L12 2Zm1 15h-2v2h2v-2Zm0-8h-2v6h2V9Z" />
    </svg>
  ),
  history: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 2.6-6.3M3 4v5h5" />
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M12 8v5l3 2" />
    </svg>
  ),
  image: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" d="M4 5h16v14H4V5Z" />
      <circle cx="9" cy="10" r="1.6" fill="currentColor" />
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="m5 17 5-5 3.5 3.5L17 12l3 3" />
    </svg>
  ),
  chart: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="m21 21-4.3-4.3" />
    </svg>
  ),
  eye: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" d="M1.5 12S5 5 12 5s10.5 7 10.5 7-3.5 7-10.5 7S1.5 12 1.5 12Z" />
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  ),
  rename: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M4 7V5h16v2M9 19h6M12 5v14" />
    </svg>
  ),
  download: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M13 4v8.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V4h2ZM5 18h14v2H5v-2Z" />
    </svg>
  ),
  chevronLeft: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M14.7 6.7 9.4 12l5.3 5.3-1.4 1.4L6.6 12l6.7-6.7 1.4 1.4Z" />
    </svg>
  ),
  message: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H8l-4.6 3.5A.6.6 0 0 1 2.5 20V5a1 1 0 0 1 1-1Zm2.5 4v2h11V8h-11Zm0 4v2h7v-2h-7Z" />
    </svg>
  ),
  drag: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="9" cy="6" r="1.6" fill="currentColor" />
      <circle cx="15" cy="6" r="1.6" fill="currentColor" />
      <circle cx="9" cy="12" r="1.6" fill="currentColor" />
      <circle cx="15" cy="12" r="1.6" fill="currentColor" />
      <circle cx="9" cy="18" r="1.6" fill="currentColor" />
      <circle cx="15" cy="18" r="1.6" fill="currentColor" />
    </svg>
  ),
  star: (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path fill="currentColor" d="m12 2 2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 16.9l-6.1 3.5 1.5-6.8L2.2 9l6.9-.7L12 2Z" />
    </svg>
  ),
  gear: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M12 8.5A3.5 3.5 0 1 0 12 15.5 3.5 3.5 0 0 0 12 8.5Zm8.94 3.5a7.4 7.4 0 0 0-.13-1.36l2.03-1.58a.75.75 0 0 0 .18-.96l-1.92-3.32a.75.75 0 0 0-.91-.33l-2.39.96a7.5 7.5 0 0 0-1.18-.68l-.36-2.54a.75.75 0 0 0-.74-.65h-3.84a.75.75 0 0 0-.74.65l-.36 2.54c-.42.18-.82.41-1.18.68l-2.39-.96a.75.75 0 0 0-.91.33L3.18 8.1a.75.75 0 0 0 .18.96l2.03 1.58c-.09.44-.13.9-.13 1.36s.04.92.13 1.36l-2.03 1.58a.75.75 0 0 0-.18.96l1.92 3.32c.19.33.58.46.91.33l2.39-.96c.36.27.76.5 1.18.68l.36 2.54c.06.37.38.65.74.65h3.84c.36 0 .68-.28.74-.65l.36-2.54c.42-.18.82-.41 1.18-.68l2.39.96c.33.13.72 0 .91-.33l1.92-3.32a.75.75 0 0 0-.18-.96l-2.03-1.58c.09-.44.13-.9.13-1.36Z" />
    </svg>
  ),

};

export default function Icon({ name }) {
  return iconPaths[name] || null;
}