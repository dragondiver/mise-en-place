import { cleanSentence } from "@/lib/kd-claude";
import { ClaudeProposal } from "./proposal";

export default async function NeuesRezeptPage({ searchParams }: { searchParams: Promise<{ satz?: string | string[] }> }) {
  const { satz } = await searchParams;
  return <ClaudeProposal sentence={cleanSentence(satz)} />;
}
