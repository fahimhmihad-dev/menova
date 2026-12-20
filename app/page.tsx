import Landing from "@/components/Landing";
import { getContent } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { content } = await getContent();
  return <Landing initial={content} />;
}
