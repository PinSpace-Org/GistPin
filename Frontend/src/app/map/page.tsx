import type { Metadata } from "next";
import MapLoader from "@/components/map/MapLoader";

export const metadata: Metadata = {
  title: "Map — GistPin",
};

export default function MapPage() {
  return (
    <main className="h-screen w-screen">
      <MapLoader />
    </main>
  );
}
