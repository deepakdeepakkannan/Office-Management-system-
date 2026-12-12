import assert from "node:assert/strict";
import test from "node:test";
import { formatBacklogStoryNumber, STORY_TYPES } from "./backlog-story-number";

test("formats the independent story type prefixes with three-digit minimum sequences", () => {
  const expectedNumbers = [
    "CCGTKT2026001",
    "CCGBUG2026001",
    "CCGREQ2026001",
    "CCGTSK2026001",
  ];

  STORY_TYPES.forEach((storyType, index) => {
    assert.equal(formatBacklogStoryNumber(storyType, 2026, "1"), expectedNumbers[index]);
    assert.equal(formatBacklogStoryNumber(storyType, 2026, "2"), expectedNumbers[index].slice(0, -3) + "002");
  });
  assert.equal(formatBacklogStoryNumber("Ticket", 2026, "1000"), "CCGTKT20261000");
});

test("rejects invalid story number year or sequence values", () => {
  assert.throws(() => formatBacklogStoryNumber("Ticket", 0, "1"), /positive integers/);
  assert.throws(() => formatBacklogStoryNumber("Bug", 2026, "0"), /positive integers/);
});
