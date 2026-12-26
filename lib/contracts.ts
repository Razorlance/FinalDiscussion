import { z } from 'zod';
import type { Model } from './models';
import { providers } from './providers';
export type { Model } from './models';

export const stages = ['secretarial', 'review', 'forming', 'roster', 'opinion', 'debate', 'clarification', 'discussion', 'reply', 'ballot', 'summary', 'complete', 'paused', 'cancelled'] as const;
export type Stage = typeof stages[number];
export const activeWork: Stage[] = ['secretarial', 'forming', 'opinion', 'debate', 'reply', 'ballot', 'summary'];
export const discussionLimit = 12;
export const terminalStages: Stage[] = ['complete', 'cancelled'];
export const modelSchema = z.object({ provider: z.enum([...providers, 'demo']), model: z.string().min(1).max(120) });
export const settingsSchema = z.object({ default: modelSchema, secretary: modelSchema, arbiter: modelSchema });
export const countSchema = z.union([z.literal(3), z.literal(5), z.literal(7)]);
const list = z.array(z.string().trim().min(1).max(2500)).max(12);
export const briefSchema = z.object({
  question: z.string().trim().min(1).max(8000), goals: list, options: list, pros: list, cons: list,
  concerns: list, facts: list, gaps: list, questions: list.max(3), urgent: z.boolean(),
});
export type Brief = z.infer<typeof briefSchema>;
export type Material = { filename: string; label: string; text: string };
export type Attachment = { id: string; name: string; size: number; fragments: { label: string; text: string }[]; truncated: boolean };
export type Message = { id: string; at: string; author: string; stage: Stage; version: number; text: string; model?: Model; recipientId?: string };
export const personaEditSchema = z.strictObject({
  role: z.string().trim().min(1).max(240),
  stance: z.enum(['neutral', 'support', 'challenge']),
  position: z.string().trim().min(1).max(600),
});
type PersonaEdit = z.infer<typeof personaEditSchema>;
export type Persona = Omit<PersonaEdit, 'position'> & { id: string; name: string; position?: string; model: Model };

export function isBalancedCouncil(personas: readonly Pick<Persona, 'stance'>[]): boolean {
  const neutral = personas.filter(({ stance }) => stance === 'neutral').length;
  const support = personas.filter(({ stance }) => stance === 'support').length;
  const challenge = personas.filter(({ stance }) => stance === 'challenge').length;
  return neutral === 1 && support > 0 && support === challenge && neutral + support + challenge === personas.length;
}
export type Candidate = { id: string; title: string; description: string };
export type Vote = { personaId: string; choice: string | null; reason: string };
export type Round = { number: number; candidateIds: string[]; votes: Vote[]; totals: Record<string, number> };
export type Result = { winnerId: string | null; threshold: number; summary: string };
export type Run = {
  id: string; conversationId: string; stage: Stage; version: number; question: string;
  attachmentIds: string[]; materials: Material[]; brief: Brief | null; count: 3 | 5 | 7;
  settings: z.infer<typeof settingsSchema>; personas: Persona[]; messages: Message[];
  clarifications: string[]; clarificationUsed: boolean; unresolved: string[];
  candidates: Candidate[]; rounds: Round[]; result: Result | null; error: string | null; resumeStage: Stage | null;
};
