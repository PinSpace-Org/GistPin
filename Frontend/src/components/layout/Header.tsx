"use client";

import Link from "next/link";
import { MapPin } from "lucide-react";
import Image from "next/image";

export default function Header() {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 flex items-center h-16 justify-between px-5 bg-[#111827]/80 backdrop-blur-sm">
      <Link href="/" className="flex items-center ">
        <Image
          src="/gistpin.svg"
          alt="GistPin Logo"
          className="bg-white rounded-lg px-2 py-1" width={141}
          height={38}
        />
      </Link>
      <nav className="flex items-center space-x-4">
        <Link
          href="/map"
          className="flex items-center gap-2 text-blue-300 hover:text-white"
        >
          <MapPin aria-hidden size={18} /> Demo map · local only
        </Link>
      </nav>
    </header>
  );
}
