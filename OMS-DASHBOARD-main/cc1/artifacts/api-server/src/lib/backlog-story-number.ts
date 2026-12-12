export const STORY_TYPES = ["Ticket", "Bug", "Request", "Task"] as const;
export type StoryType = typeof STORY_TYPES[number];

export const STORY_TYPE_PREFIX: Record<StoryType, string> = {
  Ticket: "TKT",
  Bug: "BUG",
  Request: "REQ",
  Task: "TSK",
};

export function formatBacklogStoryNumber(storyType: StoryType, year: number, sequence: string | bigint) {
  const parsedSequence = BigInt(sequence);
  if (!Number.isInteger(year) || year < 1 || parsedSequence < 1n) {
    throw new Error("Story number year and sequence must be positive integers.");
  }

  return `CCG${STORY_TYPE_PREFIX[storyType]}${year}${parsedSequence.toString().padStart(3, "0")}`;
}
