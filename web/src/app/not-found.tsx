import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex max-w-xl flex-col gap-2">
      <h1 className="text-xl font-semibold">Not found</h1>
      <p className="text-sm text-muted-foreground">
        No bridge or page at this address. Bridge pages use the NBI structure number (Item 8), for example{" "}
        <span className="font-mono">B160614RMDOTNBI</span>.
      </p>
      <Link href="/bridges" className="w-fit text-sm underline underline-offset-4 hover:text-foreground">
        Back to all bridges
      </Link>
    </div>
  );
}
