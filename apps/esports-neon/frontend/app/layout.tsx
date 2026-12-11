import "./globals.css";
import type { ReactNode } from "react";
export const metadata = {title:"Prop Nexus | Esports research",description:"CS2 and Valorant match research"};
export default function Layout({children}:{children:ReactNode}) {
 return <html lang="en"><body>{children}</body></html>;
}
