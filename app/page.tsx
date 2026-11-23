import { ApiStatus } from "./api-status";
import { AuthBox } from "./auth-box";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">Trade-Lab</h1>
      <p className="max-w-md text-zinc-500">Private NSE trading lab. Paper trading only.</p>
      <AuthBox />
      <ApiStatus />
    </main>
  );
}
