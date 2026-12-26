import type { Round, Vote } from './contracts';

export function majorityThreshold(councilSize: number): number {
  return Math.floor(councilSize / 2) + 1;
}

export function tallyRound(
  number: number,
  candidateIds: string[],
  personaIds: string[],
  votes: Vote[],
): Round {
  const electorate = new Set(personaIds);
  const counts = new Map(candidateIds.map((id) => [id, 0]));
  if (electorate.size !== personaIds.length || counts.size !== candidateIds.length ||
      votes.length !== electorate.size) {
    throw new Error('Invalid ballot: expected one vote per council member.');
  }

  for (const { personaId, choice } of votes) {
    if (!electorate.delete(personaId)) throw new Error('Duplicate or ineligible voter.');
    if (choice !== null) {
      const count = counts.get(choice);
      if (count === undefined) throw new Error('Vote is not for a candidate on this ballot.');
      counts.set(choice, count + 1);
    }
  }
  return { number, candidateIds, votes, totals: Object.fromEntries(counts) };
}

export function findWinner(round: Round, threshold: number): string | null {
  return round.candidateIds.find((id) => round.totals[id] >= threshold) ?? null;
}

export function runoffCandidates(round: Round, threshold: number): string[] {
  if (round.number !== 1 || findWinner(round, threshold) !== null) return [];
  const positive = round.candidateIds.map((id) => round.totals[id]).filter((n) => n > 0);
  const cutoff = positive.sort((a, b) => b - a)[1];
  if (cutoff === undefined) return [];

  // Keep everyone tied at the second-place cutoff, but never rerun an identical ballot.
  const finalists = round.candidateIds.filter((id) => round.totals[id] >= cutoff);
  return finalists.length < round.candidateIds.length ? finalists : [];
}
