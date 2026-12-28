import type { Metadata } from "next";
import { DeveloperViewer } from "./DeveloperViewer";

export const metadata: Metadata = {
  title: "Developer Portfolio — Omnichat",
  description: "Rakibul Islam Arfan — Developer of Omnichat.",
};

export default function DeveloperPage() {
  return <DeveloperViewer />;
}
