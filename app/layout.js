import "./globals.css";
import AppShell from "./components/app-shell";

export const metadata = {
  title: "Hope Inc. ERP",
  description: "Hope Inc. ERP application",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: 'try{var t=localStorage.getItem("hope-theme");document.documentElement.dataset.theme=t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"}catch(e){}' }} /></head>
      <body><AppShell>{children}</AppShell></body>
    </html>
  );
}
