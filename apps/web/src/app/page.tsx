import { Dashboard } from "@/components/dashboard";

export default function Home() {
  const spriteUrl = process.env.NEXT_PUBLIC_SPRITE_URL || "http://localhost:8080";

  return <Dashboard spriteUrl={spriteUrl} />;
}
