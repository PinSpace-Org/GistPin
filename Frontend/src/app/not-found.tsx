import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="text-gray-600 dark:text-gray-400">
        This gist seems to have drifted off the map.
      </p>
      <Link
        href="/"
        className="rounded-lg bg-blue-600 px-5 py-2 font-semibold text-white hover:bg-blue-700"
      >
        Back to home
      </Link>
    </main>
  );
}
